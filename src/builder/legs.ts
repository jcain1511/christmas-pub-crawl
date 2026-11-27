/**
 * The journeys between a tour's stops, worked out from the stops' order.
 * Pure functions (no network) so they can be tested.
 *
 * - Start station → first pub's station → … → last pub's station.
 * - Two pubs at the same station: a walk, no train.
 * - Always a last train from the last station to the finish station (the
 *   start, unless the organiser picked somewhere else), around the finish
 *   time, unless the tour already ends there.
 */

export interface LegStop {
  crs: string;
  stationName: string;
  pubName?: string;
}

export interface Leg {
  key: string; // "FROM>TO" for trains, so a chosen train stays with its journey
  kind: "train" | "walk";
  home: boolean; // the trip back to the start
  fromCrs: string;
  fromName: string;
  toCrs: string;
  toName: string;
  fromPub?: string;
  toPub?: string;
}

export interface ChosenTrain {
  dep: string; // HH:MM
  arr: string; // HH:MM
}

export const legKey = (from: string, to: string) => `${from}>${to}`;

export function tourLegs(start: LegStop | null, stops: LegStop[], finish?: LegStop | null): Leg[] {
  if (!start) return [];
  const end = finish ?? start;
  const legs: Leg[] = [];
  // The same journey twice in one tour gets "#2" so each keeps its own train.
  const seen: Record<string, number> = {};
  const once = (k: string) => {
    seen[k] = (seen[k] ?? 0) + 1;
    return seen[k] > 1 ? `${k}#${seen[k]}` : k;
  };
  let here: LegStop = start;
  let herePub: string | undefined;
  for (const s of stops) {
    if (s.crs === here.crs) {
      // Same station: walk (pub to pub), or straight from the station if it's the start.
      if (herePub) {
        legs.push({
          key: `walk:${herePub}>${s.pubName}`,
          kind: "walk",
          home: false,
          fromCrs: here.crs,
          fromName: here.stationName,
          toCrs: s.crs,
          toName: s.stationName,
          fromPub: herePub,
          toPub: s.pubName,
        });
      }
    } else {
      legs.push({
        key: once(legKey(here.crs, s.crs)),
        kind: "train",
        home: false,
        fromCrs: here.crs,
        fromName: here.stationName,
        toCrs: s.crs,
        toName: s.stationName,
        fromPub: herePub,
        toPub: s.pubName,
      });
    }
    here = s;
    herePub = s.pubName;
  }
  if (here.crs !== end.crs) {
    legs.push({
      key: `home:${legKey(here.crs, end.crs)}`,
      kind: "train",
      home: true,
      fromCrs: here.crs,
      fromName: here.stationName,
      toCrs: end.crs,
      toName: end.stationName,
      fromPub: herePub,
    });
  }
  return legs;
}

/**
 * After the stops change, keep only the trains whose journey still exists.
 * Returns the kept trains and how many were dropped (to warn the organiser).
 */
export function keepValidTrains(
  trains: Record<string, ChosenTrain>,
  legs: Leg[]
): { kept: Record<string, ChosenTrain>; dropped: number } {
  const valid = new Set(legs.filter((l) => l.kind === "train").map((l) => l.key));
  const kept: Record<string, ChosenTrain> = {};
  let dropped = 0;
  for (const [k, t] of Object.entries(trains)) {
    if (valid.has(k)) kept[k] = t;
    else dropped++;
  }
  return { kept, dropped };
}
