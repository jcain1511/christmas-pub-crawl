// live-trains — Supabase Edge Function
// =====================================
// Runs once a minute (pg_cron). For every tour happening today it looks up
// each train leg on the National Rail Live Departure Board (Rail Data
// Marketplace) and saves the live times in `service_cache`. Phones read that
// table (and get pushed changes), so the rail API is called once per train,
// not once per phone.
//
// When a train is cancelled or 3+ minutes late, it also pushes an alert to
// that tour's ADMINS only (so they can review and swap trains). Each alert is
// sent once (notification_log), and again only if the delay gets 5+ min worse.
//
// With the STAFF board (RAIL_DATA_STAFF_API_KEY set) it checks every train on
// the tour from the morning, not just the next 2 hours: trains over 2 hours
// away every 15 minutes, nearer ones every minute. So a train cancelled early
// in the day shows (and alerts the organisers) hours before it's due. Without
// that key, or if the staff board fails, it uses the public board as before.
//
// Secrets: RAIL_DATA_API_KEY, and optionally RAIL_DATA_STAFF_API_KEY (Edge Functions → Secrets).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { fetchStaffBoard, staffKey } from "../_shared/staffBoard.ts";
import { finishRailCount, startRailCount } from "../_shared/railUsage.ts";

const BOARD_URL =
  "https://api1.raildata.org.uk/1010-live-departure-board-dep1_2/LDBWS/api/20220120/GetDepBoardWithDetails";

/** The board only covers roughly 2 hours either side of now. */
const BOARD_MAX_AHEAD = 119;
const BOARD_MAX_BEHIND = 120;
/** How far from the planned time a train can be and still count as "ours" (test tours run on weekdays). */
const MATCH_WINDOW = 30;
/** Don't re-check the same train more often than this. */
const MIN_SECONDS_BETWEEN_CHECKS = 50;
/** Staff board: trains more than 2 hours away are re-checked this often. */
const FAR_SECONDS_BETWEEN_CHECKS = 15 * 60;

type Json = Record<string, unknown>;

