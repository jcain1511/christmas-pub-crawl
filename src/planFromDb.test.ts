import { describe, expect, it } from "vitest";
import { computeSchedule, formatHHMM } from "../engine/schedule";
import { decemberTour } from "./decemberTour";
import { formatCrawlDate, planFromDb, type ConnectionRow, type NodeRow, type TourData } from "./planFromDb";

/** The December tour as the database returns it (times as "HH:MM:SS"). */
function dbRows(): TourData {
  const pubs: [string, string | null, string | null][] = [
    ["Ashford International", null, null],
    ["The Humphrey Bean", "Tonbridge", "The Humphrey Bean, Tonbridge"],
    ["The Opera House", "Tunbridge Wells", "x"],
    ["Pub to choose", "St Leonards", "x"],
    ["The London & County", "Eastbourne", "x"],
    ["The Picture Playhouse", "Bexhill", "x"],
    ["The John Logie Baird", "Hastings", "x"],
    ["Pub to choose", "Rye", "x"],
    ["The County Hotel", "Ashford", "x"],
  ];
  const nodes: NodeRow[] = pubs.map(([name, town], i) => ({
    id: `n${i}`,
    position: i,
    type: i === 0 ? "origin" : "pub",
    label: town ? `${name}, ${town}` : name,
    station_crs: null,
    available_from: null,
    weight: "1",
    fixed_stay_min: null,
    min_stay_min: null,
    default_stay_min: i === 8 ? 60 : null,
    completed_at: i === 1 ? "2026-12-12T10:20:00Z" : null,
    venue: i === 0 ? null : { name, address: town },
  }));
  const legs: [number, number, string, string, string, string][] = [
    [0, 7, "AFK", "TON", "08:30:00", "09:06:00"],
    [7, 6, "TON", "TBW", "10:31:00", "10:40:00"],
    [6, 5, "TBW", "SLQ", "11:41:00", "12:26:00"],
    [5, 3, "SLQ", "EBN", "13:29:00", "13:59:00"],
    [3, 3, "EBN", "BEX", "15:50:00", "16:13:00"],
    [3, 4, "BEX", "HGS", "17:13:00", "17:24:00"],
    [4, 5, "HGS", "RYE", "18:25:00", "18:47:00"],
    [5, 12, "RYE", "AFK", "19:48:00", "20:10:00"],
  ];
  const connections: ConnectionRow[] = legs.map(([to, from, f, t, d, a], i) => ({
    position: i,
    kind: "train",
    walk_minutes: null,
    walk_to_station: to,
    walk_from_station: from,
    from_crs: f,
    to_crs: t,
    scheduled_dep: d,
    scheduled_arr: a,
    service_id: null,
    is_last_train_home: false,
    also_board_at: i === 0 ? [{ crs: "PLC", name: "Pluckley", dep: "08:37" }] : [],
  }));
  return {
    crawl: {
      id: "c1",
      name: "Christmas Spoons+ Tour",
      crawl_date: "2026-12-12",
      share_code: "3ED963",
      station_buffer_min: 5,
      tight_stay_min: 15,
      status: "planning",
    },
    nodes,
    connections,
    stations: [{ crs: "AFK", name: "Ashford International" }],
  };
}

describe("planFromDb", () => {
  it("gives the same timetable as the built-in December tour", () => {
    const fromDb = computeSchedule(planFromDb(dbRows()).plan);
    const builtIn = computeSchedule(decemberTour(5));
    expect(fromDb.nodes.map((n) => [n.arrive, n.leave, n.stayMinutes])).toEqual(
      builtIn.nodes.map((n) => [n.arrive, n.leave, n.stayMinutes])
    );
  });

  it("reads ticks, joining stations, map searches and placeholders", () => {
    const b = planFromDb(dbRows());
    expect(b.done).toEqual({ n1: true });
    const first = b.plan.connections[0];
    expect(first.kind === "train" && formatHHMM(first.alsoBoardAt![0].dep)).toBe("08:37");
    expect(b.plan.nodes[1].mapQuery).toBe("The Humphrey Bean, Tonbridge");
    expect(b.plan.nodes[3].mapQuery).toBeUndefined(); // "Pub to choose" → pub search
    expect(b.stationNames.AFK).toBe("Ashford International");
  });

  it("uses the station buffer from the database", () => {
    const rows = dbRows();
    rows.crawl.station_buffer_min = 10;
    const s = computeSchedule(planFromDb(rows).plan);
    expect(formatHHMM(s.nodes[1].leave)).toBe("10:14");
  });

  it("formats the tour date", () => {
    expect(formatCrawlDate("2026-12-12")).toBe("Saturday 12 December");
  });
});

