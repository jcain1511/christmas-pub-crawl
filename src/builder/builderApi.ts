import { rememberName } from "../api";
import { supabase } from "../supabase";
import type { ChosenTrain } from "./legs";
import type { TrainOption } from "./planner";
import { tourRows, trainsInUse, type ConnRow } from "./tourRows";
import type { RegionId } from "./regionStations";

/**
 * The tour builder's side of the database. Building and "My tours" need a
 * proper account (email sign-in); joining a tour with a code still doesn't.
 */

export interface Account {
  id: string;
  email: string;
}

/** The signed-in account, or null if there isn't one (or it's only a code sign-in). */
export async function getAccount(): Promise<Account | null> {
  const { data } = await supabase.auth.getSession();
  const u = data.session?.user;
  if (!u || u.is_anonymous || !u.email) return null;
  return { id: u.id, email: u.email };
}

/** The password rules, each with whether it's met (shown as a live checklist). */
export function passwordChecks(pw: string): { label: string; ok: boolean }[] {
  return [
    { label: "At least 10 characters", ok: pw.length >= 10 },
    { label: "An upper-case letter", ok: /[A-Z]/.test(pw) },
    { label: "A lower-case letter", ok: /[a-z]/.test(pw) },
    { label: "A number", ok: /[0-9]/.test(pw) },
    { label: "A symbol, like ! ? # or £", ok: /[^A-Za-z0-9\s]/.test(pw) },
  ];
}

const validEmail = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

/**
 * Email + password for now. (Emailed 6-digit codes need our own email
 * service, which comes with the website's domain.)
 */
export async function signInWithPassword(email: string, password: string): Promise<Account> {
  const clean = email.trim().toLowerCase();
  if (!validEmail(clean)) throw new Error("Please enter a valid email address.");
  const { data, error } = await supabase.auth.signInWithPassword({ email: clean, password });
  if (error || !data.user?.email) {
    if (/confirm/i.test(error?.message ?? "")) throw new Error("Please tap the link in your confirmation email first, then sign in.");
    if (/invalid/i.test(error?.message ?? "")) throw new Error("That email and password don't match.");
    throw new Error("Couldn't sign in. Check your signal and try again.");
  }
  return { id: data.user.id, email: data.user.email };
}

/**
 * Create an account. Returns the account if it's ready straight away, or null
 * if Supabase has emailed a confirmation link that needs tapping first.
 */
export async function createAccount(
  email: string,
  password: string,
  marketingOptIn: boolean,
  name: string
): Promise<Account | null> {
  const clean = email.trim().toLowerCase();
  if (!name.trim()) throw new Error("Please tell us your name.");
  if (!validEmail(clean)) throw new Error("Please enter a valid email address.");
  if (passwordChecks(password).some((c) => !c.ok)) throw new Error("Your password doesn't meet all the rules yet.");
  const { data, error } = await supabase.auth.signUp({
    email: clean,
    password,
    options: { data: { marketing_opt_in: marketingOptIn, name: name.trim(), confirmed_18_plus_at: new Date().toISOString() } },
  });
  if (error) {
    if (/registered|exists/i.test(error.message)) throw new Error("There's already an account with that email. Sign in instead.");
    if (/rate|seconds|too many/i.test(error.message)) throw new Error("Please wait a minute and try again.");
    if (/password/i.test(error.message)) throw new Error(error.message);
    if (/not authori[sz]ed/i.test(error.message)) throw new Error("While we're testing, accounts can only be made with team email addresses.");
    throw new Error(error.message || "Couldn't create the account. Try again.");
  }
  if (data.session && data.user?.email) return { id: data.user.id, email: data.user.email };
  return null;
}

export async function signOutAccount(): Promise<void> {
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
}

/** Permanently delete the signed-in account and every tour it owns. */
export async function deleteMyAccount(): Promise<void> {
  const { error } = await supabase.rpc("delete_my_account");
  if (error) {
    throw new Error(
      /function .*does not exist|schema cache/i.test(error.message)
        ? "Account deletion isn't switched on yet (database update delete_my_account.sql)."
        : "Couldn't delete your account. Try again."
    );
  }
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
}

