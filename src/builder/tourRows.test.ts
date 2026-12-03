import { describe, expect, it } from "vitest";
import type { Draft, DraftStop } from "./builderApi";
import { tourRows, trainsInUse } from "./tourRows";

const stop = (key: string, crs: string, pubName: string, extra: Partial<DraftStop> = {}): DraftStop => ({
  key, venueId: `v-${key}`, crs, stationName: crs, pubName, street: null, lat: null, lng: null, osmId: null,
  walkFrom: 5, walkTo: 6, stay: 60, ...extra,
});
const draft = (stops: DraftStop[], trains: Draft["trains"]): Draft => ({
  id: "x", name: "T", date: "2026-12-20", region: "south-east", startCrs: "AFK", endCrs: null, startTime: "11:00", finishBy: "23:00", buffer: 5, pickups: [],
  stops, trains, isOwner: true,
});

describe("tourRows", () => {
  const stops = [stop("a", "TBW", "Opera House"), stop("b", "RYE", "Waterworks"), stop("c", "RYE", "Ship Inn")];
  const trains = {
    "AFK>TBW": { dep: "11:10", arr: "12:00" },
    "TBW>RYE": { dep: "13:40", arr: "14:40" },
    "home:RYE>AFK": { dep: "22:30", arr: "22:52" },
  };

  it("writes start, pubs and back-at-the-start, with trains and a walk", () => {
    const { nodes, connections } = tourRows(draft(stops, trains), stops, "Ashford International");
    expect(nodes.map((n) => n.type)).toEqual(["origin", "pub", "pub", "pub", "end"]);
    expect(connections.map((c) => c.kind)).toEqual(["train", "train", "walk", "train"]);
    expect(connections[0]).toMatchObject({ from_crs: "AFK", to_crs: "TBW", walk_to_station: 0, walk_from_station: 5 });
    expect(connections[1]).toMatchObject({ walk_to_station: 6, walk_from_station: 5, scheduled_dep: "13:40" });
    expect(connections[3]).toMatchObject({ from_crs: "RYE", to_crs: "AFK", walk_from_station: 0, is_last_train_home: true });
    // The database refuses an empty "last train home", so every row must say.
    expect(connections.every((c) => typeof c.is_last_train_home === "boolean")).toBe(true);
  });

  it("writes no journeys until every train is chosen", () => {
    const { nodes, connections } = tourRows(draft(stops, { "AFK>TBW": trains["AFK>TBW"] }), stops, "Ashford International");
    expect(nodes).toHaveLength(5);
    expect(connections).toHaveLength(0);
  });

  it("a first pub at the start station is a walk", () => {
    const s = [stop("a", "AFK", "County Hotel"), stop("b", "RYE", "Waterworks")];
    const { connections } = tourRows(draft(s, { "AFK>RYE": { dep: "12:00", arr: "12:22" }, "home:RYE>AFK": { dep: "22:00", arr: "22:22" } }), s, "Ashford");
    expect(connections.map((c) => c.kind)).toEqual(["walk", "train", "train"]);
    expect(connections[0]).toMatchObject({ walk_minutes: 5 });
  });
});

describe("tourRows finishing elsewhere", () => {
  it("ends at the finish station", () => {
    const s = [stop("a", "RYE", "Waterworks")];
    const d = { ...draft(s, { "AFK>RYE": { dep: "12:00", arr: "12:22" }, "home:RYE>HGS": { dep: "22:00", arr: "22:20" } }), endCrs: "HGS" };
    const { nodes, connections } = tourRows(d, s, "Ashford", "Hastings");
    expect(nodes.at(-1)).toMatchObject({ type: "end", label: "Hastings", station_crs: "HGS" });
    expect(connections.at(-1)).toMatchObject({ from_crs: "RYE", to_crs: "HGS" });
  });
});

