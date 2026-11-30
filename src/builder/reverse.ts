import type { Draft } from "./builderApi";

/**
 * The tour the other way round: pubs in reverse order, and if it finishes
 * somewhere other than the start, the start and finish swap too. Each pub
 * keeps its planned time and walks, so the day keeps its rhythm. Trains are
 * suggested afresh for the new direction, but the chosen ones are KEPT
 * (they're stored by direction, e.g. "AFK>TON"), so reversing back brings
 * them straight back. Pick-ups belonged to the old first train, so they're cleared.
 *
 * `laterBy` moves the start later (e.g. 60 for an hour) but keeps the
 * finish time, so getting home stays the priority.
 */
export function reverseDraft(d: Draft, laterBy = 0): Draft {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const toHHMM = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const swapEnds = !!d.endCrs && d.endCrs !== d.startCrs;
  return {
    ...d,
    stops: [...d.stops].reverse(),
    startCrs: swapEnds ? d.endCrs : d.startCrs,
    endCrs: swapEnds ? d.startCrs : d.endCrs,
    startTime: laterBy ? toHHMM((toMin(d.startTime) + laterBy) % 1440) : d.startTime,
    pickups: [],
  };
}
