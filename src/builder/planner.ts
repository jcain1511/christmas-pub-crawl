import type { ChosenTrain, Leg } from "./legs";

/**
 * Picks trains for a tour from the planned timetable, and works out the
 * time in each pub. Pure (no network) so it can be tested.
 *
 * Going forward from the start time: for each train journey, be at the
 * station a few minutes early (the buffer), take the first train after
 * that, unless the organiser chose a train themselves. The train home is
 * the last one leaving by the finish time (or the first one after, if
 * there's none). Time waiting for a train is spent in the pub.
 */

export interface TrainOption {
  uid: string;
  dep: number; // minutes from midnight
  arr: number;
  minutes: number;
  dest: string | null;
  isBus: boolean;
}

export interface PlanStop {
  key: string;
  pubName: string;
  lat?: number | null;
  lng?: number | null;
  walkFrom: number; // station → pub
  walkTo: number; // pub → station
  stay: number; // how long they'd like
}

export interface PlannedLeg {
  leg: Leg;
  train: TrainOption | null; // null: no train found
  chosen: boolean; // organiser picked it (rather than suggested)
  readyAt: number; // earliest you could be on the platform
  tooEarly: boolean; // chosen train leaves before you could possibly get there
  /** A chosen train that means leaving the pub earlier than planned: the stay you'd planned. */
  cutShort?: number | null;
  late: boolean; // train home leaves after the finish time
  walkMinutes?: number; // walks between two pubs (no train)
}

/**
 * Walking minutes between two pubs from their map positions (streets aren't
 * straight: ~30% extra, at ~80 m a minute). Falls back to the average of
 * their station walks when a pub was typed in without a position.
 */
export function walkBetween(a: PlanStop, b: PlanStop): number {
  if (a.lat != null && a.lng != null && b.lat != null && b.lng != null) {
    const rad = (d: number) => (d * Math.PI) / 180;
    const h =
      Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    const metres = 2 * 6371000 * Math.asin(Math.sqrt(h));
    return Math.max(2, Math.round((metres * 1.3) / 80));
  }
  return Math.max(2, Math.round((a.walkTo + b.walkFrom) / 2));
}

export interface PlannedStop {
  key: string;
  arrive: number | null; // at the pub
  leave: number | null; // from the pub (null: last stop, till you head home)
  pubTime: number | null;
}

export interface TourPlan {
  legs: PlannedLeg[];
  stops: PlannedStop[];
  homeBy: number | null; // back at the start station
}

/** Never plan less than this in a pub, whatever's set. */
export const MIN_PUB_MINUTES = 10;
/** Suggested trains never leave you more than this under the time you set in a pub. */
export const UNDER_PLAN_LIMIT = 10;

/** Trains can be chosen from this many days before the tour (the timetable we keep). */
export const TRAIN_WINDOW_DAYS = 28;

/** The first day trains can be chosen for a tour on `date` (YYYY-MM-DD). */
export function trainsOpenOn(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - TRAIN_WINDOW_DAYS);
  return d.toISOString().slice(0, 10);
}

