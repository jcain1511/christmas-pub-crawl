import AsyncStorage from "@react-native-async-storage/async-storage";
import { SUPABASE_ANON_JWT } from "./config";
import { supabase } from "./supabase";
import type { TourData } from "./planFromDb";

/**
 * Everything the app says to the database. Phones only ever talk to
 * Supabase — never to the rail data API directly.
 */

export type Role = "admin" | "member";
export interface Joined {
  crawlId: string;
  role: Role;
}

const JOINED_KEY = "mtp.joined";

/** An organiser code entered without an account: sign in first, then it works. */
export class OrganiserCodeError extends Error {}

/** The phone is no longer signed in to this tour (e.g. removed) — ask for the code again. */
export class NotJoinedError extends Error {}
const CACHE_KEY = (id: string) => `mtp.tour.${id}`;

/** The tour this phone has joined, if any. */
export async function getJoined(): Promise<Joined | null> {
  try {
    // Works offline: the saved tour is enough to open the app. (If the sign-in
    // has really gone, loading the tour says so and asks for the code again.)
    const raw = await AsyncStorage.getItem(JOINED_KEY);
    return raw ? (JSON.parse(raw) as Joined) : null;
  } catch {
    return null;
  }
}

/** Open this tour next time the app starts (used when opening a tour from My tours). */
export async function rememberJoined(j: Joined): Promise<void> {
  await AsyncStorage.setItem(JOINED_KEY, JSON.stringify(j));
}

/** Stop opening straight into a tour, without leaving it (back to My tours). */
export async function forgetJoined(): Promise<void> {
  await AsyncStorage.removeItem(JOINED_KEY);
}

const NAME_KEY = "mtp.name";

/** The name this phone last joined with (so it only needs typing once). */
export async function savedName(): Promise<string> {
  return (await AsyncStorage.getItem(NAME_KEY).catch(() => null)) ?? "";
}

/** Enter a tour code. The admin code makes you admin; the group code, a member. */
export async function joinWithCode(code: string, name?: string): Promise<Joined> {
  const clean = code.trim().toUpperCase().replace(/\s+/g, "");
  if (!clean) throw new Error("Please enter your tour code.");

  const { data: s } = await supabase.auth.getSession();
  if (!s.session) {
    const { error } = await supabase.auth.signInAnonymously();
    if (error) throw new Error("Couldn't connect. Check your signal and try again.");
  }

  const cleanName = name?.trim().slice(0, 40);
  if (cleanName) AsyncStorage.setItem(NAME_KEY, cleanName).catch(() => {});
  const args = cleanName ? { p_code: clean, p_name: cleanName } : { p_code: clean };
  let { data, error } = await supabase.rpc("join_crawl", args);
  if (error && /JWT|sign in first|not authori/i.test(error.message)) {
    // The saved sign-in is no longer valid: get a fresh one and try once more.
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});
    const again = await supabase.auth.signInAnonymously();
    if (again.error) throw new Error("Couldn't connect. Check your signal and try again.");
    ({ data, error } = await supabase.rpc("join_crawl", args));
  }
  if (error) {
    if (/no crawl/i.test(error.message)) throw new Error("That code doesn't match a tour. Check it and try again.");
    if (/needs an account/i.test(error.message))
      throw new OrganiserCodeError("That's an organiser code. Sign in to your account first, then enter it.");
    throw new Error("Couldn't connect. Check your signal and try again.");
  }
  const row = (Array.isArray(data) ? data[0] : data) as { crawl_id: string; role: Role };
  const joined: Joined = { crawlId: row.crawl_id, role: row.role };
  await AsyncStorage.setItem(JOINED_KEY, JSON.stringify(joined));
  return joined;
}

/**
 * Leave the tour on this phone. Also tells the server, so it stops sending
 * this phone train alerts: removes the phone's push address and its place
 * on the tour (the code gets you back in).
 */
export async function leaveTour(crawlId?: string): Promise<void> {
  const { data: s } = await supabase.auth.getSession();
  const userId = s.session?.user.id;
  if (userId) {
    await Promise.all([
      supabase.from("push_tokens").delete().eq("user_id", userId),
      crawlId ? supabase.from("crawl_members").delete().eq("crawl_id", crawlId).eq("user_id", userId) : null,
    ]).catch(() => {});
  }
  await AsyncStorage.removeItem(JOINED_KEY);
  // Code-only sign-ins start fresh next time (a stale one can't join anything).
  // A proper account stays signed in.
  if (s.session?.user.is_anonymous !== false) await supabase.auth.signOut({ scope: "local" }).catch(() => {});
}