Deno.serve(async (req) => {
  const debug = new URL(req.url).searchParams.get("debug") === "1";
  startRailCount();
  const apiKey = Deno.env.get("RAIL_DATA_API_KEY");
  const staff = staffKey();
  if (!apiKey && !staff) return json({ error: "RAIL_DATA_API_KEY secret is not set" }, 500);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const today = londonDate();
  const now = londonMinutes();
  const report: Json[] = [];

  // 1. Train legs on tours happening today.
  const { data: crawls, error: crawlErr } = await db.from("crawls").select("id,name,station_buffer_min").eq("crawl_date", today);
  if (crawlErr) return json({ error: crawlErr.message }, 500);
  if (!crawls?.length) return json({ today, now: hhmm(now), checked: 0, note: "No tours today" });

  const { data: legs, error: legErr } = await db
    .from("crawl_connections")
    .select("id,crawl_id,position,walk_to_station,from_crs,to_crs,scheduled_dep,scheduled_arr")
    .in("crawl_id", crawls.map((c) => c.id))
    .eq("kind", "train");
  if (legErr) return json({ error: legErr.message }, 500);

  // Same train on several tours → one check.
  const unique = new Map<string, { from: string; to: string; dep: number; arr: number }>();
  const crawlsByKey = new Map<string, Set<string>>();
  // Every tour leg on each train (for "your train time has changed" pushes).
  const legsByKey = new Map<string, TourLeg[]>();
  for (const l of legs ?? []) {
    const dep = toMin(l.scheduled_dep), arr = toMin(l.scheduled_arr);
    if (dep == null || arr == null || !l.from_crs || !l.to_crs) continue;
    const from = String(l.from_crs).trim(), to = String(l.to_crs).trim();
    const key = `${from}|${to}|${hhmm(dep)}`;
    unique.set(key, { from, to, dep, arr: arr < dep ? arr + 1440 : arr });
    if (!crawlsByKey.has(key)) crawlsByKey.set(key, new Set());
    crawlsByKey.get(key)!.add(l.crawl_id as string);
    if (!legsByKey.has(key)) legsByKey.set(key, []);
    legsByKey.get(key)!.push({ connId: l.id, crawlId: l.crawl_id, position: l.position, walk: l.walk_to_station ?? 0, dep });
  }
  const crawlNames = new Map((crawls ?? []).map((c) => [c.id as string, (c.name as string) ?? "Your tour"]));
  const buffers = new Map<string, number>((crawls ?? []).map((c: Json): [string, number] => [c.id as string, Number(c.station_buffer_min ?? 0)]));
  // The stop before each leg (to name the pub, and skip it once it's ticked off).
  const { data: nodeRows } = await db
    .from("crawl_nodes")
    .select("crawl_id,position,type,label,completed_at,venue:venues(name)")
    .in("crawl_id", crawls.map((c) => c.id));
  const nodeAt = new Map<string, Json>((nodeRows ?? []).map((n: Json): [string, Json] => [`${n.crawl_id}|${n.position}`, n]));
  const alerts: Json[] = [];

  // 2. Which are worth checking right now?
  const { data: cached } = await db
    .from("service_cache")
    .select("service_key,fetched_at")
    .eq("service_date", today)
    .in("service_key", [...unique.keys()]);
  const lastChecked = new Map((cached ?? []).map((c) => [c.service_key as string, Date.parse(c.fetched_at as string)]));

  const due = [...unique.entries()].filter(([key, l]) => {
    const ahead = l.dep - now;
    const far = ahead > BOARD_MAX_AHEAD;
    if (far && !staff) return false; // too far ahead for the public board
    if (now > l.arr + 15) return false; // finished
    if (ahead < -BOARD_MAX_BEHIND) return false;
    const last = lastChecked.get(key);
    const gap = far ? FAR_SECONDS_BETWEEN_CHECKS : MIN_SECONDS_BETWEEN_CHECKS;
    return !last || Date.now() - last > gap * 1000;
  });

  // 3. Fetch one board per (station, time slot) and match each leg.
  const boards = new Map<string, Json[]>();
  for (const [key, leg] of due) {
    const offset = clamp(leg.dep - now - MATCH_WINDOW, -BOARD_MAX_BEHIND, BOARD_MAX_AHEAD);
    const window = Math.min(120, MATCH_WINDOW * 2 + 1);
    try {
      let services: Json[] | null = null;
      // Staff board first (any time of day); the public board if it's not set up or fails.
      if (staff) {
        const staffBoardKey = `staff|${leg.from}|${leg.dep - MATCH_WINDOW}`;
        try {
          if (!boards.has(staffBoardKey)) {
            const raw = await fetchStaffBoard(staff, leg.from, today, leg.dep - MATCH_WINDOW, MATCH_WINDOW * 2 + 1);
            boards.set(staffBoardKey, raw.map((s) => normalise(s)));
          }
          services = boards.get(staffBoardKey)!;
        } catch (e) {
          if (!apiKey || leg.dep - now > BOARD_MAX_AHEAD) throw e;
          report.push({ key, staffError: e instanceof Error ? e.message : String(e), fallback: "public board" });
        }
      }
      if (!services) {
        const boardKey = `${leg.from}|${offset}`;
        if (!boards.has(boardKey)) boards.set(boardKey, await fetchBoard(apiKey!, leg.from, offset, window));
        services = boards.get(boardKey)!;
      }
      const match = pickService(services, leg);
      const row = match ? toCacheRow(key, today, leg, match) : notFoundRow(key, today, leg);
      const { error } = await db.from("service_cache").upsert(row, { onConflict: "provider,service_key,service_date" });
      if (error) throw new Error(error.message);
      report.push({ key, matched: !!match, ...(debug ? { row } : { delayDep: row.delay_dep_min, cancelled: row.cancelled }) });
      // Everyone on the tour: "your train time has changed" when the leave time moves 5+ minutes.
      for (const leg of legsByKey.get(key) ?? []) {
        try {
          const r = await announceLeave(db, leg, buffers.get(leg.crawlId) ?? 0, nodeAt.get(`${leg.crawlId}|${leg.position}`), row, now);
          if (r) alerts.push(r);
        } catch (e) {
          alerts.push({ connId: leg.connId, error: e instanceof Error ? e.message : String(e) });
        }
      }
      if (row.found && (row.cancelled || (row.delay_dep_min ?? 0) >= DELAY_ALERT_MIN)) {
        for (const crawlId of crawlsByKey.get(key) ?? []) {
          try {
            alerts.push(await alertAdmins(db, crawlId, crawlNames.get(crawlId)!, key, row));
          } catch (e) {
            alerts.push({ crawlId, key, error: e instanceof Error ? e.message : String(e) });
          }
        }
      }
    } catch (e) {
      report.push({ key, error: e instanceof Error ? e.message : String(e) });
    }
  }

  // Requests used this run → daily counter, and an email to Jodie if it's getting busy.
  // (At big scale, fetch each station's board once a minute and share it across all
  // tours, rather than one request per tour train; or move to the Darwin Push Port.)
  await finishRailCount(db, "live-trains");

  const legInfo = debug
    ? [...unique.entries()].map(([key, l]) => ({ key, dep: l.dep, arr: l.arr, ahead: l.dep - now, last: lastChecked.get(key) ?? null }))
    : undefined;
  return json({ today, now: hhmm(now), nowMin: now, board: staff ? "staff" : "public", legsToday: unique.size, checked: due.length, report, alerts, legInfo });
});

