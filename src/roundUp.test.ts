import { describe, expect, it } from "vitest";
import type { Plan } from "../engine/schedule";
import { hoursMins, roundUp, roundUpText } from "./roundUp";

const train = (dep: number, arr: number) => ({
  kind: "train" as const,
  walkToStation: 5,
  walkFromStation: 7,
  train: { fromCrs: "A", toCrs: "B", scheduledDep: dep, scheduledArr: arr },
});

const plan: Plan = {
  stationBuffer: 5,
  nodes: [
    { id: "o", type: "origin", name: "Start" },
    { id: "p1", type: "pub", name: "Humphrey Bean", town: "Tonbridge" },
    { id: "p2", type: "pub", name: "Opera House", town: "Tunbridge Wells" },
    { id: "p3", type: "pub", name: "The Royal", town: "St Leonards" },
  ],
  connections: [train(600, 630), train(700, 720), train(800, 840)],
};
const schedule = {
  nodes: [
    { arrive: null, leave: 590 },
    { arrive: 637, leave: 690 }, // 53 min
    { arrive: 727, leave: 790 }, // 63 min
    { arrive: 847, leave: 900 }, // 53 min
  ],
  connections: [
    { dep: 600, arr: 630 },
    { dep: 700, arr: 725 }, // running 5 late
    { dep: 800, arr: 840 },
  ],
};

describe("roundUp", () => {
  it("adds up a finished day", () => {
    const r = roundUp(plan, schedule, { p1: true, p2: true, p3: true }, {});
    expect(r.pubs.map((p) => p.name)).toEqual(["Humphrey Bean", "Opera House", "The Royal"]);
    expect(r.towns).toBe(3);
    expect(r.pubMinutes).toBe(53 + 63 + 53);
    expect(r.trains).toBe(3);
    expect(r.trainMinutes).toBe(30 + 25 + 40);
    expect(r.walkMinutes).toBe(3 * 12);
  });

  it("leaves out skipped pubs and legs not travelled yet", () => {
    const r = roundUp(plan, schedule, { p1: true, p2: true }, { p2: true });
    expect(r.pubs.map((p) => p.name)).toEqual(["Humphrey Bean"]);
    expect(r.skipped).toBe(1);
    expect(r.trains).toBe(2); // to p1 and p2, not yet to p3
  });

  it("writes a shareable message", () => {
    const text = roundUpText("Christmas Spoons+ Tour", "Sat 12 Dec", roundUp(plan, schedule, { p1: true, p2: true, p3: true }, {}));
    expect(text).toContain("3 pubs in 3 towns");
    expect(text).toContain("on 3 trains");
    expect(text).toContain("Tonbridge (Humphrey Bean)");
  });

  it("formats hours", () => {
    expect(hoursMins(45)).toBe("45m");
    expect(hoursMins(120)).toBe("2h");
    expect(hoursMins(200)).toBe("3h 20m");
  });
});