/** The copy of the tour saved on this phone last time, if any. */
export async function readCachedTour(crawlId: string): Promise<{ data: TourData; at: number } | null> {
  const raw = await AsyncStorage.getItem(CACHE_KEY(crawlId)).catch(() => null);
  return raw ? (JSON.parse(raw) as { data: TourData; at: number }) : null;
}

/** Give up on slow signal rather than leaving people staring at a spinner. */
function withTimeout<T>(p: PromiseLike<T>, ms: number): Promise<T> {
  return Promise.race([
    Promise.resolve(p),
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error("Timed out")), ms)),
  ]);
}

/** Load the tour. Falls back to the last copy on this phone if there's no signal. */
export async function loadTour(crawlId: string): Promise<{ data: TourData; fromCache: boolean; at: number }> {
  try {
    // Named columns only: members aren't allowed to read crawls.admin_code.
    const [crawl, nodes, conns, stations] = await withTimeout(Promise.all([
      supabase
        .from("crawls")
        .select("id,name,crawl_date,share_code,station_buffer_min,tight_stay_min,status,is_test,region")
        .eq("id", crawlId)
        .single(),
      supabase
        .from("crawl_nodes")
        .select(
          // All columns, so newer ones (like skipped) are picked up once they exist without breaking before.
          "*,venue:venues(name,address)"
        )
        .eq("crawl_id", crawlId)
        .order("position"),
      supabase
        .from("crawl_connections")
        .select(
          "id,position,kind,walk_minutes,walk_to_station,walk_from_station,from_crs,to_crs,scheduled_dep,scheduled_arr,service_id,is_last_train_home,also_board_at,original_dep,original_arr"
        )
        .eq("crawl_id", crawlId)
        .order("position"),
      supabase.from("stations").select("crs,name"),
    ]), 10_000);
    const live = crawl.data
      ? await withTimeout(supabase
          .from("service_cache")
          .select("service_key,found,delay_dep_min,delay_arr_min,cancelled,platform,status_text,fetched_at,calling_points")
          .eq("service_date", (crawl.data as { crawl_date: string }).crawl_date), 8_000)
      : { data: [], error: null };
    const err = crawl.error ?? nodes.error ?? conns.error ?? stations.error ?? live.error;
    // "Not found" with a valid sign-in means this phone really isn't on the tour any more.
    // Anything sign-in related ("JWT expired", "not authorised"…) is usually just patchy signal
    // stopping the phone renewing its sign-in: keep the tour open from the saved copy instead.
    if (crawl.error?.code === "PGRST116") {
      const { data: s } = await supabase.auth.getSession();
      const valid = !!s.session?.expires_at && s.session.expires_at * 1000 > Date.now() + 30_000;
      if (valid) throw new NotJoinedError("Please enter your tour code again.");
      throw new Error("Sign-in not renewed yet (signal?)");
    }
    if (err) throw err;

    const data = {
      crawl: crawl.data,
      nodes: nodes.data,
      connections: conns.data,
      stations: stations.data,
      live: live.data ?? [],
    } as unknown as TourData;
    const at = Date.now();
    AsyncStorage.setItem(CACHE_KEY(crawlId), JSON.stringify({ data, at })).catch(() => {});
    return { data, fromCache: false, at };
  } catch (e) {
    if (e instanceof NotJoinedError) throw e;
    const raw = await AsyncStorage.getItem(CACHE_KEY(crawlId)).catch(() => null);
    if (raw) {
      const cached = JSON.parse(raw) as { data: TourData; at: number };
      return { ...cached, fromCache: true };
    }
    throw e;
  }
}

/** Admin: tick a pub off (or un-tick it). `skipped` ticks it off as missed. */
export async function setDone(nodeId: string, done: boolean, skipped = false): Promise<void> {
  const { error } = await supabase
    .from("crawl_nodes")
    .update(done && skipped ? { completed_at: new Date().toISOString(), skipped: true } : { completed_at: done ? new Date().toISOString() : null })
    .eq("id", nodeId)
    .select("id");
  if (error) throw error;
}

/** Admin: change the station buffer for everyone. */
export async function setStationBuffer(crawlId: string, minutes: number): Promise<void> {
  const { error } = await supabase
    .from("crawls")
    .update({ station_buffer_min: minutes })
    .eq("id", crawlId)
    .select("id");
  if (error) throw error;
}

/**
 * Call `onChange` whenever the tour changes in the database (admin ticks,
 * train swaps, new live times). Also re-checks every 60s as a safety net
 * for patchy signal — that reads our database, not the rail API.
 */