/* ------------------------------------------------------------------ */
/* Everyone: "your train time has changed"                             */
/* ------------------------------------------------------------------ */

interface TourLeg {
  connId: string;
  crawlId: string;
  position: number;
  walk: number;
  /** Planned departure (minutes), as the tour has it now (after any train change). */
  dep: number;
}

/** Only push about changes over this many minutes… */
const LEAVE_CHANGE_MIN = 5;
/** …and only once the leave time is this close (no pings hours ahead). */
const LEAVE_PUSH_WITHIN = 30;

/**
 * Phones set their own 10-minute and leave-now alerts, but a locked phone can't hear about
 * a delay. So the server tells everyone on the tour when the time to leave a pub moves by
 * more than 5 minutes, close to that time. Once per real change (leave_announced).
 */
// deno-lint-ignore no-explicit-any
async function announceLeave(db: any, leg: TourLeg, buffer: number, node: Json | undefined, row: ReturnType<typeof toCacheRow> | ReturnType<typeof notFoundRow>, now: number): Promise<Json | null> {
  if (!row.found || row.cancelled || row.delay_dep_min == null) return null; // cancellations: organisers are told
  if (!node || node.type !== "pub" || node.completed_at) return null; // not a pub, or already left
  const planned = leg.dep - buffer - leg.walk;
  const leave = planned + row.delay_dep_min;

  const { data: existing } = await db.from("leave_announced").select("leave_min").eq("connection_id", leg.connId).maybeSingle();
  let told: number = existing?.leave_min ?? planned;
  if (!existing) {
    await db.from("leave_announced").insert({ connection_id: leg.connId, crawl_id: leg.crawlId, leave_min: planned });
    told = planned;
  }
  if (Math.abs(leave - told) <= LEAVE_CHANGE_MIN) return null;
  if (Math.min(leave, told) - now > LEAVE_PUSH_WITHIN) return null; // not close yet
  if (leave < now - 5) return null; // too late to matter

  // Claim it (only if nobody else has since), so it's sent once.
  const { data: claimed } = await db
    .from("leave_announced")
    .update({ leave_min: leave, updated_at: new Date().toISOString() })
    .eq("connection_id", leg.connId)
    .eq("leave_min", told)
    .select("connection_id");
  if (!claimed?.length) return null;

  const venue = node.venue as Json | null;
  const label = String(node.label ?? "");
  const where = /^pub to choose/i.test(label) ? "the pub" : String(venue?.name ?? label ?? "the pub");
  const { data: members } = await db.from("crawl_members").select("user_id").eq("crawl_id", leg.crawlId);
  const ids = (members ?? []).map((m: Json) => m.user_id);
  if (!ids.length) return { connId: leg.connId, sent: 0, note: "nobody on the tour" };
  const { data: tokens } = await db.from("push_tokens").select("expo_token").in("user_id", ids);
  const messages = [...new Set((tokens ?? []).map((t: Json) => t.expo_token as string))].map((to) => ({
    to,
    title: "🚆 Your train time has changed",
    body: `Check the app for the latest times, and be ready to leave ${where} any minute. We'll tell you when it's time to go.`,
    sound: "default",
    priority: "high",
    channelId: "tour-alerts",
    data: { crawlId: leg.crawlId, kind: "leave-change" },
  }));
  if (!messages.length) return { connId: leg.connId, sent: 0, note: "no phones registered" };
  const res = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(messages),
  });
  return { connId: leg.connId, leaveChange: `${hhmm(told)} → ${hhmm(leave)}`, sent: messages.length, status: res.status };
}

