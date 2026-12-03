import type { Plan } from "../engine/schedule";

/**
 * The "Calling at" list: the tour's pubs in order, grouped by station, so two
 * pubs in the same town show once ("CANTERBURY ×2"). Pure, so it can be tested.
 */

export type StopState = "done" | "next" | "todo";

export interface RouteStop {
  key: string;
  /** The station's name (or the town, if the station isn't known). */
  label: string;
  /** The station this stop is at, if known. */
  crs: string | null;
  /** Indexes into plan.nodes, in order. */
  nodeIndexes: number[];
  pubNames: string[];
  state: StopState;
}

export function buildRoute(plan: Plan, names: Record<string, string>, done: Record<string, boolean>): RouteStop[] {
  const nextId = plan.nodes.find((n) => n.type === "pub" && !done[n.id])?.id;
  const stops: RouteStop[] = [];
  let lastCrs: string | null = null;

  plan.nodes.forEach((node, i) => {
    const inbound = i > 0 ? plan.connections[i - 1] : undefined;
    const outbound = plan.connections[i];
    // A pub's station: where its train arrives, else where the next one leaves.
    // Pubs joined by a walk share the station of the pub before.
    const crs =
      inbound?.kind === "train" ? inbound.train.toCrs : outbound?.kind === "train" ? outbound.train.fromCrs : lastCrs;
    lastCrs = crs;
    if (node.type !== "pub") return;

    const prev = stops[stops.length - 1];
    if (prev && crs && prev.crs === crs) {
      prev.nodeIndexes.push(i);
      prev.pubNames.push(node.name);
      return;
    }
    stops.push({
      key: node.id,
      // Station names on the board and map (a pub's "town" can be its street).
      label: crs ? names[crs] ?? node.town ?? crs : node.town || node.name,
      crs,
      nodeIndexes: [i],
      pubNames: [node.name],
      state: "todo",
    });
  });

  for (const s of stops) {
    const ids = s.nodeIndexes.map((i) => plan.nodes[i].id);
    s.state = ids.every((id) => done[id]) ? "done" : nextId && ids.includes(nextId) ? "next" : "todo";
  }
  return stops;
}

/** "CANTERBURY ×2" for a stop with two pubs. */
/** Station names that are too long for the board, shortened to the town. */
const SHORT_NAMES: Record<string, string> = {
  "St Leonards Warrior Square": "St Leonards",
};

/** The town a station serves, for headings: "Ashford International" → "Ashford", "Canterbury West" → "Canterbury". */
export function placeName(stationName: string): string {
  if (SHORT_NAMES[stationName]) return SHORT_NAMES[stationName];
  const cut = stationName
    .replace(/\s*\(Kent\)$/i, "")
    .replace(/\s+(International|Central|East|West|Priory|Warrior Square|Barracks|Junction)$/i, "")
    .trim();
  return cut.length > 2 ? cut : stationName;
}

export function stopLabel(s: RouteStop): string {
  const label = SHORT_NAMES[s.label] ?? s.label;
  return s.nodeIndexes.length > 1 ? `${label} ×${s.nodeIndexes.length}` : label;
}

/** The station the tour sets off from: where the first train leaves. */
export function routeOrigin(plan: Plan): string | null {
  const first = plan.connections.find((c) => c.kind === "train");
  return first?.kind === "train" ? first.train.fromCrs : null;
}
