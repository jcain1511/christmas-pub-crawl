import type { Draft, DraftStop } from "./builderApi";
import { tourLegs, type ChosenTrain } from "./legs";
import { walkBetween } from "./planner";
import type { ConnectionRow, NodeRow, TourData } from "../planFromDb";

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
    {
      position: 0,
      type: "origin",
      label: d.startAtPub && stops[0] ? `Meet at ${stops[0].pubName}` : startName,
      station_crs: d.startCrs,
      available_from: d.startTime,
    },
    ...stops.map((s, i) => ({
      position: i + 1,
      type: "pub",
      label: s.pubName,
      venue_id: s.venueId,
      station_crs: s.crs,
      default_stay_min: s.stay,
      walk_from_min: s.walkFrom,
      walk_to_min: s.walkTo,
      completed_at: s.doneAt ?? null,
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
      // Every row needs the same fields: in a batch, a missing one is saved as empty.
      connections.push({ position: i, kind: "walk", walk_minutes: minutes, is_last_train_home: false, also_board_at: [] });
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
      // People joining the first train along the way.
      also_board_at: from ? [] : (d.pickups ?? []),
    });
  }
  return { nodes, connections };
}

/**
 * The tour as the tour-day screen would load it, straight from the builder
 * (unsaved changes included), for the Preview page. Null until every train
 * is chosen.
 */
export function previewTourData(d: Draft, stationName: (crs: string) => string): TourData | null {
  if (!d.startCrs || d.stops.length === 0) return null;
  const { nodes, connections } = tourRows(d, d.stops, stationName(d.startCrs), d.endCrs ? stationName(d.endCrs) : undefined);
  if (connections.length === 0) return null;
  const byPub = new Map(d.stops.map((s) => [s.pubName, s]));
  const crs = new Set<string>([d.startCrs, ...(d.endCrs ? [d.endCrs] : []), ...d.stops.map((s) => s.crs)]);
  return {
    crawl: {
      id: d.id ?? "preview",
      name: d.name || "Your tour",
      crawl_date: d.date,
      share_code: d.shareCode ?? "",
      station_buffer_min: d.buffer,
      tight_stay_min: 15,
      status: "planning",
      is_test: false,
    },
    nodes: nodes.map((n) => {
      const pub = n.type === "pub" ? byPub.get(n.label as string) : undefined;
      return {
        id: `preview-${n.position}`,
        position: n.position as number,
        type: n.type as NodeRow["type"],
        label: n.label as string,
        station_crs: (n.station_crs as string) ?? null,
        available_from: (n.available_from as string) ?? null,
        weight: null,
        fixed_stay_min: null,
        min_stay_min: null,
        default_stay_min: (n.default_stay_min as number) ?? null,
        completed_at: (n.completed_at as string) ?? null,
        venue: pub ? { name: pub.pubName, address: pub.street } : null,
      };
    }),
    connections: connections.map((c) => ({
      id: `preview-c${c.position}`,
      position: c.position as number,
      kind: c.kind as ConnectionRow["kind"],
      walk_minutes: (c.walk_minutes as number) ?? null,
      walk_to_station: (c.walk_to_station as number) ?? null,
      walk_from_station: (c.walk_from_station as number) ?? null,
      from_crs: (c.from_crs as string) ?? null,
      to_crs: (c.to_crs as string) ?? null,
      scheduled_dep: (c.scheduled_dep as string) ?? null,
      scheduled_arr: (c.scheduled_arr as string) ?? null,
      service_id: null,
      is_last_train_home: !!c.is_last_train_home,
      also_board_at: (c.also_board_at as ConnectionRow["also_board_at"]) ?? [],
    })),
    stations: [...crs].map((x) => ({ crs: x, name: stationName(x) })),
    live: [],
  } as TourData;
}

export type ConnRow = { position: number; kind: string; scheduled_dep: string | null; scheduled_arr: string | null };

/**
 * The trains the tour is really using. A train changed on the tour-day view (e.g. after a delay)
 * is saved on the tour itself, so the editor takes the times from there, matched leg by leg in
 * the order they were saved, over the editor's own record.
 */
export function trainsInUse(d: Draft, conns: ConnRow[], stationName: (crs: string | null) => string): Record<string, ChosenTrain> {
  if (!d.startCrs) return d.trains;
  const finish = d.endCrs ? { crs: d.endCrs, stationName: stationName(d.endCrs) } : null;
  const trainLegs = tourLegs({ crs: d.startCrs, stationName: stationName(d.startCrs) }, d.stops, finish).filter((l) => l.kind === "train");
  const trainConns = conns.filter((x) => x.kind === "train" && x.scheduled_dep && x.scheduled_arr);
  if (!trainConns.length || trainConns.length !== trainLegs.length) return d.trains;
  const out = { ...d.trains };
  trainLegs.forEach((l, i) => {
    out[l.key] = { dep: trainConns[i].scheduled_dep!.slice(0, 5), arr: trainConns[i].scheduled_arr!.slice(0, 5) };
  });
  return out;
}
