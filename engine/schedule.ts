/**
 * Mind the Pub — schedule engine
 * ================================
 *
 * One pure function, `computeSchedule(plan)`, turns a crawl plan into a full
 * timetable: when to arrive at each pub, how long you get there, when to
 * leave, and warnings (cancellations, missed connections, tight stops).
 *
 * Rules carried over from the summer web app:
 *   - leave pub   = train departure − station buffer − walk to station
 *   - arrive pub  = train arrival + walk from station
 *   - pub time    = arrive → leave, minus any walking in between
 *   - several pubs between two trains (the old "Canterbury" case) share the
 *     window: walking is taken off first, then the rest is split between them
 *
 * Things it does that the web app didn't:
 *   - works for any number of pubs between trains, in any town
 *   - uses live departure AND arrival estimates, not just "delay from last stop"
 *   - handles interchanges (change trains, no pub) and missed connections
 *   - times are minutes from midnight on the crawl date and can go past 1440,
 *     so a 00:10 last train sorts after a 23:40 one
 *
 * No imports, no React, no database — so the phone app, the Supabase Edge
 * Function and the tests all run exactly the same code.
 */

/** Minutes after 00:00 on the crawl date. May exceed 1440 (after midnight). */
export type Minutes = number;

export interface TrainService {
  /** Rail Data serviceID / RID, if known. Manual trains can leave this out. */
  serviceId?: string | null;
  fromCrs: string;
  toCrs: string;
  scheduledDep: Minutes;
  scheduledArr: Minutes;
  /** Live estimate. Leave undefined/null when there's no live data yet. */
  expectedDep?: Minutes | null;
  expectedArr?: Minutes | null;
  cancelled?: boolean;
  /** Display only: live platform, when the live feed last checked, and its status text. */
  platform?: string | null;
  liveCheckedAt?: string | null;
  liveStatus?: string | null;
  /** Display only: the database row for this leg, and the planned departure before an admin swapped trains. */
  connectionId?: string | null;
  originalDep?: Minutes | null;
  originalArr?: Minutes | null;
}

export type Connection =
  | { kind: "walk"; minutes: number }
  | {
      kind: "train";
      /** Walk from the previous place (pub) to the station. */
      walkToStation: number;
      /** Walk from the arrival station to the next place. */
      walkFromStation: number;
      train: TrainService;
      /** Flags the train that gets everyone home — problems here are major. */
      isLastTrainHome?: boolean;
      /** Earlier stops where some of the group get on this same train. Display only. */
      alsoBoardAt?: BoardingPoint[];
    };

export interface BoardingPoint {
  crs: string;
  name: string;
  /** Scheduled departure from that station. */
  dep: Minutes;
  /** Display only, from the live feed: expected departure there, and whether the train skips it. */
  expectedDep?: Minutes | null;
  cancelledHere?: boolean;
  liveStatus?: string | null;
}

export type NodeType = "origin" | "pub" | "interchange" | "end";

export interface PlanNode {
  id: string;
  type: NodeType;
  name: string;
  /** Origin only: when the group is ready to set off (used if it walks first). */
  availableFrom?: Minutes;
  /** Pub only: relative share of free time (default 1). */
  weight?: number;
  /** Pub only: fixed minutes here, taken before the rest is shared out. */
  fixedStay?: number;
  /** Pub only: warn if the shared-out time drops below this. */
  minStay?: number;
  /** Pub only: used when nothing after this pub fixes a leave time. */
  defaultStay?: number;
  /** Display only: the town, shown under the pub name. */
  town?: string;
  /** Display only: what to search in Google Maps for this place. */
  mapQuery?: string;
}

export interface Plan {
  /** Minutes allowed at the station before a train departs. */
  stationBuffer: number;
  /** nodes[i] → connections[i] → nodes[i+1]. */
  nodes: PlanNode[];
  connections: Connection[];
  /** Stays shorter than this get a "tight" warning. Default 15. */
  tightStayMinutes?: number;
}

export interface NodeTiming {
  nodeId: string;
  type: NodeType;
  name: string;
  arrive: Minutes | null;
  leave: Minutes | null;
  /** Pubs only. */
  stayMinutes: number | null;
}

export interface ConnectionTiming {
  index: number;
  kind: "walk" | "train";
  /** Train only: when to leave the previous place. */
  leaveBy?: Minutes | null;
  /** Train only: when to be on the platform (departure − buffer). */
  atStation?: Minutes | null;
  dep?: Minutes | null;
  arr?: Minutes | null;
  delayMinutes?: number;
  cancelled?: boolean;
  isLastTrainHome?: boolean;
}

