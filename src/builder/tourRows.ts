import type { Draft, DraftStop } from "./builderApi";
import { tourLegs } from "./legs";
import { walkBetween } from "./planner";

/**
 * The rows the tour-day view reads: the stops in order (start, pubs, and
 * "back at the start" if there's a train home), and how you get between
 * each pair. Journeys are only written once every train is chosen; until
 * then the tour shows "not ready yet".
 */
export function tourRows(d: Draft, stops: DraftStop[], startName: string, endName?: string) {
  const finish = d.endCrs ? { crs: d.endCrs, stationName: endName ?? d.endCrs } : null;
  const legs = tourLegs({ crs: d.startCrs!, stationName: startName }, stops, finish);
  const home = legs.find((l) => l.home);
  const nodes: Record<string, unknown>[] = [
    { position: 0, type: "origin", label: startName, station_crs: d.startCrs, available_from: d.startTime },
    ...stops.map((s, i) => ({
      position: i + 1,
      type: "pub",
      label: s.pubName,
      venue_id: s.venueId,
      station_crs: s.crs,
      default_stay_min: s.stay,
      walk_from_min: s.walkFrom,
      walk_to_min: s.walkTo,
    })),
  ];
  if (home) nodes.push({ position: stops.length + 1, type: "end", label: home.toName, station_crs: home.toCrs });

  const trainLegs = legs.filter((l) => l.kind === "train");
  const allChosen = trainLegs.length > 0 && trainLegs.every((l) => d.trains[l.key]);
  if (!allChosen || stops.length === 0) return { nodes, connections: [] as Record<string, unknown>[] };

  const connections: Record<string, unknown>[] = [];
  let li = 0; // next leg
  for (let i = 0; i < nodes.length - 1; i++) {
    const from = i === 0 ? null : stops[i - 1];
    const to = i < stops.length ? stops[i] : null; // null: back at the start
    const fromCrs = from ? from.crs : d.startCrs;
    if (to && fromCrs === to.crs) {
      // Same station: walk (from the start station, or pub to pub).
      const minutes = from ? walkBetween(from, to) : to.walkFrom;
      if (from) li++; // pub-to-pub walks are legs too
      connections.push({ position: i, kind: "walk", walk_minutes: minutes });
      continue;
    }
    const leg = legs[li++];
    const t = d.trains[leg.key];
    connections.push({
      position: i,
      kind: "train",
      from_crs: leg.fromCrs,
      to_crs: leg.toCrs,
      scheduled_dep: t.dep,
      scheduled_arr: t.arr,
      walk_to_station: from ? from.walkTo : 0,
      walk_from_station: to ? to.walkFrom : 0,
      is_last_train_home: leg.home,
    });
  }
  return { nodes, connections };
}
