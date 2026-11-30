import { describe, expect, it } from "vitest";
import { tourLegs } from "./legs";
import { hhmm, planTour, toMin, walkBetween, type TrainOption } from "./planner";

const t = (dep: string, arr: string): TrainOption => ({ uid: dep, dep: toMin(dep), arr: toMin(arr), minutes: 0, dest: null, isBus: false });
const AFK = { crs: "AFK", stationName: "Ashford" };
const stops = [
  { key: "a", crs: "TBW", stationName: "Tunbridge Wells", pubName: "Opera House", walkFrom: 5, walkTo: 5, stay: 60 },
  { key: "b", crs: "RYE", stationName: "Rye", pubName: "Waterworks", walkFrom: 4, walkTo: 4, stay: 60 },
];
const legs = tourLegs(AFK, stops);
const options = {
  "AFK>TBW": [t("10:30", "11:20"), t("11:10", "12:00"), t("12:10", "13:00")],
  "TBW>RYE": [t("12:00", "13:00"), t("12:40", "13:40"), t("13:40", "14:40")],
  "RYE>AFK": [t("15:00", "15:22"), t("21:30", "21:52"), t("22:30", "22:52"), t("23:30", "23:52")],
};

describe("planTour", () => {
  const plan = planTour({ legs, stops, startTime: "11:00", finishBy: "23:00", buffer: 5, chosen: {}, options });

  it("takes the first train after you can be at the station", () => {
    expect(hhmm(plan.legs[0].train!.dep)).toBe("11:10"); // 11:00 + 5 buffer
    // At the Opera House 12:05 for 60 mins → leave 13:05 → platform 13:15 → 13:40
    expect(hhmm(plan.legs[1].train!.dep)).toBe("13:40");
  });

  it("takes the last train home by the finish time", () => {
    expect(hhmm(plan.legs[2].train!.dep)).toBe("22:30");
    expect(plan.legs[2].late).toBe(false);
  });

  it("works out the time in each pub, including waiting for trains", () => {
    const a = plan.stops.find((s) => s.key === "a")!;
    expect(hhmm(a.arrive!)).toBe("12:05");
    expect(hhmm(a.leave!)).toBe("13:30"); // 13:40 train − 5 buffer − 5 walk
    expect(a.pubTime).toBe(85);
    const b = plan.stops.find((s) => s.key === "b")!;
    expect(hhmm(b.arrive!)).toBe("14:44");
    expect(hhmm(b.leave!)).toBe("22:21");
  });

  it("keeps a train the organiser chose that cuts a pub short, without calling it impossible", () => {
    // At the Opera House 12:05; 12:40 still makes it (12:05 + 5 walk + 5 buffer), just short of the planned hour.
    const p = planTour({ legs, stops, startTime: "11:00", finishBy: "23:00", buffer: 5, chosen: { "TBW>RYE": { dep: "12:40", arr: "13:40" } }, options });
    expect(hhmm(p.legs[1].train!.dep)).toBe("12:40");
    expect(p.legs[1].chosen).toBe(true);
    expect(p.legs[1].tooEarly).toBe(false);
    expect(p.legs[1].cutShort).toBe(60);
  });

  it("doesn't fuss when a pub stop is within 10 minutes of the plan", () => {
    // Opera House 12:05; leaving for a 13:12 train means 13:02 → 57 mins against a planned hour.
    const p = planTour({ legs, stops, startTime: "11:00", finishBy: "23:00", buffer: 5, chosen: { "TBW>RYE": { dep: "13:12", arr: "14:12" } }, options: { ...options, "TBW>RYE": [t("13:12", "14:12")] } });
    expect(p.legs[1].cutShort).toBeNull();
  });

  it("flags a chosen train you couldn't possibly make", () => {
    const p = planTour({ legs, stops, startTime: "11:00", finishBy: "23:00", buffer: 5, chosen: { "TBW>RYE": { dep: "12:10", arr: "13:10" } }, options: { ...options, "TBW>RYE": [t("12:10", "13:10"), ...options["TBW>RYE"]] } });
    expect(p.legs[1].tooEarly).toBe(true);
  });

  it("stops planning when there's no train", () => {
    const p = planTour({ legs, stops, startTime: "11:00", finishBy: "23:00", buffer: 5, chosen: {}, options: { "AFK>TBW": [] } });
    expect(p.legs[0].train).toBeNull();
    expect(p.legs).toHaveLength(3);
  });
});