/* ------------------------------------------------------------------ */
/* Admin alerts                                                        */
/* ------------------------------------------------------------------ */

/** Minutes late before admins hear about it. */
const DELAY_ALERT_MIN = 3;

// deno-lint-ignore no-explicit-any
async function alertAdmins(db: any, crawlId: string, crawlName: string, key: string, row: ReturnType<typeof toCacheRow>): Promise<Json> {
  const [from, to, dep] = key.split("|");
  const delay = row.delay_dep_min ?? 0;
  // One alert per cancellation; delays re-alert only when they get 5+ min worse.
  const dedupe = row.cancelled ? `cancel|${key}` : `delay|${key}|${Math.floor(delay / 5)}`;
  const title = row.cancelled ? `🚨 ${dep} ${from} → ${to} is cancelled` : `⚠️ ${dep} ${from} → ${to} is ${delay} ${delay === 1 ? "min" : "mins"} late`;
  const body = row.cancelled
    ? `${crawlName}: open the app to review the plan and pick another train.${row.delay_reason ? ` (${row.delay_reason})` : ""}`
    : `${crawlName}: now expected ${row.expected_dep ?? "later"}. The timetable has updated — check the next connection.`;

  const { data: logged, error: logErr } = await db
    .from("notification_log")
    .upsert(
      { crawl_id: crawlId, kind: row.cancelled ? "cancellation" : "delay", dedupe_key: dedupe, title, body },
      { onConflict: "crawl_id,dedupe_key", ignoreDuplicates: true }
    )
    .select("id");
  if (logErr) throw new Error(logErr.message);
  if (!logged?.length) return { crawlId, key, skipped: "already sent" };

  const { data: admins } = await db.from("crawl_members").select("user_id").eq("crawl_id", crawlId).eq("role", "admin");
  const ids = (admins ?? []).map((a: Json) => a.user_id);
  if (!ids.length) return { crawlId, key, sent: 0, note: "no admins" };
  const { data: tokens } = await db.from("push_tokens").select("expo_token").in("user_id", ids);
  const messages = (tokens ?? []).map((t: Json) => ({
    to: t.expo_token,
    title,
    body,
    sound: "default",
    priority: "high",
    channelId: "tour-alerts",
    data: { crawlId, key },
  }));
  if (!messages.length) return { crawlId, key, sent: 0, note: "no admin phones registered" };

  const res = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(messages),
  });
  return { crawlId, key, sent: messages.length, status: res.status };
}

/* ------------------------------------------------------------------ */

async function fetchBoard(apiKey: string, crs: string, timeOffset: number, timeWindow: number): Promise<Json[]> {
  const url = `${BOARD_URL}/${crs}?numRows=150&timeOffset=${timeOffset}&timeWindow=${timeWindow}`;
  const res = await fetch(url, { headers: { "x-apikey": apiKey, Accept: "application/json" } });
  const body = await res.text();
  if (!res.ok) throw new Error(`Rail Data ${res.status}: ${body.slice(0, 200)}`);
  const data = JSON.parse(body);
  const raw = data?.trainServices?.service ?? data?.trainServices ?? [];
  return (Array.isArray(raw) ? raw : [raw]).map((s: Json) => normalise(s));
}

interface Service {
  serviceId: string;
  std: number | null;
  etdText: string;
  platform: string | null;
  cancelled: boolean;
  delayReason: string | null;
  callingPoints: { crs: string; st: number | null; etText: string; atText: string; cancelled: boolean }[];
}

function normalise(s: Json): Json {
  const points: Service["callingPoints"] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(walk);
    const n = node as Json;
    const crs = text(n.crs);
    if (crs && (n.st || n.et || n.at)) {
      points.push({ crs, st: toMin(text(n.st)), etText: text(n.et), atText: text(n.at), cancelled: n.isCancelled === true });
    }
    Object.values(n).forEach(walk);
  };
  walk(s.subsequentCallingPoints);
  const etd = text(s.etd);
  const svc: Service = {
    serviceId: text(s.serviceID ?? s.serviceId),
    std: toMin(text(s.std)),
    etdText: etd,
    platform: text(s.platform) || null,
    cancelled: s.isCancelled === true || /cancel/i.test(etd),
    delayReason: text(s.delayReason ?? s.cancelReason) || null,
    callingPoints: points,
  };
  return svc as unknown as Json;
}

