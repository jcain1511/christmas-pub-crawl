/** A point on the map. */
export type Pos = { lat: number; lng: number };

/** Station positions for the tour's stations (more can go in the database later). */
export const STATION_POS: Record<string, Pos> = {
  AFK: { lat: 51.1435, lng: 0.876 },
  PLC: { lat: 51.1564, lng: 0.7487 },
  MRN: { lat: 51.1752, lng: 0.4931 },
  TON: { lat: 51.1913, lng: 0.2711 },
  TBW: { lat: 51.1302, lng: 0.2631 },
  SLQ: { lat: 50.8558, lng: 0.5606 },
  HGS: { lat: 50.8578, lng: 0.5768 },
  BEX: { lat: 50.841, lng: 0.477 },
  EBN: { lat: 50.7695, lng: 0.281 },
  RYE: { lat: 50.9524, lng: 0.7308 },
};
