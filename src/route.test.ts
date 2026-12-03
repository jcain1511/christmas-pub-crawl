import { describe, expect, it } from "vitest";
import type { Plan } from "../engine/schedule";
import { decemberTour, STATIONS } from "./decemberTour";
import { buildRoute, placeName, stopLabel } from "./route";

describe("Calling at", () => {
  const plan = decemberTour(5);

  it("lists the December tour's stops in order, by station", () => {
    const route = buildRoute(plan, STATIONS, {});
    expect(route.map(stopLabel)).toEqual(
      ["TON", "TBW", "SLQ", "EBN", "BEX", "HGS", "RYE", "AFK"].map((crs) => (crs === "SLQ" ? "St Leonards" : STATIONS[crs] ?? crs))
    );
  });

  it("marks done stops and the next one", () => {
    const done = { tonbridge: true, "tunbridge-wells": true, "st-leonards": true, eastbourne: true };
    const states = buildRoute(plan, STATIONS, done).map((s) => s.state);
    expect(states).toEqual(["done", "done", "done", "done", "next", "todo", "todo", "todo"]);
  });

  it("groups pubs a walk apart in the same town", () => {
    const train = (from: string, to: string, dep: number) => ({
      kind: "train" as const,
      walkToStation: 5,
      walkFromStation: 5,
      train: { fromCrs: from, toCrs: to, scheduledDep: dep, scheduledArr: dep + 20 },
    });
    const twoInCanterbury: Plan = {
      stationBuffer: 5,
      nodes: [
        { id: "start", type: "origin", name: "Ashford" },
        { id: "a", type: "pub", name: "Pub A", town: "Canterbury" },
        { id: "b", type: "pub", name: "Pub B", town: "Canterbury" },
        { id: "c", type: "pub", name: "Pub C", town: "Margate" },
      ],
      connections: [train("AFK", "CBW", 600), { kind: "walk", minutes: 5 }, train("CBW", "MAR", 720)],
    } as Plan;
    const route = buildRoute(twoInCanterbury, {}, { a: true });
    expect(route.map(stopLabel)).toEqual(["Canterbury ×2", "Margate"]);
    expect(route[0].state).toBe("next"); // one of the two still to do
  });
});

describe("Route map follows the railway", () => {
  it("goes Ashford to Tonbridge along the main line", async () => {
    const { railPath } = await import("./rail");
    expect(railPath("AFK", "TON")).toEqual(["AFK", "PLC", "HCN", "SPU", "MRN", "PDW", "TON"]);
  });

  it("goes down the Hastings line from Tunbridge Wells to St Leonards", async () => {
    const { railPath } = await import("./rail");
    const path = railPath("TBW", "SLQ")!;
    expect(path).toContain("WAD");
    expect(path).toContain("BAT");
    expect(path[path.length - 1]).toBe("SLQ");
  });

  it("goes Bexhill to Hastings by the coast, not up to West St Leonards", async () => {
    const { railPath } = await import("./rail");
    expect(railPath("BEX", "HGS")).toEqual(["BEX", "#BOPEEP", "SLQ", "HGS"]);
  });

  it("knows every leg of the December tour, starting from Ashford", async () => {
    const { railPath } = await import("./rail");
    const { routeOrigin } = await import("./route");
    const plan = decemberTour(5);
    expect(routeOrigin(plan)).toBe("AFK");
    for (const c of plan.connections) {
      if (c.kind === "train") expect(railPath(c.train.fromCrs, c.train.toCrs), `${c.train.fromCrs}→${c.train.toCrs}`).not.toBeNull();
    }
  });
});

describe("placeName", () => {
  it("turns a station into its town", () => {
    expect(placeName("Ashford International")).toBe("Ashford");
    expect(placeName("St Leonards Warrior Square")).toBe("St Leonards");
    expect(placeName("Canterbury West")).toBe("Canterbury");
    expect(placeName("Tunbridge Wells")).toBe("Tunbridge Wells");
    expect(placeName("West Malling")).toBe("West Malling");
  });
});
