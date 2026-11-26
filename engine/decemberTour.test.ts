import { describe, expect, it } from "vitest";
import { computeSchedule, formatHHMM } from "./schedule";
import { decemberTour } from "../src/decemberTour";

describe("12 December tour", () => {
  const s = computeSchedule(decemberTour(5));
  const byId = Object.fromEntries(s.nodes.map((n) => [n.nodeId, n]));

  it("runs clean with no warnings at a 5 min buffer", () => {
    expect(s.warnings).toEqual([]);
  });

  it("matches the planned trains", () => {
    expect(formatHHMM(byId["tonbridge"].arrive)).toBe("09:13");
    expect(formatHHMM(byId["tunbridge-wells"].leave)).toBe("11:30"); // for the 11:41
    expect(formatHHMM(byId["st-leonards"].leave)).toBe("13:19"); // for the 13:29
    expect(formatHHMM(byId["eastbourne"].leave)).toBe("15:42"); // for the 15:50
    expect(formatHHMM(byId["bexhill"].leave)).toBe("17:05"); // for the 17:13
    expect(formatHHMM(byId["hastings"].leave)).toBe("18:16"); // for the 18:25
    expect(formatHHMM(byId["rye"].leave)).toBe("19:38"); // for the 19:48
    expect(formatHHMM(byId["ashford-end"].arrive)).toBe("20:22");
  });

  it("gives every pub at least 40 minutes", () => {
    for (const n of s.nodes.filter((x) => x.type === "pub")) {
      expect(n.stayMinutes!, n.nodeId).toBeGreaterThanOrEqual(40);
    }
  });

  it("still works with a 10 min buffer", () => {
    const tight = computeSchedule(decemberTour(10));
    expect(tight.warnings.filter((w) => w.severity === "major")).toEqual([]);
  });

  it("squeezes St Leonards, not the next train, if the 11:41 runs 35 min late", () => {
    const plan = decemberTour(5);
    const leg = plan.connections[2];
    if (leg.kind !== "train") throw new Error("expected train");
    leg.train.expectedDep = leg.train.scheduledDep + 35;
    leg.train.expectedArr = leg.train.scheduledArr + 35;
    const late = computeSchedule(plan);
    const sl = late.nodes.find((n) => n.nodeId === "st-leonards")!;
    expect(sl.stayMinutes).toBe(13);
    expect(formatHHMM(sl.leave)).toBe("13:19");
    expect(late.warnings.some((w) => w.code === "TIGHT_STOP")).toBe(true);
  });
});