describe("live train results", () => {
  it("applies delays, platforms and cancellations to the right legs", () => {
    const rows = dbRows();
    rows.live = [
      { service_key: "TBW|SLQ|11:41", found: true, delay_dep_min: 8, delay_arr_min: 6, cancelled: false, platform: "2", status_text: "11:49", fetched_at: "2026-12-12T11:40:00Z" },
      { service_key: "TON|TBW|10:31", found: true, delay_dep_min: 0, delay_arr_min: 0, cancelled: false, platform: "3", status_text: "On time", fetched_at: "2026-12-12T10:30:00Z" },
      { service_key: "SLQ|EBN|13:29", found: true, delay_dep_min: null, delay_arr_min: null, cancelled: true, platform: null, status_text: "Cancelled", fetched_at: "2026-12-12T13:00:00Z" },
      { service_key: "HGS|RYE|18:25", found: false, delay_dep_min: null, delay_arr_min: null, cancelled: false, platform: null, status_text: "Not found", fetched_at: "2026-12-12T18:00:00Z" },
    ];
    const b = planFromDb(rows);
    const legs = b.plan.connections.map((c) => (c.kind === "train" ? c.train : null));
    expect(legs[1]).toMatchObject({ expectedDep: 631, platform: "3" }); // on time
    expect(legs[2]).toMatchObject({ expectedDep: 701 + 8, expectedArr: 746 + 6, platform: "2" });
    expect(legs[3]).toMatchObject({ cancelled: true });
    expect(legs[6]?.expectedDep).toBeUndefined(); // not found → stays "Planned"

    const s = computeSchedule(b.plan);
    // 6 min late into St Leonards → arrive the pub 12:37 instead of 12:31
    expect(formatHHMM(s.nodes[3].arrive)).toBe("12:37");
    expect(s.warnings.some((w) => w.code === "TRAIN_CANCELLED")).toBe(true);
  });
});

describe("changed trains", () => {
  it("uses the new train, remembers the original, and drops joining stations", () => {
    const rows = dbRows();
    rows.connections[0] = { ...rows.connections[0], id: "c0", scheduled_dep: "09:00:00", scheduled_arr: "09:36:00", original_dep: "08:30:00", original_arr: "09:06:00" };
    const b = planFromDb(rows);
    const first = b.plan.connections[0];
    expect(first.kind === "train" && first.train).toMatchObject({ scheduledDep: 540, originalDep: 510, originalArr: 546, connectionId: "c0" });
    expect(first.kind === "train" && first.alsoBoardAt).toEqual([]);
    // Arrive Tonbridge 09:36 + 7 min walk → pub at 09:43.
    expect(formatHHMM(computeSchedule(b.plan).nodes[1].arrive)).toBe("09:43");
  });
});

describe("joining stations", () => {
  const withLive = (calling: NonNullable<TourData["live"]>[number]["calling_points"], cancelled = false) => {
    const rows = dbRows();
    rows.connections[0].also_board_at = [
      { crs: "PLC", name: "Pluckley", dep: "08:37" },
      { crs: "MRN", name: "Marden", dep: "08:53" },
    ];
    rows.live = [
      { service_key: "AFK|TON|08:30", found: true, delay_dep_min: 6, delay_arr_min: 7, cancelled, platform: "5", status_text: "08:36", fetched_at: "x", calling_points: calling },
    ];
    const first = planFromDb(rows).plan.connections[0];
    return first.kind === "train" ? first.alsoBoardAt! : [];
  };

  it("shows planned times only before there's live data", () => {
    const rows = dbRows();
    rows.connections[0].also_board_at = [{ crs: "PLC", name: "Pluckley", dep: "08:37" }];
    const first = planFromDb(rows).plan.connections[0];
    expect(first.kind === "train" && first.alsoBoardAt![0]).toEqual({ crs: "PLC", name: "Pluckley", dep: 517 });
  });

  it("adds the live expected time for each joining station", () => {
    const [plc, mrn] = withLive([
      { crs: "PLC", st: "08:37", et: "08:43", at: null },
      { crs: "MRN", st: "08:53", et: "On time", at: null },
    ]);
    expect(plc).toMatchObject({ dep: 517, expectedDep: 523, liveStatus: "08:43" });
    expect(mrn).toMatchObject({ dep: 533, expectedDep: 533, liveStatus: "On time" });
  });

  it("flags a cancelled train or a skipped stop", () => {
    expect(withLive([], true)[0]).toMatchObject({ cancelledHere: true });
    expect(withLive([{ crs: "PLC", st: "08:37", et: "Cancelled", at: null, cancelled: true }])[0]).toMatchObject({ cancelledHere: true });
  });
});
