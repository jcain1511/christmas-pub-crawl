import { describe, expect, it } from "vitest";
import { tourLegs } from "./legs";
import { hhmm, planTour, toMin, type TrainOption } from "./planner";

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

  it("keeps a train the organiser chose, and flags it if you can't make it", () => {
    const p = planTour({ legs, stops, startTime: "11:00", finishBy: "23:00", buffer: 5, chosen: { "TBW>RYE": { dep: "12:40", arr: "13:40" } }, options });
    expect(hhmm(p.legs[1].train!.dep)).toBe("12:40");
    expect(p.legs[1].chosen).toBe(true);
    expect(p.legs[1].tooEarly).toBe(true);
  });

  it("stops planning when there's no train", () => {
    const p = planTour({ legs, stops, startTime: "11:00", finishBy: "23:00", buffer: 5, chosen: {}, options: { "AFK>TBW": [] } });
    expect(p.legs[0].train).toBeNull();
    expect(p.legs).toHaveLength(3);
  });
});
