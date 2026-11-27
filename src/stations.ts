import { REGION_STATIONS } from "./builder/regionStations";

/** A point on the map. */
export type Pos = { lat: number; lng: number };

/** Station positions: the hand-checked ones below, plus every station the builder offers. */
const HAND_PLACED: Record<string, Pos> = {
  // Ashford – Tonbridge
  AFK: { lat: 51.1435, lng: 0.876 },
  PLC: { lat: 51.1564, lng: 0.7487 },
  HCN: { lat: 51.1658, lng: 0.6275 },
  SPU: { lat: 51.1714, lng: 0.5503 },
  MRN: { lat: 51.1752, lng: 0.4931 },
  PDW: { lat: 51.1824, lng: 0.3892 },
  TON: { lat: 51.1913, lng: 0.2711 },
  // Hastings line
  HIB: { lat: 51.1494, lng: 0.2774 },
  TBW: { lat: 51.1302, lng: 0.2631 },
  FRT: { lat: 51.1045, lng: 0.2947 },
  WAD: { lat: 51.0734, lng: 0.3133 },
  SOG: { lat: 51.0198, lng: 0.3639 },
  ETC: { lat: 51.0106, lng: 0.4424 },
  RBR: { lat: 50.9849, lng: 0.4688 },
  BAT: { lat: 50.9128, lng: 0.4949 },
  CWU: { lat: 50.8884, lng: 0.5013 },
  WLD: { lat: 50.853, lng: 0.5404 },
  SLQ: { lat: 50.8558, lng: 0.5606 },
  HGS: { lat: 50.8578, lng: 0.5768 },
  // Marshlink
  ORE: { lat: 50.8668, lng: 0.5916 },
  TOK: { lat: 50.901, lng: 0.6139 },
  DLH: { lat: 50.9187, lng: 0.61 },
  WSE: { lat: 50.9338, lng: 0.7022 },
  RYE: { lat: 50.9524, lng: 0.7308 },
  APD: { lat: 51.0326, lng: 0.8159 },
  HMT: { lat: 51.0683, lng: 0.8546 },
  // East Coastway
  BEX: { lat: 50.841, lng: 0.477 },
  CLL: { lat: 50.8394, lng: 0.458 },
  COB: { lat: 50.8333, lng: 0.427 },
  NRB: { lat: 50.8261, lng: 0.389 },
  PEB: { lat: 50.8178, lng: 0.3432 },
  PEV: { lat: 50.8158, lng: 0.3248 },
  HMD: { lat: 50.7964, lng: 0.2793 },
  EBN: { lat: 50.7695, lng: 0.281 },
};

export const STATION_POS: Record<string, Pos> = {
  ...Object.fromEntries(Object.values(REGION_STATIONS).flat().map((s) => [s.crs, { lat: s.lat, lng: s.lng }])),
  ...HAND_PLACED,
};