describe("previewTourData", () => {
  it("builds what the tour-day screen reads, and it plans", async () => {
    const { previewTourData } = await import("./tourRows");
    const { planFromDb } = await import("../planFromDb");
    const s = [stop("a", "TBW", "Opera House"), stop("b", "RYE", "Waterworks")];
    const d = draft(s, { "AFK>TBW": { dep: "11:10", arr: "12:00" }, "TBW>RYE": { dep: "13:40", arr: "14:40" }, "home:RYE>AFK": { dep: "22:30", arr: "22:52" } });
    const data = previewTourData(d, (c) => c)!;
    expect(data.nodes.map((n) => n.type)).toEqual(["origin", "pub", "pub", "end"]);
    const built = planFromDb(data);
    expect(built.plan.connections).toHaveLength(3);
  });
  it("is null until every train is chosen", async () => {
    const { previewTourData } = await import("./tourRows");
    const s = [stop("a", "TBW", "Opera House")];
    expect(previewTourData(draft(s, {}), (c) => c)).toBeNull();
  });
});

describe("pick-ups along the way", () => {
  it("go on the first train only", () => {
    const s = [stop("a", "TON", "Humphrey Bean"), stop("b", "RYE", "Waterworks")];
    const d = {
      ...draft(s, { "AFK>TON": { dep: "08:30", arr: "09:10" }, "TON>RYE": { dep: "11:00", arr: "12:00" }, "home:RYE>AFK": { dep: "22:00", arr: "22:22" } }),
      pickups: [{ crs: "PLC", name: "Pluckley", dep: "08:37" }, { crs: "MRN", name: "Marden", dep: "08:46" }],
    };
    const { connections } = tourRows(d, s, "Ashford");
    expect(connections[0].also_board_at).toEqual(d.pickups);
    expect(connections[1].also_board_at).toEqual([]);
  });
});

describe("trainsInUse", () => {
  const stops = [stop("a", "TBW", "Opera House"), stop("b", "RYE", "Waterworks"), stop("c", "RYE", "Ship Inn")];
  const trains = {
    "AFK>TBW": { dep: "11:10", arr: "12:00" },
    "TBW>RYE": { dep: "13:40", arr: "14:40" },
    "home:RYE>AFK": { dep: "22:30", arr: "22:52" },
  };
  const name = (c: string | null) => c ?? "";

  it("takes a train changed on the tour day over the editor's record", () => {
    const d = draft(stops, trains);
    const rows = tourRows(d, stops, "Ashford International").connections.map((c) => ({
      position: c.position as number,
      kind: c.kind as string,
      scheduled_dep: (c.scheduled_dep as string) ?? null,
      scheduled_arr: (c.scheduled_arr as string) ?? null,
    }));
    rows[1] = { ...rows[1], scheduled_dep: "14:10:00", scheduled_arr: "15:08:00" };
    expect(trainsInUse(d, rows, name)["TBW>RYE"]).toEqual({ dep: "14:10", arr: "15:08" });
    expect(trainsInUse(d, rows, name)["AFK>TBW"]).toEqual(trains["AFK>TBW"]);
  });

  it("leaves the record alone if the saved trains don't line up", () => {
    const d = draft(stops, trains);
    expect(trainsInUse(d, [], name)).toEqual(trains);
  });
});

describe("starting at the first pub", () => {
  it("meets at the pub: no train or walk to it, and the start is named after it", () => {
    const s = [stop("a", "AFK", "The County Hotel", { walkFrom: 0 }), stop("b", "RYE", "The Ship")];
    const d = { ...draft(s, { "AFK>RYE": { dep: "12:00", arr: "12:22" }, "home:RYE>AFK": { dep: "22:00", arr: "22:22" } }), startAtPub: true };
    const { nodes, connections } = tourRows(d, s, "Ashford International");
    expect(nodes[0]).toMatchObject({ type: "origin", label: "Meet at The County Hotel", station_crs: "AFK" });
    expect(connections[0]).toMatchObject({ kind: "walk", walk_minutes: 0 });
    expect(connections[1]).toMatchObject({ kind: "train", from_crs: "AFK", to_crs: "RYE" });
  });
});