export interface TourSummary {
  id: string;
  name: string;
  crawl_date: string;
  region: string | null;
  status: string;
  share_code: string;
  admin_code: string | null;
  stops: number;
  role: "admin" | "member";
  is_owner: boolean;
  people: number | null; // organisers only
  is_test?: boolean;
  test_paused?: boolean;
}

/** Switch a test tour off (it stops moving to today, no alerts) or back on (today, reset). */
export async function setTestPaused(id: string, paused: boolean): Promise<void> {
  const { error } = await supabase.rpc("set_test_paused", { p_crawl: id, p_paused: paused });
  if (error) throw new Error(paused ? "Couldn't switch the test tour off. Try again." : "Couldn't switch the test tour on. Try again.");
}

/** Leave a tour you joined. Before its date you're taken off; after, it stays counted but leaves your list. */
export async function leaveMyTour(id: string): Promise<void> {
  const { error } = await supabase.rpc("leave_my_tour", { p_crawl: id });
  if (error) throw new Error(/own/i.test(error.message) ? "It's your tour, so delete it instead." : "Couldn't leave the tour. Try again.");
}

/** Organisers: how many people have joined. */
export async function tourPeople(id: string): Promise<{ total: number; with_account: number; admins: number } | null> {
  const { data, error } = await supabase.rpc("tour_people", { p_crawl: id });
  if (error) return null;
  const row = (Array.isArray(data) ? data[0] : data) as { total: number; with_account: number; admins: number } | undefined;
  return row ?? null;
}

export async function myTours(): Promise<TourSummary[]> {
  const { data, error } = await supabase.rpc("my_tours");
  if (error) throw new Error("Couldn't load your tours. Check your signal and try again.");
  return (data ?? []) as TourSummary[];
}

/* ------------------------------------------------------------------ */
/* A tour being built                                                  */
/* ------------------------------------------------------------------ */

export interface DraftStop {
  key: string; // local id for lists
  venueId: string | null;
  crs: string;
  stationName: string;
  pubName: string;
  street: string | null;
  lat: number | null;
  lng: number | null;
  osmId: string | null;
  walkFrom: number; // minutes, station → pub
  walkTo: number; // minutes, pub → station
  stay: number; // minutes in the pub
  /** Ticked off on the day: locked, and kept when the tour is saved. */
  doneAt?: string | null;
}

export interface Draft {
  id: string | null;
  name: string;
  date: string; // YYYY-MM-DD
  region: RegionId;
  startCrs: string | null;
  /** Meet at the first pub (no train or walk to it): startCrs is then that pub's station. */
  startAtPub?: boolean;
  /** Finish somewhere other than the start (null: back where you started). */
  endCrs: string | null;
  startTime: string; // HH:MM
  finishBy: string; // HH:MM
  /** Minutes on the platform before each train. */
  buffer: number;
  /** Stations people join the first train at, with its time there. */
  pickups: Pickup[];
  stops: DraftStop[];
  /** Trains picked per journey (see legs.ts). */
  trains: Record<string, ChosenTrain>;
  isOwner: boolean;
  /** Made in the builder. Tours set up by hand can't be saved from here. */
  builderMade?: boolean;
  /** Every journey has a train saved, so the tour-day view works. */
  ready?: boolean;
  shareCode?: string;
  adminCode?: string;
}

export interface Pickup {
  crs: string;
  name: string;
  dep: string; // HH:MM
}

export interface Organiser {
  name: string;
  is_owner: boolean;
  is_you: boolean;
}

export interface Person {
  name: string;
  role: "admin" | "member";
  is_you: boolean;
  has_account: boolean;
  left_at?: string | null; // left before the tour date
}

/** Organisers: everyone on the tour, by name. */
export async function tourPeopleList(id: string): Promise<Person[]> {
  const { data, error } = await supabase.rpc("tour_people_list", { p_crawl: id });
  return error ? [] : ((data ?? []) as Person[]);
}

/** Your name on your account (null if not set yet). */
export async function myName(): Promise<string | null> {
  const { data, error } = await supabase.rpc("my_name");
  const name = error ? null : ((data as string | null) ?? null);
  rememberName(name); // your account's name is the one to offer next time
  return name;
}

