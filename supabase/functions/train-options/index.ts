// train-options — Supabase Edge Function
// ======================================
// For an admin who wants to swap trains: lists the trains from the same
// station that also call at the next stop, leaving within an hour and a half either side
// of the planned train (and not already gone). Uses the National Rail Live
// Departure Board, so it covers roughly the next 2 hours.
//
// POST { crawlId, from: "SLQ", to: "EBN", dep: "13:29" }
// Only admins of that tour can ask (keeps our rail API use down).

import { createClient } from "jsr:@supabase/supabase-js@2";
import { fetchStaffBoard, staffKey } from "../_shared/staffBoard.ts";
import { finishRailCount, startRailCount } from "../_shared/railUsage.ts";

const BOARD_URL =
  "https://api1.raildata.org.uk/1010-live-departure-board-dep1_2/LDBWS/api/20220120/GetDepBoardWithDetails";
const RANGE = 90; // minutes either side of the planned train
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-user-token",
};

type Json = Record<string, unknown>;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  startRailCount();
  try {
    const { crawlId, from, to, dep } = (await req.json()) as { crawlId: string; from: string; to: string; dep: string };
    const planned = toMin(dep);
    if (!crawlId || !from || !to || planned == null) return json({ error: "crawlId, from, to and dep are needed" }, 400);

    // Who's asking? Must be an admin of this tour.
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false },
    });
    // The app sends the user's sign-in here (the Authorization header carries the public key).
    const token = req.headers.get("x-user-token") ?? (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: user } = await db.auth.getUser(token);
    if (!user?.user) return json({ error: "Please sign in again." }, 401);
    const { data: member } = await db
      .from("crawl_members")
      .select("role")
      .eq("crawl_id", crawlId)
      .eq("user_id", user.user.id)
      .maybeSingle();
    if (member?.role !== "admin") return json({ error: "Only the tour admin can change trains." }, 403);

    const apiKey = Deno.env.get("RAIL_DATA_API_KEY");
    const staff = staffKey();
    if (!apiKey && !staff) return json({ error: "Live trains aren't set up." }, 500);

    const now = londonMinutes();

    // Staff board: live status for the whole window, however far ahead.
    if (staff) {
      try {
        const start = Math.max(planned - RANGE, now - 5);
        const end = planned + RANGE;
        const services = end > start ? await fetchStaffBoard(staff, from.trim(), londonDate(), start, end - start, to.trim()) : [];
        const options = services
          .map((s) => toOption(s, to.trim(), now))
          .filter((o): o is NonNullable<typeof o> => o != null)
          .filter((o) => Math.abs(circular(toMin(o.dep)! - planned)) <= RANGE)
          .filter((o) => circular((toMin(o.expectedDep ?? o.dep) ?? 0) - now) >= -1)
          .sort((a, b) => circular(toMin(a.dep)! - toMin(b.dep)!));
        await finishRailCount(db, "Change train");
        return json({ now: hhmm(now), options, note: null, fullDay: true });
      } catch (e) {
        if (!apiKey) throw e;
        // Fall back to the public board below.
      }
    }

    // Board window: from max(planned-60, now-5) to planned+60, limited to what the board allows.
    const start = Math.max(planned - RANGE, now - 5);
    const end = planned + RANGE;
    const offset = clamp(circular(start - now), -120, 119);
    const window = clamp(circular(end - now) - offset, 1, 120);
    const coversAll = circular(end - now) <= 119;

    const services = await fetchBoard(apiKey!, from.trim(), offset, window);
    const options = services
      .map((s) => toOption(s, to.trim(), now))
      .filter((o): o is NonNullable<typeof o> => o != null)
      .filter((o) => Math.abs(circular(toMin(o.dep)! - planned)) <= RANGE)
      .filter((o) => circular((toMin(o.expectedDep ?? o.dep) ?? 0) - now) >= -1) // not already gone
      .sort((a, b) => circular(toMin(a.dep)! - toMin(b.dep)!));

    await finishRailCount(db, "Change train");
    return json({
      now: hhmm(now),
      options,
      note: coversAll ? null : "Live times only cover the next 2 hours, so later trains aren't listed yet.",
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

/* ------------------------------------------------------------------ */

async function fetchBoard(apiKey: string, crs: string, timeOffset: number, timeWindow: number): Promise<Json[]> {
  const url = `${BOARD_URL}/${crs}?numRows=150&timeOffset=${timeOffset}&timeWindow=${timeWindow}`;
  const res = await fetch(url, { headers: { "x-apikey": apiKey, Accept: "application/json" } });
  const body = await res.text();
  if (!res.ok) throw new Error(`Rail Data ${res.status}: ${body.slice(0, 200)}`);
  const data = JSON.parse(body);
  const raw = data?.trainServices?.service ?? data?.trainServices ?? [];
  return Array.isArray(raw) ? raw : [raw];
}

/** A departure that calls at `to`, with its times there. */
function toOption(s: Json, to: string, now: number) {
  const points: Json[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(walk);
    const n = node as Json;
    if (text(n.crs) && (n.st || n.et || n.at)) points.push(n);
    Object.values(n).forEach(walk);
  };
  walk(s.subsequentCallingPoints);
  const stop = points.find((p) => text(p.crs) === to);
  const std = toMin(text(s.std));
  if (!stop || std == null) return null;

  const etdText = text(s.etd);
  const cancelled = s.isCancelled === true || /cancel/i.test(etdText) || stop.isCancelled === true;
  const etd = toMin(etdText) ?? (/on time/i.test(etdText) ? std : null);
  const sta = toMin(text(stop.st));
  const etText = text(stop.et);
  const eta = toMin(etText) ?? (/on time/i.test(etText) ? sta : null);
  const dest = (s.destination as Json | undefined)?.location;
  const destName = text((Array.isArray(dest) ? dest[0] : (dest as Json | undefined))?.locationName);

  return {
    dep: hhmm(std),
    arr: sta != null ? hhmm(sta) : null,
    expectedDep: etd != null ? hhmm(etd) : null,
    expectedArr: eta != null ? hhmm(eta) : null,
    delayMin: etd != null ? Math.max(0, circular(etd - std)) : null,
    cancelled,
    status: etdText || null,
    platform: text(s.platform) || null,
    destination: destName || null,
    operator: text(s.operator) || null,
    minsAway: circular((etd ?? std) - now),
  };
}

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
function londonMinutes(): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value])
  );
  return Number(p.hour) * 60 + Number(p.minute);
}
function londonDate(): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}`;
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}
