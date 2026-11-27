import { describe, expect, it } from "vitest";
import { addRailLinks, keepLocalLinks, railPath } from "./rail";

describe("rail links from the timetable", () => {
  it("drops express jumps that skip stations on the same line", () => {
    // Stopping trains: AFK–PLC–HCN; a fast one: AFK–HCN.
    const kept = keepLocalLinks([
      { a: "AFK", b: "PLC" },
      { a: "HCN", b: "PLC" },
      { a: "AFK", b: "HCN" },
    ]);
    expect(kept.map((l) => `${l.a}-${l.b}`).sort()).toEqual(["AFK-PLC", "HCN-PLC"]);
  });

  it("routes along new lines once their links are added", () => {
    // Thanet: Ramsgate – Dumpton Park – Broadstairs (not hand-drawn).
    expect(railPath("RAM", "BSR")).toBeNull();
    addRailLinks([
      { a: "DMP", b: "RAM" },
      { a: "BSR", b: "DMP" },
    ]);
    expect(railPath("RAM", "BSR")).toEqual(["RAM", "DMP", "BSR"]);
  });
});
