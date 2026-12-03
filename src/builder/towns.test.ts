import { describe, expect, it } from "vitest";
import { REGION_STATIONS, townName, townsOf } from "./regionStations";

describe("towns", () => {
  it("names a town from its station", () => {
    expect(townName("Canterbury West")).toBe("Canterbury");
    expect(townName("Dover Priory")).toBe("Dover");
    expect(townName("Ashford International")).toBe("Ashford");
    expect(townName("St Leonards Warrior Square")).toBe("St Leonards");
    expect(townName("Appledore (Kent)")).toBe("Appledore");
    expect(townName("West Malling")).toBe("West Malling");
    expect(townName("Herne Bay")).toBe("Herne Bay");
  });
  it("groups a town's stations together", () => {
    const canterbury = townsOf(REGION_STATIONS["south-east"]).find((t) => t.name === "Canterbury")!;
    expect(canterbury.stations.map((s) => s.crs).sort()).toEqual(["CBE", "CBW"]);
  });
});
