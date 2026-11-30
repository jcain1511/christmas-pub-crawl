import { describe, expect, it } from "vitest";
import type { Draft, DraftStop } from "./builderApi";
import { reverseDraft } from "./reverse";

const stop = (key: string, crs: string): DraftStop => ({
  key, venueId: key, crs, stationName: crs, pubName: key, street: null, lat: null, lng: null, osmId: null, walkFrom: 3, walkTo: 7, stay: 60,
});
const base: Draft = {
  id: "t", name: "T", date: "2026-12-12", region: "south-east", startCrs: "AFK", endCrs: null, startTime: "08:30", finishBy: "23:00",
  buffer: 5, pickups: [{ crs: "PLC", name: "Pluckley", dep: "08:37" }], stops: [stop("a", "TON"), stop("b", "TBW"), stop("c", "HGS")],
  trains: { "AFK>TON": { dep: "08:30", arr: "09:10" } }, isOwner: true,
};

describe("reverseDraft", () => {
  it("puts the pubs the other way round, keeping their times and walks", () => {
    const r = reverseDraft(base);
    expect(r.stops.map((s) => s.key)).toEqual(["c", "b", "a"]);
    expect(r.stops[0]).toMatchObject({ walkFrom: 3, walkTo: 7, stay: 60 });
  });
  it("keeps the chosen trains for going back, and clears the old pick-ups", () => {
    const r = reverseDraft(base);
    expect(r.trains).toEqual(base.trains);
    expect(r.pickups).toEqual([]);
  });

  it("reversing back gets the original trains", () => {
    const back = reverseDraft(reverseDraft(base));
    expect(back.stops.map((s) => s.key)).toEqual(["a", "b", "c"]);
    expect(back.trains).toEqual(base.trains);
  });
  it("swaps start and finish when they differ, keeps a loop's start", () => {
    expect(reverseDraft(base).startCrs).toBe("AFK");
    const r = reverseDraft({ ...base, endCrs: "HGS" });
    expect([r.startCrs, r.endCrs]).toEqual(["HGS", "AFK"]);
  });
  it("can start an hour later, keeping the finish time", () => {
    const r = reverseDraft(base, 60);
    expect([r.startTime, r.finishBy]).toEqual(["09:30", "23:00"]);
  });
});