/** The train that calls at our destination, closest to the planned time. */
function pickService(services: Json[], leg: { to: string; dep: number }): Service | null {
  let best: Service | null = null;
  let bestDiff = Infinity;
  for (const raw of services) {
    const s = raw as unknown as Service;
    if (s.std == null) continue;
    if (!s.callingPoints.some((p) => p.crs === leg.to)) continue; // must actually stop there
    const diff = Math.abs(circular(s.std - (leg.dep % 1440)));
    if (diff <= MATCH_WINDOW && diff < bestDiff) {
      best = s;
      bestDiff = diff;
    }
  }
  return best;
}

function toCacheRow(key: string, today: string, leg: { from: string; to: string; dep: number; arr: number }, s: Service) {
  const std = s.std!;
  const etd = timeOrNull(s.etdText) ?? (/on time/i.test(s.etdText) ? std : null);
  const delayDep = etd != null ? Math.max(0, circular(etd - std)) : null;

  const stop = s.callingPoints.find((p) => p.crs === leg.to)!;
  const st = stop.st;
  const arrLive = timeOrNull(stop.atText) ?? timeOrNull(stop.etText) ?? (/on time/i.test(stop.etText || stop.atText) ? st : null);
  const delayArr = st != null && arrLive != null ? Math.max(0, circular(arrLive - st)) : delayDep;

  return {
    provider: "darwin",
    service_key: key,
    service_date: today,
    from_crs: leg.from,
    to_crs: leg.to,
    scheduled_dep: hhmm(leg.dep),
    scheduled_arr: hhmm(leg.arr % 1440),
    matched_std: hhmm(std),
    matched_sta: st != null ? hhmm(st) : null,
    expected_dep: etd != null ? hhmm(etd) : null,
    expected_arr: arrLive != null ? hhmm(arrLive) : null,
    delay_dep_min: delayDep,
    delay_arr_min: delayArr,
    status_text: s.etdText || null,
    cancelled: s.cancelled || stop.cancelled,
    platform: s.platform,
    delay_reason: s.delayReason,
    // Live times at every later stop (for people joining along the way).
    calling_points: s.callingPoints.map((p) => ({
      crs: p.crs,
      st: p.st != null ? hhmm(p.st) : null,
      et: p.etText || null,
      at: p.atText || null,
      cancelled: p.cancelled,
    })),
    found: true,
    fetched_at: new Date().toISOString(),
  };
}

function notFoundRow(key: string, today: string, leg: { from: string; to: string; dep: number; arr: number }) {
  return {
    provider: "darwin",
    service_key: key,
    service_date: today,
    from_crs: leg.from,
    to_crs: leg.to,
    scheduled_dep: hhmm(leg.dep),
    scheduled_arr: hhmm(leg.arr % 1440),
    matched_std: null,
    matched_sta: null,
    expected_dep: null,
    expected_arr: null,
    delay_dep_min: null,
    delay_arr_min: null,
    status_text: "Not found on the live board",
    cancelled: false,
    platform: null,
    delay_reason: null,
    calling_points: null,
    found: false,
    fetched_at: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ */

function text(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "object" && "#text" in (v as Json)) return String((v as Json)["#text"]);
  return String(v);
}
function toMin(v: string | null | undefined): number | null {
  const m = String(v ?? "").trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return h > 23 || mi > 59 ? null : h * 60 + mi;
}
function timeOrNull(v: string): number | null {
  return toMin(v);
}
function hhmm(min: number): string {
  const v = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
}
function circular(d: number): number {
  if (d > 720) return d - 1440;
  if (d < -720) return d + 1440;
  return d;
}
function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}
function londonParts() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  return Object.fromEntries(parts.map((p) => [p.type, p.value]));
}
function londonDate(): string {
  const p = londonParts();
  return `${p.year}-${p.month}-${p.day}`;
}
function londonMinutes(): number {
  const p = londonParts();
  return Number(p.hour) * 60 + Number(p.minute);
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body, null, 2), { status, headers: { "Content-Type": "application/json" } });
}
