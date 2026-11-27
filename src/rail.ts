import { STATION_POS, type Pos } from "./stations";

/**
 * Enough of the Kent & East Sussex railway to draw a route along the real
 * lines instead of straight across the countryside. Each line is its stations
 * in order; the map joins them up, so a train from Tunbridge Wells to
 * St Leonards is drawn down the Hastings line through Wadhurst, Battle etc.
 *
 * To add a new area: add its stations to STATION_POS / RAIL_NAMES and a line here.
 */

/** Junctions that aren't stations (ids start with "#"). */
const JUNCTIONS: Record<string, Pos> = {
  // Where the Bexhill line meets the Hastings line, between West St Leonards and Warrior Square.
  "#BOPEEP": { lat: 50.8547, lng: 0.5465 },
};

export const LINES: string[][] = [
  // Ashford – Tonbridge (South Eastern main line)
  ["AFK", "PLC", "HCN", "SPU", "MRN", "PDW", "TON"],
  // Tonbridge – Hastings (Hastings line)
  ["TON", "HIB", "TBW", "FRT", "WAD", "SOG", "ETC", "RBR", "BAT", "CWU", "WLD", "#BOPEEP", "SLQ", "HGS"],
  // Hastings – Ashford (Marshlink)
  ["HGS", "ORE", "TOK", "DLH", "WSE", "RYE", "APD", "HMT", "AFK"],
  // Eastbourne – Bexhill – Bo Peep junction (East Coastway)
  ["EBN", "HMD", "PEV", "PEB", "NRB", "COB", "CLL", "BEX", "#BOPEEP"],
];

export const RAIL_NAMES: Record<string, string> = {
  AFK: "Ashford International",
  PLC: "Pluckley",
  HCN: "Headcorn",
  SPU: "Staplehurst",
  MRN: "Marden",
  PDW: "Paddock Wood",
  TON: "Tonbridge",
  HIB: "High Brooms",
  TBW: "Tunbridge Wells",
  FRT: "Frant",
  WAD: "Wadhurst",
  SOG: "Stonegate",
  ETC: "Etchingham",
  RBR: "Robertsbridge",
  BAT: "Battle",
  CWU: "Crowhurst",
  WLD: "West St Leonards",
  SLQ: "St Leonards Warrior Square",
  HGS: "Hastings",
  ORE: "Ore",
  TOK: "Three Oaks",
  DLH: "Doleham",
  WSE: "Winchelsea",
  RYE: "Rye",
  APD: "Appledore",
  HMT: "Ham Street",
  EBN: "Eastbourne",
  HMD: "Hampden Park",
  PEV: "Pevensey & Westham",
  PEB: "Pevensey Bay",
  NRB: "Normans Bay",
  COB: "Cooden Beach",
  CLL: "Collington",
  BEX: "Bexhill",
};

export function railPos(id: string): Pos | undefined {
  return JUNCTIONS[id] ?? STATION_POS[id];
}

const dist = (a: Pos, b: Pos) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180));

const GRAPH: Record<string, { to: string; d: number }[]> = (() => {
  const g: Record<string, { to: string; d: number }[]> = {};
  for (const line of LINES) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const pa = railPos(a);
      const pb = railPos(b);
      if (!pa || !pb) continue;
      const d = dist(pa, pb);
      (g[a] ??= []).push({ to: b, d });
      (g[b] ??= []).push({ to: a, d });
    }
  }
  return g;
})();

/**
 * The stations (and junctions) a train passes between two stations, both ends
 * included, along the shortest way round the lines above. Null if either end
 * isn't on the map yet (the caller then draws a straight line).
 */
export function railPath(from: string, to: string): string[] | null {
  if (!GRAPH[from] || !GRAPH[to]) return null;
  if (from === to) return [from];
  const best: Record<string, number> = { [from]: 0 };
  const prev: Record<string, string> = {};
  const open = new Set([from]);
  while (open.size) {
    let cur = "";
    for (const id of open) if (!cur || best[id] < best[cur]) cur = id;
    open.delete(cur);
    if (cur === to) break;
    for (const { to: nb, d } of GRAPH[cur]) {
      const nd = best[cur] + d;
      if (best[nb] == null || nd < best[nb]) {
        best[nb] = nd;
        prev[nb] = cur;
        open.add(nb);
      }
    }
  }
  if (best[to] == null) return null;
  const path = [to];
  while (path[0] !== from) path.unshift(prev[path[0]]);
  return path;
}

/* ------------------------------------------------------------------ */
/* The rest of the network, from the timetable                         */
/* ------------------------------------------------------------------ */

/**
 * Station-to-station links worked out from the timetable include express
 * jumps (a fast train from Ashford straight to Tonbridge). Drawing those would
 * cut across the countryside, so a link is dropped when there's another way
 * between its ends, through stations, that's barely longer (i.e. the same line).
 */
export function keepLocalLinks(links: { a: string; b: string }[]): { a: string; b: string }[] {
  const pos = (id: string) => railPos(id);
  const usable = links.filter((l) => pos(l.a) && pos(l.b) && l.a !== l.b);
  const g: Record<string, { to: string; d: number }[]> = {};
  for (const l of usable) {
    const d = dist(pos(l.a)!, pos(l.b)!);
    (g[l.a] ??= []).push({ to: l.b, d });
    (g[l.b] ??= []).push({ to: l.a, d });
  }
  const shortestWithout = (from: string, to: string): number | null => {
    const best: Record<string, number> = { [from]: 0 };
    const open = new Set([from]);
    while (open.size) {
      let cur = "";
      for (const id of open) if (!cur || best[id] < best[cur]) cur = id;
      open.delete(cur);
      if (cur === to) return best[cur];
      for (const { to: nb, d } of g[cur] ?? []) {
        if ((cur === from && nb === to) || (cur === to && nb === from)) continue; // not the link itself
        const nd = best[cur] + d;
        if (best[nb] == null || nd < best[nb]) {
          best[nb] = nd;
          open.add(nb);
        }
      }
    }
    return null;
  };
  return usable.filter((l) => {
    const direct = dist(pos(l.a)!, pos(l.b)!);
    const other = shortestWithout(l.a, l.b);
    return other == null || other > direct * 1.3;
  });
}

/** Add links (from the timetable) so routes anywhere in the region follow the lines. */
export function addRailLinks(links: { a: string; b: string }[]) {
  for (const l of keepLocalLinks(links)) {
    const pa = railPos(l.a);
    const pb = railPos(l.b);
    if (!pa || !pb) continue;
    const d = dist(pa, pb);
    if (!(GRAPH[l.a] ?? []).some((x) => x.to === l.b)) (GRAPH[l.a] ??= []).push({ to: l.b, d });
    if (!(GRAPH[l.b] ?? []).some((x) => x.to === l.a)) (GRAPH[l.b] ??= []).push({ to: l.a, d });
  }
}