export async function setMyName(name: string): Promise<void> {
  const { error } = await supabase.rpc("set_my_name", { p_name: name.trim() });
  if (error) throw new Error("Couldn't save your name. Try again.");
  rememberName(name);
}

export async function tourOrganisers(id: string): Promise<Organiser[]> {
  const { data, error } = await supabase.rpc("tour_organisers", { p_crawl: id });
  return error ? [] : ((data ?? []) as Organiser[]);
}

export const newKey = () => Math.random().toString(36).slice(2, 10);

export async function loadDraft(id: string): Promise<Draft> {
  const crawlRow = async () => {
    const full = await supabase
      .from("crawls")
      .select("id,owner_id,name,crawl_date,region,finish_by,finish_crs,share_code,planned_trains,station_buffer_min,pickups")
      .eq("id", id)
      .single();
    // Before the newer database updates are run, some columns aren't there yet.
    if (full.error && /planned_trains|finish_crs|pickups/i.test(full.error.message))
      return supabase.from("crawls").select("id,owner_id,name,crawl_date,region,finish_by,share_code,station_buffer_min").eq("id", id).single();
    return full;
  };
  const [crawl, nodes, codes, conns] = await Promise.all([
    crawlRow(),
    supabase
      .from("crawl_nodes")
      .select("position,type,label,station_crs,available_from,default_stay_min,walk_from_min,walk_to_min,venue_id,completed_at,venue:venues(name,address,lat,lng,osm_id)")
      .eq("crawl_id", id)
      .order("position"),
    supabase.rpc("crawl_admin_code", { p_crawl: id }),
    supabase.from("crawl_connections").select("position,kind,scheduled_dep,scheduled_arr").eq("crawl_id", id).order("position"),
  ]);
  if (crawl.error || nodes.error) throw new Error("Couldn't open that tour. Check your signal and try again.");
  const c = crawl.data as {
    id: string;
    owner_id: string | null;
    name: string;
    crawl_date: string;
    region: string | null;
    finish_by: string | null;
    share_code: string;
    planned_trains?: Record<string, ChosenTrain> | null;
    finish_crs?: string | null;
    station_buffer_min?: number | null;
    pickups?: Pickup[] | null;
  };
  const { data: sess } = await supabase.auth.getSession();
  type N = {
    type: string;
    label: string;
    station_crs: string | null;
    available_from: string | null;
    default_stay_min: number | null;
    walk_from_min: number | null;
    walk_to_min: number | null;
    venue_id: string | null;
    completed_at: string | null;
    venue: { name: string; address: string | null; lat: number | null; lng: number | null; osm_id: string | null } | null;
  };
  const rows = (nodes.data ?? []) as unknown as N[];
  const origin = rows.find((n) => n.type === "origin");
  const { data: st } = await supabase.from("stations").select("crs,name");
  const stationName = (crs: string | null) => (st ?? []).find((s: { crs: string }) => s.crs === crs)?.name ?? crs ?? "";
  const draft: Draft = {
    id: c.id,
    name: c.name,
    date: c.crawl_date,
    region: (c.region as RegionId) ?? "south-east",
    builderMade: !!c.region,
    startCrs: origin?.station_crs ?? null,
    startAtPub: (origin?.label ?? "").startsWith("Meet at "),
    endCrs: c.finish_crs?.trim() || null,
    startTime: (origin?.available_from ?? "11:00").slice(0, 5),
    finishBy: (c.finish_by ?? "23:00").slice(0, 5),
    buffer: c.station_buffer_min ?? 5,
    pickups: c.pickups ?? [],
    shareCode: c.share_code,
    adminCode: (codes.data as string | null) ?? undefined,
    trains: c.planned_trains ?? {},
    isOwner: !!c.owner_id && c.owner_id === sess.session?.user.id,
    ready: (conns.data ?? []).length > 0,
    stops: rows
      .filter((n) => n.type === "pub")
      .map((n) => ({
        key: newKey(),
        venueId: n.venue_id,
        crs: n.station_crs ?? "",
        stationName: stationName(n.station_crs),
        pubName: n.venue?.name ?? n.label,
        street: n.venue?.address ?? null,
        lat: n.venue?.lat ?? null,
        lng: n.venue?.lng ?? null,
        osmId: n.venue?.osm_id ?? null,
        walkFrom: n.walk_from_min ?? 5,
        walkTo: n.walk_to_min ?? 5,
        stay: n.default_stay_min ?? 60,
        doneAt: n.completed_at,
      })),
  };
  draft.trains = trainsInUse(draft, (conns.data ?? []) as ConnRow[], stationName);
  return draft;
}