export type WarningSeverity = "info" | "warning" | "major";

export type WarningCode =
  | "TRAIN_CANCELLED"
  | "TRAIN_DELAYED"
  | "MISSED_CONNECTION"
  | "TIGHT_STOP"
  | "LAST_TRAIN_AT_RISK";

export interface ScheduleWarning {
  severity: WarningSeverity;
  code: WarningCode;
  message: string;
  nodeId?: string;
  connectionIndex?: number;
}

export interface Schedule {
  nodes: NodeTiming[];
  connections: ConnectionTiming[];
  warnings: ScheduleWarning[];
}

const DEFAULT_STAY = 45;

/* ------------------------------------------------------------------ */
/* Time helpers                                                        */
/* ------------------------------------------------------------------ */

/** "14:05" → 845. Returns null for anything that isn't a clock time. */
export function parseHHMM(value: string | null | undefined): Minutes | null {
  if (value == null) return null;
  const m = String(value).trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** 845 → "14:05", 1450 → "00:10". */
export function formatHHMM(value: Minutes | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const v = ((Math.round(value) % 1440) + 1440) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
}

/**
 * Put a clock time on the crawl timeline, given a nearby reference.
 * 00:10 with reference 23:30 (1410) → 1450, not 10.
 */
export function toTimeline(clock: Minutes, reference: Minutes): Minutes {
  let t = clock;
  while (t - reference < -720) t += 1440;
  while (t - reference > 720) t -= 1440;
  return t;
}

/** Live departure time to use for a train (null if cancelled). */
export function effectiveDeparture(train: TrainService): Minutes | null {
  if (train.cancelled) return null;
  return train.expectedDep ?? train.scheduledDep;
}

/** Live arrival time to use. If only a departure delay is known, carry it through. */
export function effectiveArrival(train: TrainService): Minutes | null {
  if (train.cancelled) return null;
  if (train.expectedArr != null) return train.expectedArr;
  const depDelay = (train.expectedDep ?? train.scheduledDep) - train.scheduledDep;
  return train.scheduledArr + Math.max(0, depDelay);
}

/* ------------------------------------------------------------------ */
/* The engine                                                          */
/* ------------------------------------------------------------------ */

export function computeSchedule(plan: Plan): Schedule {
  const { nodes, connections } = plan;
  if (connections.length !== Math.max(0, nodes.length - 1)) {
    throw new Error(
      `Plan has ${nodes.length} places but ${connections.length} connections; expected ${nodes.length - 1}.`
    );
  }

  const buffer = Math.max(0, plan.stationBuffer);
  const tight = plan.tightStayMinutes ?? 15;
  const warnings: ScheduleWarning[] = [];

  const nodeTimes: NodeTiming[] = nodes.map((n) => ({
    nodeId: n.id,
    type: n.type,
    name: n.name,
    arrive: null,
    leave: null,
    stayMinutes: null,
  }));

  /* 1. Trains are the fixed points. Work out each one first. */
  const connTimes: ConnectionTiming[] = connections.map((c, index) => {
    if (c.kind === "walk") return { index, kind: "walk" };

    const t = c.train;
    // A cancelled train still gets planned times so the screen has something
    // to show; the warning tells everyone it needs re-planning.
    const dep = effectiveDeparture(t) ?? t.scheduledDep;
    const arr = effectiveArrival(t) ?? t.scheduledArr;
    const delay = Math.max(0, dep - t.scheduledDep);

    if (t.cancelled) {
      warnings.push({
        severity: "major",
        code: c.isLastTrainHome ? "LAST_TRAIN_AT_RISK" : "TRAIN_CANCELLED",
        message: c.isLastTrainHome
          ? `The last train home (${formatHHMM(t.scheduledDep)} ${t.fromCrs}→${t.toCrs}) is cancelled.`
          : `The ${formatHHMM(t.scheduledDep)} ${t.fromCrs}→${t.toCrs} is cancelled.`,
        connectionIndex: index,
      });
    } else if (delay > 0) {
      warnings.push({
        severity: "info",
        code: "TRAIN_DELAYED",
        message: `The ${formatHHMM(t.scheduledDep)} ${t.fromCrs}→${t.toCrs} is running ${mins(delay)} late.`,
        connectionIndex: index,
      });
    }

    return {
      index,
      kind: "train",
      dep,
      arr,
      atStation: dep - buffer,
      leaveBy: dep - buffer - c.walkToStation,
      delayMinutes: delay,
      cancelled: Boolean(t.cancelled),
      isLastTrainHome: Boolean(c.isLastTrainHome),
    };
  });

  /* 2. Split the day into windows between trains and fill each one. */
  let i = 0;
  while (i < nodes.length) {
    // A window starts at node i. Find how it is entered.
    const start = i;
    let enterTime: Minutes | null;

    if (start === 0) {
      const origin = nodes[0];
      enterTime = origin.availableFrom ?? null;
    } else {
      const prev = connections[start - 1];
      const prevTime = connTimes[start - 1];
      enterTime =
        prev.kind === "train" && prevTime.arr != null
          ? prevTime.arr + prev.walkFromStation
          : null; // only trains start windows (walks stay inside one)
    }

    // Extend the window over walk connections.
    let end = start;
    while (end < connections.length && connections[end].kind === "walk") end++;
    // Nodes start..end are in this window. Exit is connections[end] (a train) or nothing.

    const exitConn = end < connections.length ? connections[end] : null;
    const exitTime =
      exitConn && exitConn.kind === "train" ? connTimes[end].leaveBy ?? null : null;

    fillWindow({
      plan,
      start,
      end,
      enterTime,
      exitTime,
      nodeTimes,
      warnings,
      tight,
      exitConnIndex: exitConn ? end : null,
    });

    i = end + 1;
  }

  // The first node of a window that starts with a train has no arrival of its own
  // if it's the origin (you're already there). Give it its leave time only.

  return { nodes: nodeTimes, connections: connTimes, warnings };
}

interface WindowArgs {
  plan: Plan;
  start: number;
  end: number;
  enterTime: Minutes | null;
  exitTime: Minutes | null;
  nodeTimes: NodeTiming[];
  warnings: ScheduleWarning[];
  tight: number;
  exitConnIndex: number | null;
}

function fillWindow(a: WindowArgs): void {
  const { plan, start, end, nodeTimes, warnings, tight } = a;
  const nodes = plan.nodes;
  const walks: number[] = [];
  for (let k = start; k < end; k++) {
    const c = plan.connections[k];
    walks.push(c.kind === "walk" ? Math.max(0, c.minutes) : 0);
  }
  const walking = walks.reduce((s, w) => s + w, 0);
  const pubIdx: number[] = [];
  for (let k = start; k <= end; k++) if (nodes[k].type === "pub") pubIdx.push(k);

  let enter = a.enterTime;
  let exit = a.exitTime;

  // Origin with a train straight away: you're there until you leave.
  if (enter == null && exit != null && pubIdx.length === 0) {
    nodeTimes[start].leave = exit;
    return;
  }

  // Open end (after the last train, or nothing fixes the leave time):
  // use each pub's default/fixed stay.
  if (exit == null) {
    if (enter == null) return;
    let t = enter;
    for (let k = start; k <= end; k++) {
      const n = nodes[k];
      nodeTimes[k].arrive = t;
      const stay = n.type === "pub" ? n.fixedStay ?? n.defaultStay ?? DEFAULT_STAY : 0;
      if (n.type === "pub") nodeTimes[k].stayMinutes = stay;
      t += stay;
      nodeTimes[k].leave = n.type === "end" ? null : t;
      if (k < end) t += walks[k - start];
    }
    return;
  }

  // Open start (walk from origin with no availableFrom): work backwards
  // from the exit using default stays.
  if (enter == null) {
    let t = exit;
    for (let k = end; k >= start; k--) {
      const n = nodes[k];
      nodeTimes[k].leave = t;
      const stay = n.type === "pub" ? n.fixedStay ?? n.defaultStay ?? DEFAULT_STAY : 0;
      if (n.type === "pub") nodeTimes[k].stayMinutes = stay;
      t -= stay;
      nodeTimes[k].arrive = n.type === "origin" ? null : t;
      if (k > start) t -= walks[k - start - 1];
    }
    return;
  }

  // Fixed both ends: share the free time.
  const total = exit - enter;
  const free = total - walking;

  if (free < 0) {
    const exitConn = a.exitConnIndex != null ? plan.connections[a.exitConnIndex] : null;
    const last = exitConn && exitConn.kind === "train" && exitConn.isLastTrainHome;
    warnings.push({
      severity: "major",
      code: last ? "LAST_TRAIN_AT_RISK" : "MISSED_CONNECTION",
      message:
        pubIdx.length === 0
          ? `Connection at ${nodes[start].name} is ${mins(-free)} short.`
          : `Not enough time to reach the next train from ${nodes[pubIdx[pubIdx.length - 1]].name} — ${mins(-free)} short.`,
      nodeId: nodes[end].id,
      connectionIndex: a.exitConnIndex ?? undefined,
    });
  }

  const stays = sharePubTime(pubIdx.map((k) => nodes[k]), Math.max(0, free));

  let t = enter;
  let p = 0;
  for (let k = start; k <= end; k++) {
    const n = nodes[k];
    nodeTimes[k].arrive = n.type === "origin" ? null : t;
    if (n.type === "pub") {
      const stay = stays[p++];
      nodeTimes[k].stayMinutes = stay;
      t += stay;
      const min = n.minStay ?? tight;
      if (free >= 0 && stay < min) {
        warnings.push({
          severity: "warning",
          code: "TIGHT_STOP",
          message: `Only ${mins(stay)} at ${n.name}.`,
          nodeId: n.id,
        });
      }
    }
    nodeTimes[k].leave = n.type === "end" ? null : k === end ? exit : t;
    if (k < end) t += walks[k - start];
  }
}

/**
 * Share `free` minutes between pubs: fixed stays first, the rest by weight,
 * rounded down, with any leftover minute going to the last pub (as the web
 * app's server did).
 */
export function sharePubTime(pubs: PlanNode[], free: number): number[] {
  if (pubs.length === 0) return [];
  const fixedTotal = pubs.reduce((s, p) => s + (p.fixedStay ?? 0), 0);
  const flexible = pubs.filter((p) => p.fixedStay == null);
  const remaining = Math.max(0, free - fixedTotal);
  const weightTotal = flexible.reduce((s, p) => s + (p.weight ?? 1), 0);

  const result = pubs.map((p) =>
    p.fixedStay != null
      ? p.fixedStay
      : weightTotal > 0
      ? Math.floor((remaining * (p.weight ?? 1)) / weightTotal)
      : 0
  );

  const given = result.reduce((s, v) => s + v, 0);
  const leftover = Math.max(0, free - given);
  if (leftover > 0) {
    // Give it to the last flexible pub (or the last pub if all are fixed).
    let target = pubs.length - 1;
    for (let k = pubs.length - 1; k >= 0; k--) {
      if (pubs[k].fixedStay == null) {
        target = k;
        break;
      }
    }
    result[target] += leftover;
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Change detection — what's worth a notification                      */
/* ------------------------------------------------------------------ */

export interface ScheduleChange {
  nodeId: string;
  name: string;
  oldLeave: Minutes | null;
  newLeave: Minutes | null;
  shiftMinutes: number;
}

/**
 * Compare two schedules and list the leave-pub times that moved by at least
 * `thresholdMinutes`. The server uses this to decide whether to send a
 * "leave The Old Bell at 15:05" push, and stays quiet for small wobbles.
 */
export function diffSchedules(
  before: Schedule,
  after: Schedule,
  thresholdMinutes = 3
): ScheduleChange[] {
  const old = new Map(before.nodes.map((n) => [n.nodeId, n]));
  const changes: ScheduleChange[] = [];
  for (const n of after.nodes) {
    const o = old.get(n.nodeId);
    if (!o || o.leave == null || n.leave == null) continue;
    const shift = n.leave - o.leave;
    if (Math.abs(shift) >= thresholdMinutes) {
      changes.push({
        nodeId: n.nodeId,
        name: n.name,
        oldLeave: o.leave,
        newLeave: n.leave,
        shiftMinutes: shift,
      });
    }
  }
  return changes;
}

/** New major warnings that weren't in the previous schedule (for big alerts). */
export function newMajorWarnings(before: Schedule, after: Schedule): ScheduleWarning[] {
  const key = (w: ScheduleWarning) => `${w.code}|${w.connectionIndex ?? ""}|${w.nodeId ?? ""}`;
  const seen = new Set(before.warnings.filter((w) => w.severity === "major").map(key));
  return after.warnings.filter((w) => w.severity === "major" && !seen.has(key(w)));
}

/** A copy of the plan with all live data removed — the timetable as planned. */
export function withoutLive(plan: Plan): Plan {
  return {
    ...plan,
    connections: plan.connections.map((c) =>
      c.kind === "train"
        ? { ...c, train: { ...c.train, expectedDep: null, expectedArr: null, cancelled: false } }
        : c
    ),
  };
}

/** "1 min", "5 mins". */
export function mins(n: number): string {
  return `${n} ${Math.abs(n) === 1 ? "min" : "mins"}`;
}

/** "45 mins", "1h 05m". */
export function duration(n: number): string {
  if (n < 60) return mins(n);
  return `${Math.floor(n / 60)}h ${String(n % 60).padStart(2, "0")}m`;
}
