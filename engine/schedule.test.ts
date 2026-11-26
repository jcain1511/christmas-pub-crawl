import { describe, expect, it } from "vitest";
import {
  computeSchedule,
  diffSchedules,
  formatHHMM,
  newMajorWarnings,
  parseHHMM,
  sharePubTime,
  toTimeline,
  type Plan,
  type TrainService,
} from "./schedule";

const t = (s: string) => {
  const v = parseHHMM(s);
  if (v == null) throw new Error(`bad time ${s}`);
  return v;
};

function train(from: string, to: string, dep: string, arr: string, extra: Partial<TrainService> = {}): TrainService {
  return { fromCrs: from, toCrs: to, scheduledDep: t(dep), scheduledArr: t(arr), ...extra };
}

/** Ashford → Canterbury West (two pubs) → Canterbury East → Faversham pub. */
function canterburyPlan(overrides: { buffer?: number; t1?: Partial<TrainService>; t2?: Partial<TrainService> } = {}): Plan {
  return {
    stationBuffer: overrides.buffer ?? 5,
    nodes: [
      { id: "start", type: "origin", name: "Ashford International" },
      { id: "cant1", type: "pub", name: "The Old Brewery Tavern" },
      { id: "cant2", type: "pub", name: "The Thomas Ingoldsby" },
      { id: "fav", type: "pub", name: "The Leading Light", defaultStay: 60 },
    ],
    connections: [
      { kind: "train", walkToStation: 0, walkFromStation: 5, train: train("AFK", "CBW", "09:55", "10:19", overrides.t1) },
      { kind: "walk", minutes: 12 },
      { kind: "train", walkToStation: 17, walkFromStation: 8, train: train("CBE", "FAV", "12:14", "12:25", overrides.t2) },
    ],
  };
}

describe("time helpers", () => {
  it("parses and formats", () => {
    expect(parseHHMM("09:05")).toBe(545);
    expect(parseHHMM("9:05:00")).toBe(545);
    expect(parseHHMM("On time")).toBeNull();
    expect(parseHHMM("24:00")).toBeNull();
    expect(formatHHMM(545)).toBe("09:05");
    expect(formatHHMM(1450)).toBe("00:10");
  });

  it("puts after-midnight times after late-evening ones", () => {
    expect(toTimeline(t("00:10"), t("23:30"))).toBe(1450);
    expect(toTimeline(t("23:50"), t("00:20") + 1440)).toBe(t("23:50"));
  });
});

describe("Canterbury-style shared window", () => {
  it("matches the web app: (11:52 − 10:19 − 5 − 12) / 2 = 38 each", () => {
    const s = computeSchedule(canterburyPlan());
    const [, c1, c2, fav] = s.nodes;

    // Arrive at pub 1 = 10:19 train + 5 min walk
    expect(formatHHMM(c1.arrive)).toBe("10:24");
    expect(c1.stayMinutes).toBe(38);
    expect(formatHHMM(c1.leave)).toBe("11:02");

    expect(formatHHMM(c2.arrive)).toBe("11:14");
    expect(c2.stayMinutes).toBe(38);
    // Leave pub 2 = 12:14 − 5 buffer − 17 walk
    expect(formatHHMM(c2.leave)).toBe("11:52");

    expect(formatHHMM(fav.arrive)).toBe("12:33");
    expect(fav.stayMinutes).toBe(60); // open end uses defaultStay
    expect(s.warnings).toEqual([]);
  });

  it("gives an odd leftover minute to the last pub, like the server did", () => {
    expect(sharePubTime([{ id: "a", type: "pub", name: "A" }, { id: "b", type: "pub", name: "B" }], 77)).toEqual([38, 39]);
  });

  it("respects fixed stays and weights", () => {
    const pubs = [
      { id: "a", type: "pub" as const, name: "A", fixedStay: 20 },
      { id: "b", type: "pub" as const, name: "B", weight: 2 },
      { id: "c", type: "pub" as const, name: "C" },
    ];
    expect(sharePubTime(pubs, 80)).toEqual([20, 40, 20]);
  });
});