export function watchTour(crawlId: string, onChange: () => void): () => void {
  const channel = supabase
    .channel(`tour-${crawlId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "crawl_nodes", filter: `crawl_id=eq.${crawlId}` }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "crawl_connections", filter: `crawl_id=eq.${crawlId}` }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "service_cache" }, onChange)
    .subscribe();
  const timer = setInterval(onChange, 60_000);
  return () => {
    clearInterval(timer);
    supabase.removeChannel(channel);
  };
}

/* ------------------------------------------------------------------ */
/* Changing trains (admin)                                             */
/* ------------------------------------------------------------------ */

export interface TrainOption {
  dep: string; // timetabled departure "HH:MM"
  arr: string | null; // timetabled arrival at the next stop
  expectedDep: string | null;
  expectedArr: string | null;
  delayMin: number | null;
  cancelled: boolean;
  status: string | null;
  platform: string | null;
  destination: string | null;
  operator: string | null;
  minsAway: number;
}

/** Trains from the same station that also call at the next stop, within an hour of the planned one. */
export async function getTrainOptions(args: {
  crawlId: string;
  from: string;
  to: string;
  dep: string;
}): Promise<{ options: TrainOption[]; note: string | null; fullDay?: boolean }> {
  const { data: s } = await supabase.auth.getSession();
  if (!s.session) throw new Error("Please enter your tour code again.");
  const { data, error } = await supabase.functions.invoke("train-options", {
    body: args,
    headers: { Authorization: `Bearer ${SUPABASE_ANON_JWT}`, "x-user-token": s.session.access_token },
  });
  if (error) {
    let msg = "Couldn't get live trains. Check your signal and try again.";
    try {
      const body = await (error as { context?: Response }).context?.json();
      if (body?.error) msg = body.error;
    } catch {}
    throw new Error(msg);
  }
  return data as { options: TrainOption[]; note: string | null; fullDay?: boolean };
}

/**
 * Admin: switch a leg to another train. Everyone's timetable updates.
 * `original` is the leg's first-planned train, kept so we can show it and undo.
 */
export async function changeTrain(
  connectionId: string,
  next: { dep: string; arr: string },
  original: { dep: string; arr: string } | null
): Promise<void> {
  const backToOriginal = original != null && original.dep === next.dep;
  const { error } = await supabase
    .from("crawl_connections")
    .update({
      scheduled_dep: next.dep,
      scheduled_arr: next.arr,
      service_id: null,
      original_dep: backToOriginal ? null : original?.dep ?? null,
      original_arr: backToOriginal ? null : original?.arr ?? null,
    })
    .eq("id", connectionId)
    .select("id");
  if (error) throw error;
}

/* ------------------------------------------------------------------ */
/* Choosing a pub (admin)                                              */
/* ------------------------------------------------------------------ */

/**
 * Admin: set the pub for a stop, for everyone. Saves the pub, points the stop
 * at it, and stores the walks from and back to the station.
 */
export async function choosePub(args: {
  nodeId: string;
  name: string;
  town: string | null;
  lat: number | null;
  lng: number | null;
  osmId: string | null;
  inboundConnId: string | null;
  outboundConnId: string | null;
  walkFrom: number;
  walkTo: number;
}): Promise<void> {
  const { data: s } = await supabase.auth.getSession();
  const uid = s.session?.user.id;
  if (!uid) throw new Error("Please enter your tour code again.");

  const { data: venue, error: vErr } = await supabase
    .from("venues")
    .insert({
      name: args.name,
      address: args.town,
      lat: args.lat,
      lng: args.lng,
      osm_id: args.osmId,
      source: args.osmId ? "osm" : "manual",
      created_by: uid,
    })
    .select("id")
    .single();
  if (vErr || !venue) throw vErr ?? new Error("Couldn't save the pub.");

  const updates = [
    supabase
      .from("crawl_nodes")
      .update({ venue_id: (venue as { id: string }).id, label: [args.name, args.town].filter(Boolean).join(", ") })
      .eq("id", args.nodeId)
      .select("id"),
  ];
  if (args.inboundConnId)
    updates.push(supabase.from("crawl_connections").update({ walk_from_station: args.walkFrom }).eq("id", args.inboundConnId).select("id"));
  if (args.outboundConnId)
    updates.push(supabase.from("crawl_connections").update({ walk_to_station: args.walkTo }).eq("id", args.outboundConnId).select("id"));
  const results = await Promise.all(updates);
  const failed = results.find((r) => r.error || !r.data?.length);
  if (failed) throw failed.error ?? new Error("Not allowed to change this tour.");
}
