import { describe, expect, it } from "vitest";
import type { RunInfo, ScanIssue } from "../../lib/types";
import { groupIssues, isKnownKind, perfSeries, throughput } from "./helpers";

function run(id: number, bytes: number, duration_ms: number, mode = "full"): RunInfo {
  return {
    id,
    started_at: "",
    finished_at: "",
    mode,
    files_scanned: 1,
    files_unchanged: 0,
    bytes,
    findings: 0,
    duration_ms,
    cancelled: false,
    rules_version: "x",
    summary: { total: 0, unique_fingerprints: 0, by_severity: {}, by_category: {}, by_agent: {}, by_origin: {}, by_project: {}, files_with_findings: 0, sessions_with_findings: 0, privacy_findings: 0, posture_score: 100 },
  };
}

describe("scan throughput", () => {
  it("computes MB/s", () => {
    expect(throughput({ bytes: 10 * 1024 * 1024, duration_ms: 2000 })).toBe(5);
  });

  it("is 0 when there is nothing to divide", () => {
    expect(throughput({ bytes: 0, duration_ms: 100 })).toBe(0);
    expect(throughput({ bytes: 100, duration_ms: 0 })).toBe(0);
  });

  it("orders the series chronologically and keeps the newest runs", () => {
    const series = perfSeries([run(3, 3 * 1048576, 1000), run(1, 1048576, 1000), run(2, 2 * 1048576, 1000, "quick")], 2);
    expect(series.map((p) => p.id)).toEqual([2, 3]);
    expect(series.map((p) => p.mbps)).toEqual([2, 3]);
    expect(series[0]?.mode).toBe("quick");
  });
});

describe("issue grouping", () => {
  const issue = (kind: ScanIssue["kind"], path: string): ScanIssue => ({ kind, path, message: "" });

  it("groups by kind in display order", () => {
    const groups = groupIssues([issue("skipped", "a"), issue("malformed_record", "b"), issue("unreadable", "c"), issue("skipped", "d")]);
    expect(groups.map((g) => [g.kind, g.issues.length])).toEqual([
      ["unreadable", 1],
      ["malformed_record", 1],
      ["skipped", 2],
    ]);
  });

  it("keeps unknown kinds at the end", () => {
    const groups = groupIssues([issue("future_kind" as ScanIssue["kind"], "a"), issue("oversized", "b")]);
    expect(groups.map((g) => g.kind)).toEqual(["oversized", "future_kind"]);
    expect(isKnownKind("future_kind")).toBe(false);
    expect(isKnownKind("partial_record")).toBe(true);
  });

  it("returns nothing for a clean scan", () => {
    expect(groupIssues([])).toEqual([]);
  });
});
