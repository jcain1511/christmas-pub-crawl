import { parseHHMM, toTimeline, type Connection, type Minutes, type Plan, type PlanNode } from "../engine/schedule";

/**
 * Turns the rows loaded from Supabase into a Plan for the schedule engine.
 * Pure function (no network) so it can be unit-tested.
 */

export interface CrawlRow {
  id: string;
  name: string;
  crawl_date: string;
  share_code: string;
  station_buffer_min: number;
  tight_stay_min: number;
  status: string;
  is_test?: boolean;
  /** Set for tours made in the builder (others were set up by hand). */
  region?: string | null;
}

export interface NodeRow {
  id: string;
  position: number;
  type: PlanNode["type"];
  label: string;
  station_crs: string | null;
  available_from: string | null;
  weight: number | string | null;
  fixed_stay_min: number | null;
  min_stay_min: number | null;
  default_stay_min: number | null;
  completed_at: string | null;
  /** Ticked off as missed (no time there after a train change). */
  skipped?: boolean | null;
  venue: { name: string; address: string | null } | null;
}

export interface ConnectionRow {
  id?: string;
  position: number;
  kind: "walk" | "train" | "bus";
  walk_minutes: number | null;
  walk_to_station: number | null;
  walk_from_station: number | null;
  from_crs: string | null;
  to_crs: string | null;
  scheduled_dep: string | null;
  scheduled_arr: string | null;
  service_id: string | null;
  is_last_train_home: boolean;
  also_board_at: { crs: string; name: string; dep: string }[] | null;
  original_dep?: string | null;
  original_arr?: string | null;
}

export interface StationRow {
  crs: string;
  name: string;
}

/** One train's live status, written by the live-trains function. */
export interface LiveRow {
  service_key: string;
  found: boolean;
  delay_dep_min: number | null;
  delay_arr_min: number | null;
  cancelled: boolean;
  platform: string | null;
  status_text: string | null;
  fetched_at: string;
  /** Live times at every stop the train calls at after leaving. */
  calling_points?: { crs: string; st: string | null; et: string | null; at: string | null; cancelled?: boolean }[] | null;
}

export interface TourData {
  crawl: CrawlRow;
  nodes: NodeRow[];
  connections: ConnectionRow[];
  stations: StationRow[];
  /** Live rows for the tour's date (only exist on the day itself). */
  live?: LiveRow[];
}

/** Same key the live-trains function uses: "TBW|SLQ|11:41". */
export function liveKey(from: string, to: string, scheduledDep: string | null): string {
  const t = (scheduledDep ?? "").slice(0, 5);
  return `${from.trim()}|${to.trim()}|${t}`;
}

export interface BuiltTour {
  plan: Plan;
  stationNames: Record<string, string>;
  /** Node ids the admin has ticked off. */
  done: Record<string, boolean>;
  /** Of those, the ones skipped (missed) rather than finished. */
  skipped: Record<string, boolean>;
}

const PLACEHOLDER = /^pub to choose/i;

/** Live expected departure at a joining station (actual if it's already left). */
function joiningLive(
  point: { st: string | null; et: string | null; at: string | null; cancelled?: boolean } | undefined,
  planned: Minutes,
  trainCancelled: boolean
): { expectedDep?: Minutes | null; cancelledHere?: boolean; liveStatus?: string | null } {
  if (trainCancelled) return { cancelledHere: true, liveStatus: "Cancelled" };
  if (!point) return {};
  if (point.cancelled || /cancel/i.test(point.et ?? "")) return { cancelledHere: true, liveStatus: "Cancelled" };
  const text = point.at || point.et || "";
  if (/on time/i.test(text)) return { expectedDep: planned, liveStatus: "On time" };
  const clock = parseHHMM(text);
  if (clock != null) return { expectedDep: toTimeline(clock, planned), liveStatus: text };
  return { expectedDep: null, liveStatus: text || null }; // e.g. "Delayed"
}

