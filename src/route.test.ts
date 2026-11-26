import { describe, expect, it } from "vitest";
import type { Plan } from "../engine/schedule";
import { decemberTour, STATIONS } from "./decemberTour";
import { buildRoute, stopLabel } from "./route";

describe("Calling at", () => {
  const plan = decemberTour(5);

  it("lists the December tour's pubs in order", () => {
    const route = buildRoute(plan, STATIONS, {});
    expect(route.map(stopLabel)).toEqual([
      "Tonbridge",
      "Tunbridge Wells",
      "St Leonards",
      "Eastbourne",
      "Bexhill",
      "Hastings",
      "Rye",
      "Ashford",
    ]);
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
