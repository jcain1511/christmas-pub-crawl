import type { Plan } from "../engine/schedule";

const hm = (h: number, m: number) => h * 60 + m;

/**
 * Christmas Spoons tour — Saturday 12 December 2026.
 *
 * Train times: Realtime Trains timetable for 12/12/2026, checked 13 Nov 2026.
 * 12 Dec is the day before the December timetable change, and engineering
 * works can still be added, so re-check the week before (the app's
 * day-before check will flag anything that moves).
 *
 * Walking times are ESTIMATES — check them on a map and adjust.
 */
export const DECEMBER_TOUR_DATE = "2026-12-12";

/** Station names for display and Google Maps links. */
export const STATIONS: Record<string, string> = {
  AFK: "Ashford International",
  TON: "Tonbridge",
  TBW: "Tunbridge Wells",
  SLQ: "St Leonards Warrior Square",
  EBN: "Eastbourne",
  BEX: "Bexhill",
  HGS: "Hastings",
  RYE: "Rye",
  PLC: "Pluckley",
  HCN: "Headcorn",
  SPU: "Staplehurst",
  MRN: "Marden",
  PDW: "Paddock Wood",
};

export function decemberTour(stationBuffer = 5): Plan {
  return {
    stationBuffer,
    nodes: [
      { id: "ashford-start", type: "origin", name: "Ashford International" },
      {
        id: "tonbridge",
        type: "pub",
        name: "The Humphrey Bean",
        town: "Tonbridge",
        mapQuery: "The Humphrey Bean, Tonbridge",
      },
      {
        id: "tunbridge-wells",
        type: "pub",
        name: "The Opera House",
        town: "Tunbridge Wells",
        mapQuery: "Opera House Wetherspoon, Royal Tunbridge Wells",
      },
      { id: "st-leonards", type: "pub", name: "Pub to choose", town: "St Leonards" },
      {
        id: "eastbourne",
        type: "pub",
        name: "The London & County",
        town: "Eastbourne",
        mapQuery: "The London & County, Eastbourne",
      },
      {
        id: "bexhill",
        type: "pub",
        name: "The Picture Playhouse",
        town: "Bexhill",
        mapQuery: "The Picture Playhouse, Bexhill",
      },
      {
        id: "hastings",
        type: "pub",
        name: "The John Logie Baird",
        town: "Hastings",
        mapQuery: "The John Logie Baird, Hastings",
      },
      { id: "rye", type: "pub", name: "Pub to choose", town: "Rye" },
      {
        id: "ashford-end",
        type: "pub",
        name: "The County Hotel",
        town: "Ashford",
        mapQuery: "The County Hotel Wetherspoon, Ashford, Kent",
        defaultStay: 60,
      },
    ],
    connections: [
      {
        kind: "train",
        walkToStation: 0,
        walkFromStation: 7,
        train: { fromCrs: "AFK", toCrs: "TON", scheduledDep: hm(8, 30), scheduledArr: hm(9, 6) },
        alsoBoardAt: [
          { crs: "PLC", name: "Pluckley", dep: hm(8, 37) },
          { crs: "HCN", name: "Headcorn", dep: hm(8, 43) },
          { crs: "SPU", name: "Staplehurst", dep: hm(8, 48) },
          { crs: "MRN", name: "Marden", dep: hm(8, 53) },
          { crs: "PDW", name: "Paddock Wood", dep: hm(8, 59) },
        ],
      },
      {
        // Also 09:31, 09:59, 10:59 (all 9–10 min).
        kind: "train",
        walkToStation: 7,
        walkFromStation: 6,
        train: { fromCrs: "TON", toCrs: "TBW", scheduledDep: hm(10, 31), scheduledArr: hm(10, 40) },
      },
      {
        // Stopping train. The 12:10 is faster but would cut St Leonards short.
        kind: "train",
        walkToStation: 6,
        walkFromStation: 5,
        train: { fromCrs: "TBW", toCrs: "SLQ", scheduledDep: hm(11, 41), scheduledArr: hm(12, 26) },
      },
      {
        kind: "train",
        walkToStation: 5,
        walkFromStation: 3,
        train: { fromCrs: "SLQ", toCrs: "EBN", scheduledDep: hm(13, 29), scheduledArr: hm(13, 59) },
      },
      {
        kind: "train",
        walkToStation: 3,
        walkFromStation: 3,
        train: { fromCrs: "EBN", toCrs: "BEX", scheduledDep: hm(15, 50), scheduledArr: hm(16, 13) },
      },
      {
        // The Eastbourne → Ashford train; the same one you could stay on to Rye.
        kind: "train",
        walkToStation: 3,
        walkFromStation: 4,
        train: { fromCrs: "BEX", toCrs: "HGS", scheduledDep: hm(17, 13), scheduledArr: hm(17, 24) },
      },
      {
        kind: "train",
        walkToStation: 4,
        walkFromStation: 5,
        train: { fromCrs: "HGS", toCrs: "RYE", scheduledDep: hm(18, 25), scheduledArr: hm(18, 47) },
      },
      {
        // Hourly. Later options: 20:48, 21:48, 22:48 (last).
        kind: "train",
        walkToStation: 5,
        walkFromStation: 12,
        isLastTrainHome: false,
        train: { fromCrs: "RYE", toCrs: "AFK", scheduledDep: hm(19, 48), scheduledArr: hm(20, 10) },
      },
    ],
  };
}