/** A save error with the database's reason added, so problems can be fixed. */
function saveError(what: string, e: { message?: string } | null | undefined): Error {
  const why = e?.message ?? "";
  if (/pickups/i.test(why)) return new Error(`${what}: the "pick-ups" database update hasn't been run yet (20261127090000_pickups.sql).`);
  if (/finish_crs/i.test(why)) return new Error(`${what}: the "finish station" database update hasn't been run yet (20261127050000_finish_station.sql).`);
  if (/fetch|network/i.test(why)) return new Error(`${what}. Check your signal and try again.`);
  return new Error(why ? `${what}. (${why})` : `${what}. Try again.`);
}

/** Save the whole tour (new or changed). Returns it with its id and codes. */
export async function saveDraft(d: Draft): Promise<Draft> {
  const account = await getAccount();
  if (!account) throw new Error("Please sign in again to save.");
  if (!d.name.trim()) throw new Error("Give the tour a name.");
  if (!d.date) throw new Error("Choose the date of the tour. You can change it later.");
  if (!d.startCrs) throw new Error("Choose where the tour starts.");
  // Saving rewrites every stop and train, which would lose a hand-made tour's
  // extras (pick-up stations, original trains). Those are changed on the day instead.
  if (d.id && d.builderMade === false) throw new Error("This tour was set up outside the builder, so change it from the tour itself (⚙️).");

  let id = d.id;
  const fields: Record<string, unknown> = {
    name: d.name.trim(),
    crawl_date: d.date,
    region: d.region,
    finish_by: d.finishBy,
    station_buffer_min: d.buffer,
  };
  if (Object.keys(d.trains).length) fields.planned_trains = d.trains;
  if (d.endCrs || d.id) fields.finish_crs = d.endCrs;
  if (d.pickups.length || d.id) fields.pickups = d.pickups;
  if (id) {
    const { error } = await supabase.from("crawls").update(fields).eq("id", id).select("id");
    if (error) throw saveError("Couldn't save the tour", error);
  } else {
    const { data, error } = await supabase
      .from("crawls")
      .insert({ ...fields, owner_id: account.id })
      .select("id")
      .single();
    if (error || !data) throw saveError("Couldn't create the tour", error);
    id = (data as { id: string }).id;
  }

  // Pubs not saved before get a venue row first.
  const stops: DraftStop[] = [];
  for (const s of d.stops) {
    if (s.venueId) {
      stops.push(s);
      continue;
    }
    const { data, error } = await supabase
      .from("venues")
      .insert({
        name: s.pubName,
        address: s.street,
        lat: s.lat,
        lng: s.lng,
        osm_id: s.osmId,
        nearest_crs: s.crs,
        source: s.osmId ? "osm" : "manual",
        created_by: account.id,
      })
      .select("id")
      .single();
    if (error || !data) throw saveError("Couldn't save one of the pubs", error);
    stops.push({ ...s, venueId: (data as { id: string }).id });
  }

  // The stops and journeys: simplest to replace them all.
  const del = await supabase.from("crawl_connections").delete().eq("crawl_id", id);
  const delNodes = await supabase.from("crawl_nodes").delete().eq("crawl_id", id);
  if (del.error || delNodes.error) throw saveError("Couldn't save the stops", del.error ?? delNodes.error);
  const { data: st } = await supabase.from("stations").select("crs,name").in("crs", [d.startCrs, d.endCrs ?? d.startCrs]);
  const nameOf = (crs: string) => ((st ?? []) as { crs: string; name: string }[]).find((x) => x.crs.trim() === crs)?.name ?? crs;
  const { nodes, connections } = tourRows(d, stops, nameOf(d.startCrs), d.endCrs ? nameOf(d.endCrs) : undefined);
  const ins = await supabase.from("crawl_nodes").insert(nodes.map((n) => ({ ...n, crawl_id: id })));
  if (ins.error) throw saveError("Couldn't save the stops", ins.error);
  if (connections.length) {
    const c = await supabase.from("crawl_connections").insert(connections.map((x) => ({ ...x, crawl_id: id })));
    if (c.error) throw saveError("Couldn't save the trains", c.error);
  }

  return loadDraft(id!);
}