describe("as close to the planned pub time as possible", () => {
  it("can pick a train a little early if that's closer to the plan", () => {
    // Opera House 12:05, planned 1h; trains giving 50 mins (13:10) or 1h 25m (13:40): 50 mins is closer.
    const p = planTour({ legs, stops, startTime: "11:00", finishBy: "23:00", buffer: 5, chosen: {}, options: { ...options, "TBW>RYE": [t("13:10", "14:10"), t("13:40", "14:40")] } });
    expect(hhmm(p.legs[1].train!.dep)).toBe("13:10");
  });
  it("never more than 10 minutes under the planned time", () => {
    // At the Opera House 12:05, planned 1h; trains giving 45 mins (13:00) or 1h 30m (13:45): 45 is closer but too far under, so 13:45.
    const p = planTour({ legs, stops, startTime: "11:00", finishBy: "23:00", buffer: 5, chosen: {}, options: { ...options, "TBW>RYE": [t("13:00", "14:00"), t("13:45", "14:45")] } });
    expect(hhmm(p.legs[1].train!.dep)).toBe("13:45");
  });

  it("never less than 10 minutes in a pub", () => {
    // Only trains giving 5 mins (12:20) or 2h (14:15): it must take the later one.
    const p = planTour({ legs, stops, startTime: "11:00", finishBy: "23:00", buffer: 5, chosen: {}, options: { ...options, "TBW>RYE": [t("12:20", "13:20"), t("14:15", "15:15")] } });
    expect(hhmm(p.legs[1].train!.dep)).toBe("14:15");
  });
});

describe("walkBetween", () => {
  it("uses the pubs' positions", () => {
    // ~500 m apart → 500 × 1.3 / 80 ≈ 8 mins
    const a = { key: "a", pubName: "A", lat: 50.95, lng: 0.73, walkFrom: 3, walkTo: 3, stay: 60 };
    const b = { key: "b", pubName: "B", lat: 50.9545, lng: 0.73, walkFrom: 3, walkTo: 3, stay: 60 };
    expect(walkBetween(a, b)).toBe(8);
  });
  it("falls back to the station walks without positions", () => {
    const a = { key: "a", pubName: "A", walkFrom: 4, walkTo: 6, stay: 60 };
    const b = { key: "b", pubName: "B", walkFrom: 8, walkTo: 2, stay: 60 };
    expect(walkBetween(a, b)).toBe(7);
  });
});

describe("the first train and the station buffer", () => {
  it("lets you choose a first train just after the start time", () => {
    const p = planTour({ legs, stops, startTime: "11:00", finishBy: "23:00", buffer: 5, chosen: { "AFK>TBW": { dep: "11:03", arr: "11:53" } }, options: { ...options, "AFK>TBW": [t("11:03", "11:53")] } });
    expect(p.legs[0].tooEarly).toBe(false);
  });
});

describe("a first pub at the starting station", () => {
  it("is timed from the start, with the first train after it", () => {
    const s = [
      { key: "c", crs: "AFK", stationName: "Ashford", pubName: "County Hotel", walkFrom: 4, walkTo: 4, stay: 60 },
      { key: "b", crs: "RYE", stationName: "Rye", pubName: "Waterworks", walkFrom: 4, walkTo: 4, stay: 60 },
    ];
    const l = tourLegs(AFK, s);
    const p = planTour({ legs: l, stops: s, startTime: "11:00", finishBy: "23:00", buffer: 5, chosen: {}, options: { "AFK>RYE": [t("12:00", "12:22"), t("12:20", "12:42")] } });
    const c = p.stops.find((x) => x.key === "c")!;
    expect(hhmm(c.arrive!)).toBe("11:04");
    expect(hhmm(p.legs[0].train!.dep)).toBe("12:20"); // 11:04 + 1h, walk and buffer → 12:13 at the earliest
  });
});