describe("live changes", () => {
  it("a late arrival eats into the next pubs, leave time unchanged", () => {
    const s = computeSchedule(canterburyPlan({ t1: { expectedArr: t("10:27") } }));
    expect(formatHHMM(s.nodes[1].arrive)).toBe("10:32");
    expect(s.nodes[1].stayMinutes! + s.nodes[2].stayMinutes!).toBe(68);
    expect(formatHHMM(s.nodes[2].leave)).toBe("11:52");
  });

  it("a departure delay without an arrival estimate carries through to arrival", () => {
    const s = computeSchedule(canterburyPlan({ t1: { expectedDep: t("10:03") } }));
    expect(s.connections[0].delayMinutes).toBe(8);
    expect(formatHHMM(s.connections[0].arr)).toBe("10:27");
    expect(s.warnings.map((w) => w.code)).toContain("TRAIN_DELAYED");
  });

  it("a late departure means more pub time beforehand", () => {
    const s = computeSchedule(canterburyPlan({ t2: { expectedDep: t("12:24") } }));
    expect(formatHHMM(s.nodes[2].leave)).toBe("12:02");
    expect(s.nodes[1].stayMinutes! + s.nodes[2].stayMinutes!).toBe(86);
  });

  it("raising the station buffer pulls leave times earlier", () => {
    const s = computeSchedule(canterburyPlan({ buffer: 10 }));
    expect(formatHHMM(s.nodes[2].leave)).toBe("11:47");
    expect(formatHHMM(s.connections[2].atStation)).toBe("12:04");
  });

  it("a cancellation is a major warning but the plan still renders", () => {
    const s = computeSchedule(canterburyPlan({ t2: { cancelled: true } }));
    const w = s.warnings.find((x) => x.code === "TRAIN_CANCELLED");
    expect(w?.severity).toBe("major");
    expect(s.connections[2].cancelled).toBe(true);
    expect(formatHHMM(s.nodes[2].leave)).toBe("11:52");
  });
});

describe("connections and edge cases", () => {
  it("flags a missed connection at an interchange", () => {
    const plan: Plan = {
      stationBuffer: 5,
      nodes: [
        { id: "o", type: "origin", name: "Ashford" },
        { id: "x", type: "interchange", name: "Faversham" },
        { id: "p", type: "pub", name: "Pub" },
      ],
      connections: [
        { kind: "train", walkToStation: 0, walkFromStation: 0, train: train("AFK", "FAV", "10:00", "10:40", { expectedArr: t("10:52") }) },
        { kind: "train", walkToStation: 0, walkFromStation: 5, train: train("FAV", "WHI", "10:55", "11:05") },
      ],
    };
    const s = computeSchedule(plan);
    const w = s.warnings.find((x) => x.code === "MISSED_CONNECTION");
    expect(w?.severity).toBe("major");
    expect(w?.message).toContain("2 mins short");
  });

  it("escalates problems on the last train home", () => {
    const plan = canterburyPlan({ t2: { cancelled: true } });
    (plan.connections[2] as Extract<Plan["connections"][number], { kind: "train" }>).isLastTrainHome = true;
    const s = computeSchedule(plan);
    expect(s.warnings.some((w) => w.code === "LAST_TRAIN_AT_RISK" && w.severity === "major")).toBe(true);
  });

  it("warns when a pub stop gets squeezed", () => {
    const s = computeSchedule(canterburyPlan({ t1: { expectedArr: t("11:20") } }));
    expect(s.warnings.some((w) => w.code === "TIGHT_STOP")).toBe(true);
  });

  it("handles a last train after midnight", () => {
    const plan: Plan = {
      stationBuffer: 5,
      nodes: [
        { id: "p", type: "pub", name: "Late Pub" },
        { id: "home", type: "end", name: "Ashford" },
      ],
      connections: [
        {
          kind: "train",
          walkToStation: 10,
          walkFromStation: 0,
          isLastTrainHome: true,
          // 00:00 and 00:45 on the night of the crawl = 1440 and 1485 on the timeline
          train: { fromCrs: "MAR", toCrs: "AFK", scheduledDep: 1440, scheduledArr: 1485 },
        },
      ],
    };
    const s = computeSchedule(plan);
    expect(formatHHMM(s.nodes[0].leave)).toBe("23:45");
    expect(s.nodes[0].leave).toBe(1425);
    expect(s.nodes[1].arrive).toBe(1485);
  });

  it("rejects a plan with the wrong number of connections", () => {
    expect(() =>
      computeSchedule({ stationBuffer: 5, nodes: [{ id: "a", type: "pub", name: "A" }], connections: [{ kind: "walk", minutes: 3 }] })
    ).toThrow();
  });
});

describe("notifications", () => {
  it("only reports leave times that moved past the threshold", () => {
    const before = computeSchedule(canterburyPlan());
    const small = computeSchedule(canterburyPlan({ t2: { expectedDep: t("12:16") } }));
    const big = computeSchedule(canterburyPlan({ t2: { expectedDep: t("12:24") } }));
    expect(diffSchedules(before, small, 3)).toEqual([]);
    const changes = diffSchedules(before, big, 3);
    // 10 min extra before the train is shared (pub 1 leaves 5 later, pub 2 10 later),
    // and the later arrival pushes Faversham back too.
    expect(changes.map((c) => [c.nodeId, c.shiftMinutes])).toEqual([
      ["cant1", 5],
      ["cant2", 10],
      ["fav", 10],
    ]);
  });

  it("surfaces a cancellation once, not on every check", () => {
    const ok = computeSchedule(canterburyPlan());
    const cancelled = computeSchedule(canterburyPlan({ t2: { cancelled: true } }));
    expect(newMajorWarnings(ok, cancelled)).toHaveLength(1);
    expect(newMajorWarnings(cancelled, cancelled)).toHaveLength(0);
  });
});