export const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(((m % 60) + 60) % 60).padStart(2, "0")}`;

export function planTour(args: {
  legs: Leg[];
  stops: PlanStop[];
  startTime: string;
  finishBy: string;
  buffer: number;
  chosen: Record<string, ChosenTrain>;
  options: Record<string, TrainOption[] | undefined>; // by "FROM>TO"
}): TourPlan {
  const { legs, stops, buffer, chosen, options } = args;
  const start = toMin(args.startTime);
  let finish = toMin(args.finishBy);
  if (finish <= start) finish += 1440; // finishing after midnight

  const byPub = new Map(stops.map((s) => [s.pubName, s]));
  const stopTimes = new Map<string, PlannedStop>(stops.map((s) => [s.key, { key: s.key, arrive: null, leave: null, pubTime: null }]));
  const stopKeyFor = (pubName?: string) => (pubName ? stops.find((s) => s.pubName === pubName)?.key : undefined);

  const planned: PlannedLeg[] = [];
  let at = start; // where we are in time
  let arriveAtPub: number | null = null; // when we got to the current pub
  let currentPub: string | undefined; // name of the pub we're in

  // The first pub can be at the start station (no train first).
  const firstStop = stops[0];
  if (firstStop && (legs[0]?.fromPub === firstStop.pubName || (legs.length === 0 && firstStop))) {
    arriveAtPub = start + firstStop.walkFrom;
    currentPub = firstStop.pubName;
    at = arriveAtPub + firstStop.stay;
  }

  for (const leg of legs) {
    const fromStop = leg.fromPub ? byPub.get(leg.fromPub) : undefined;
    const toStop = leg.toPub ? byPub.get(leg.toPub) : undefined;

    if (leg.kind === "walk") {
      const walk = fromStop && toStop ? walkBetween(fromStop, toStop) : 5;
      const leave = at;
      closeStop(stopKeyFor(currentPub), arriveAtPub, leave);
      arriveAtPub = leave + walk;
      currentPub = toStop?.pubName;
      at = arriveAtPub + (toStop?.stay ?? 60);
      planned.push({ leg, train: null, chosen: false, readyAt: leave, tooEarly: false, late: false, walkMinutes: walk });
      continue;
    }

    const readyAt = at + (fromStop ? fromStop.walkTo : 0) + buffer;
    const list = (options[leg.key.replace(/^home:/, "").replace(/#\d+$/, "")] ?? []).filter((t) => !Number.isNaN(t.dep));
    const pick = chosen[leg.key];
    let train: TrainOption | null = null;
    let isChosen = false;
    if (pick) {
      train = list.find((t) => hhmm(t.dep) === pick.dep) ?? { uid: "", dep: toMin(pick.dep), arr: toMin(pick.arr), minutes: 0, dest: null, isBus: false };
      if (train.dep < readyAt - 600) train = { ...train, dep: train.dep + 1440, arr: train.arr + 1440 }; // after midnight
      isChosen = true;
    } else if (leg.home) {
      const byFinish = list.filter((t) => t.dep >= readyAt && t.dep <= finish);
      train = byFinish[byFinish.length - 1] ?? list.find((t) => t.dep >= readyAt) ?? null;
    } else if (fromStop && arriveAtPub != null) {
      // From a pub: the train that makes the time there closest to the plan,
      // never more than 10 minutes under it (and never under 10 minutes at all).
      const pubTimeFor = (t: TrainOption) => t.dep - buffer - fromStop.walkTo - arriveAtPub!;
      const floor = Math.max(MIN_PUB_MINUTES, fromStop.stay - UNDER_PLAN_LIMIT);
      const ok = list.filter((t) => pubTimeFor(t) >= floor);
      train = ok.reduce<TrainOption | null>(
        (best, t) => (!best || Math.abs(pubTimeFor(t) - fromStop.stay) < Math.abs(pubTimeFor(best) - fromStop.stay) ? t : best),
        null
      );
    } else {
      train = list.find((t) => t.dep >= readyAt) ?? null;
    }

    const leaveStation = train ? train.dep : readyAt;
    const leavePub = leaveStation - buffer - (fromStop ? fromStop.walkTo : 0);
    if (fromStop) closeStop(fromStop.key, arriveAtPub, leavePub);
    // The earliest you could possibly catch a train: straight out of the pub
    // (or, from the start, just after the start time with the buffer earlier).
    const earliest = fromStop ? (arriveAtPub ?? at) + MIN_PUB_MINUTES + fromStop.walkTo + buffer : start;
    planned.push({
      leg,
      train,
      chosen: isChosen,
      readyAt,
      tooEarly: !!train && train.dep < earliest,
      // Makeable, but well under the time planned in the pub (the plan is a
      // guide: within 10 minutes either way is fine).
      cutShort:
        !!train && fromStop && arriveAtPub != null && train.dep >= earliest &&
        train.dep - buffer - fromStop.walkTo - arriveAtPub < fromStop.stay - 10
          ? fromStop.stay
          : null,
      late: leg.home && !!train && train.dep > finish,
    });

    if (!train) {
      // Can't go on without a train: leave the rest unplanned.
      return { legs: [...planned, ...legs.slice(planned.length).map((l) => blankLeg(l))], stops: [...stopTimes.values()], homeBy: null };
    }
    if (leg.home) {
      return { legs: planned, stops: [...stopTimes.values()], homeBy: train.arr };
    }
    arriveAtPub = train.arr + (toStop?.walkFrom ?? 0);
    currentPub = toStop?.pubName;
    at = arriveAtPub + (toStop?.stay ?? 60);
  }

  // No train home (the tour ends where it started): the last pub runs to the finish.
  const last = stopKeyFor(currentPub);
  if (last) {
    const s = stopTimes.get(last)!;
    s.arrive = arriveAtPub;
    s.leave = null;
    s.pubTime = arriveAtPub != null ? Math.max(0, finish - arriveAtPub) : null;
  }
  return { legs: planned, stops: [...stopTimes.values()], homeBy: null };

  function closeStop(key: string | undefined, arrive: number | null, leave: number) {
    if (!key) return;
    const s = stopTimes.get(key)!;
    s.arrive = arrive;
    s.leave = leave;
    s.pubTime = arrive != null ? leave - arrive : null;
  }
}

function blankLeg(leg: Leg): PlannedLeg {
  return { leg, train: null, chosen: false, readyAt: 0, tooEarly: false, late: false };
}
