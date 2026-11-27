import { describe, expect, it } from "vitest";
import { keepValidTrains, tourLegs } from "./legs";

const AFK = { crs: "AFK", stationName: "Ashford" };
const pub = (crs: string, stationName: string, pubName: string) => ({ crs, stationName, pubName });

describe("tourLegs", () => {
  it("adds the train home to the start", () => {
    const legs = tourLegs(AFK, [pub("TBW", "Tunbridge Wells", "Opera House"), pub("RYE", "Rye", "Waterworks")]);
    expect(legs.map((l) => [l.fromCrs, l.toCrs, l.kind, l.home])).toEqual([
      ["AFK", "TBW", "train", false],
      ["TBW", "RYE", "train", false],
      ["RYE", "AFK", "train", true],
    ]);
  });

  it("no train home when the tour ends where it started", () => {
    const legs = tourLegs(AFK, [pub("RYE", "Rye", "A"), pub("AFK", "Ashford", "County Hotel")]);
    expect(legs.filter((l) => l.home)).toHaveLength(0);
  });

  it("two pubs at one station are a walk", () => {
    const legs = tourLegs(AFK, [pub("RYE", "Rye", "A"), pub("RYE", "Rye", "B")]);
    expect(legs.map((l) => l.kind)).toEqual(["train", "walk", "train"]);
  });

  it("a pub at the start station needs no train first", () => {
    const legs = tourLegs(AFK, [pub("AFK", "Ashford", "County Hotel"), pub("RYE", "Rye", "A")]);
    expect(legs[0]).toMatchObject({ fromCrs: "AFK", toCrs: "RYE", kind: "train" });
  });

  it("the same journey twice keeps separate trains", () => {
    const legs = tourLegs(AFK, [pub("RYE", "Rye", "A"), pub("AFK", "Ashford", "B"), pub("RYE", "Rye", "C")]);
    expect(legs.filter((l) => l.kind === "train").map((l) => l.key)).toEqual(["AFK>RYE", "RYE>AFK", "AFK>RYE#2", "home:RYE>AFK"]);
  });
});

describe("keepValidTrains", () => {
  it("drops trains for journeys that no longer exist after reordering", () => {
    const trains = { "AFK>TBW": { dep: "11:00", arr: "11:40" }, "TBW>RYE": { dep: "13:00", arr: "14:10" } };
    const reordered = tourLegs(AFK, [pub("RYE", "Rye", "W"), pub("TBW", "Tunbridge Wells", "O")]);
    const { kept, dropped } = keepValidTrains(trains, reordered);
    expect(kept).toEqual({});
    expect(dropped).toBe(2);
  });

  it("keeps trains for journeys that are unchanged", () => {
    const trains = { "AFK>TBW": { dep: "11:00", arr: "11:40" } };
    const legs = tourLegs(AFK, [pub("TBW", "Tunbridge Wells", "O"), pub("EBN", "Eastbourne", "E")]);
    expect(keepValidTrains(trains, legs).kept).toEqual(trains);
  });
});

describe("finishing somewhere else", () => {
  it("the last train goes to the finish station", () => {
    const legs = tourLegs(AFK, [pub("RYE", "Rye", "W")], { crs: "HGS", stationName: "Hastings" });
    expect(legs.at(-1)).toMatchObject({ fromCrs: "RYE", toCrs: "HGS", home: true, key: "home:RYE>HGS" });
  });
  it("no last train if the last pub is at the finish station", () => {
    const legs = tourLegs(AFK, [pub("HGS", "Hastings", "W")], { crs: "HGS", stationName: "Hastings" });
    expect(legs.filter((l) => l.home)).toHaveLength(0);
  });
});