export function planFromDb(data: TourData): BuiltTour {
  const nodes = [...data.nodes].sort((a, b) => a.position - b.position);
  const conns = [...data.connections].sort((a, b) => a.position - b.position);

  const stationNames: Record<string, string> = {};
  for (const s of data.stations) stationNames[s.crs.trim()] = s.name;

  const planNodes: PlanNode[] = nodes.map((n) => {
    const name = n.venue?.name ?? n.label;
    const town = n.venue?.address ?? undefined;
    const isPlaceholder = PLACEHOLDER.test(name);
    return {
      id: n.id,
      type: n.type,
      name,
      town,
      mapQuery: n.type === "pub" && !isPlaceholder ? [name, town].filter(Boolean).join(", ") : undefined,
      availableFrom: parseHHMM(n.available_from) ?? undefined,
      weight: n.weight != null ? Number(n.weight) : undefined,
      fixedStay: n.fixed_stay_min ?? undefined,
      minStay: n.min_stay_min ?? undefined,
      defaultStay: n.default_stay_min ?? undefined,
    };
  });

  // Times are stored as clock times; lay them on one timeline so trains after
  // midnight come after evening ones.
  let ref: Minutes | null = null;
  const onLine = (value: string | null): Minutes | null => {
    const clock = parseHHMM(value);
    if (clock == null) return null;
    const t = ref == null ? clock : toTimeline(clock, ref);
    ref = t;
    return t;
  };

  const liveByKey = new Map((data.live ?? []).map((r) => [r.service_key, r]));

  const planConns: Connection[] = conns.map((c) => {
    if (c.kind === "walk") return { kind: "walk", minutes: c.walk_minutes ?? 0 };
    const dep = onLine(c.scheduled_dep);
    const arr = onLine(c.scheduled_arr);
    if (dep == null || arr == null) throw new Error(`Connection ${c.position} is missing its train times.`);
    const live = liveByKey.get(liveKey(c.from_crs ?? "", c.to_crs ?? "", c.scheduled_dep));
    const alsoBoardAt = (c.also_board_at ?? []).flatMap((b) => {
      const clock = parseHHMM(b.dep);
      if (clock == null) return [];
      const planned = toTimeline(clock, dep);
      const point = live?.found ? live.calling_points?.find((p) => p.crs === b.crs) : undefined;
      return [{ crs: b.crs, name: b.name, dep: planned, ...joiningLive(point, planned, live?.cancelled ?? false) }];
    });
    return {
      kind: "train",
      walkToStation: c.walk_to_station ?? 0,
      walkFromStation: c.walk_from_station ?? 0,
      isLastTrainHome: c.is_last_train_home,
      // Joining-station times belong to the original train only.
      alsoBoardAt: c.original_dep ? [] : alsoBoardAt,
      train: {
        serviceId: c.service_id,
        connectionId: c.id ?? null,
        originalDep: c.original_dep ? toTimeline(parseHHMM(c.original_dep)!, dep) : null,
        originalArr: c.original_arr ? toTimeline(parseHHMM(c.original_arr)!, dep) : null,
        fromCrs: (c.from_crs ?? "").trim(),
        toCrs: (c.to_crs ?? "").trim(),
        scheduledDep: dep,
        scheduledArr: arr,
        ...liveFields(liveByKey.get(liveKey(c.from_crs ?? "", c.to_crs ?? "", c.scheduled_dep)), dep, arr),
      },
    };
  });

  const done: Record<string, boolean> = {};
  const skipped: Record<string, boolean> = {};
  for (const n of nodes) if (n.completed_at) done[n.id] = true;
  for (const n of nodes) if (n.completed_at && n.skipped) skipped[n.id] = true;

  return {
    plan: {
      stationBuffer: data.crawl.station_buffer_min,
      tightStayMinutes: data.crawl.tight_stay_min,
      nodes: planNodes,
      connections: planConns,
    },
    stationNames,
    done,
    skipped,
  };
}

/**
 * Live delays are applied to OUR planned times. (On a test tour the matched
 * real train may be a few minutes off the plan; its lateness still applies.)
 */
function liveFields(row: LiveRow | undefined, dep: Minutes, arr: Minutes) {
  if (!row || !row.found) return {};
  return {
    expectedDep: row.cancelled ? null : row.delay_dep_min != null ? dep + row.delay_dep_min : dep,
    expectedArr: row.cancelled ? null : row.delay_arr_min != null ? arr + row.delay_arr_min : null,
    cancelled: row.cancelled,
    platform: row.platform,
    liveCheckedAt: row.fetched_at,
    liveStatus: row.status_text,
  };
}

/** "2026-12-12" → "Saturday 12 December" */
export function formatCrawlDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return `${days[date.getUTCDay()]} ${d} ${months[m - 1]}`;
}