export async function deleteTour(id: string): Promise<void> {
  const { error } = await supabase.from("crawls").delete().eq("id", id);
  if (error) throw new Error("Couldn't delete the tour. Try again.");
}

/* ------------------------------------------------------------------ */
/* Planned timetable                                                   */
/* ------------------------------------------------------------------ */

/** Every train on a date from one station that stops at another. */
/** Timetable place names carry railway notes, e.g. "Victoria (C) (Tps Indic. Only)" → "Victoria". */
export function cleanDest(d: string | null): string | null {
  if (!d) return d;
  const out = d.replace(/\s*\((?:[A-Z]{1,2}|[^)]*\bTps\b[^)]*|[^)]*\bOnly\)?[^)]*)\)/gi, "").replace(/\s{2,}/g, " ").trim();
  return out || d;
}

export async function trainsBetween(from: string, to: string, date: string): Promise<TrainOption[]> {
  const { data, error } = await supabase.rpc("trains_between", { p_from: from, p_to: to, p_date: date, p_after: 0, p_before: 1800 });
  if (error) throw new Error("Couldn't load the trains. Check your signal and try again.");
  type Row = { uid: string; dep_min: number; arr_min: number; minutes: number; dest: string | null; is_bus: boolean };
  return ((data ?? []) as Row[]).map((r) => ({ uid: r.uid, dep: r.dep_min, arr: r.arr_min, minutes: r.minutes, dest: cleanDest(r.dest), isBus: r.is_bus }));
}

/** How far ahead the timetable goes. */
export async function timetableStatus(): Promise<{ validTo: string | null; loadedAt: string | null }> {
  const { data } = await supabase.rpc("timetable_status");
  const row = (Array.isArray(data) ? data[0] : data) as { valid_to: string | null; loaded_at: string | null } | undefined;
  return { validTo: row?.valid_to ?? null, loadedAt: row?.loaded_at ?? null };
}

/**
 * "Just you" / "You + 3 others", counting you (the organiser looking) apart
 * from everyone else who's joined. `total` includes you.
 */
export function peopleLabel(total: number, past = false): string {
  const others = Math.max(0, total - 1);
  if (others === 0) return past ? "Just you" : "Just you so far";
  return `You + ${others} ${others === 1 ? "other" : "others"}`;
}

/** The stations a train stops at between two stations (for pick-ups along the way). */
export async function trainStops(from: string, to: string, date: string, depMin: number): Promise<{ crs: string; dep: number }[]> {
  const { data, error } = await supabase.rpc("train_stops", { p_from: from, p_to: to, p_date: date, p_dep: depMin });
  if (error) return [];
  return ((data ?? []) as { crs: string; dep_min: number }[]).map((r) => ({ crs: r.crs.trim(), dep: r.dep_min }));
}

/**
 * Chugalong: sign-up and sign-in are open in the app. (Building a tour is still checked by the
 * database — builder_open() — and will sit behind the in-app paywall.)
 */
export const BUILDER_OPEN = true;

/** Testers (set in the database) can make daily test copies of a tour. */
export async function amTester(): Promise<boolean> {
  const { data, error } = await supabase.rpc("am_tester");
  return !error && data === true;
}

/** A copy of this tour that moves to today every night (ticks and train changes reset). */
export async function makeDailyTest(id: string): Promise<string> {
  const { data, error } = await supabase.rpc("make_daily_test", { p_crawl: id });
  if (error || !data) throw new Error("Couldn't make the test copy. Try again.");
  return data as string;
}
