import { describe, expect, it } from "vitest";
import { groupBySecret } from "../../lib/findings";
import { STATUSES, type RemediationStatus } from "../../lib/types";
import { makeFinding } from "../findings/testFixtures";
import { LANES, buildLanes, groupByNote, laneOf, progress } from "./lanes";

describe("lanes", () => {
  it("assigns every status to exactly one lane", () => {
    for (const s of STATUSES) expect(LANES.filter((l) => l.statuses.includes(s))).toHaveLength(1);
    expect(laneOf("revoked")).toBe("done");
    expect(laneOf("accepted_risk")).toBe("dismissed");
    expect(laneOf("new")).toBe("new");
  });

  const groups = groupBySecret([
    makeFinding({ fingerprint: "A", severity: "critical", risk: { score: 95, level: "critical", factors: [] } }),
    makeFinding({ fingerprint: "A", severity: "critical", risk: { score: 60, level: "high", factors: [] } }),
    makeFinding({ fingerprint: "B", severity: "high", risk: { score: 70, level: "high", factors: [] } }),
    makeFinding({ fingerprint: "C", severity: "high", risk: { score: 65, level: "high", factors: [] } }),
    makeFinding({ fingerprint: "D", severity: "low", risk: { score: 10, level: "low", factors: [] } }),
  ]);
  const statuses = new Map<string, RemediationStatus>([
    ["B", "rotated"],
    ["C", "rotation_required"],
    ["D", "false_positive"],
  ]);

  it("distributes unique secrets over the lanes, highest risk first", () => {
    const lanes = buildLanes(groups, statuses);
    expect(lanes.new.map((i) => i.group.fingerprint)).toEqual(["A"]);
    expect(lanes.new[0]?.group.occurrences).toHaveLength(2);
    expect(lanes.rotation_required.map((i) => i.group.fingerprint)).toEqual(["C"]);
    expect(lanes.done[0]).toMatchObject({ status: "rotated" });
    expect(lanes.dismissed[0]).toMatchObject({ status: "false_positive" });
    expect(lanes.investigating).toEqual([]);
  });

  it("computes open vs handled, overall and per severity", () => {
    const p = progress(groups, statuses);
    expect(p).toMatchObject({ total: 4, open: 2, handled: 2, percent: 50 });
    expect(p.bySeverity.critical).toEqual({ total: 1, open: 1 });
    expect(p.bySeverity.high).toEqual({ total: 2, open: 1 });
    expect(p.bySeverity.low).toEqual({ total: 1, open: 0 });
    expect(progress([], new Map()).percent).toBe(0);
  });

  it("groups fingerprints by their existing note", () => {
    const notes = new Map([
      ["A", "ticket 12"],
      ["C", "ticket 12"],
    ]);
    expect([...groupByNote(["A", "B", "C"], notes)]).toEqual([
      ["ticket 12", ["A", "C"]],
      ["", ["B"]],
    ]);
  });
});
