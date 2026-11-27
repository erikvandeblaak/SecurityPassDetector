import { describe, expect, it } from "vitest";
import { groupBySecret, statusMap } from "../../lib/findings";
import type { Snapshot, StatusEntry } from "../../lib/types";
import { clean, clip, esc, tipRow } from "./chartkit";
import {
  buildTimeline,
  confidenceDistribution,
  dayKey,
  openHighRisk,
  pickGranularity,
  postureRating,
  remediationProgress,
  repeatedExposures,
  runHistory,
  severityCounts,
  topEntries,
} from "./data";
import { finding, run, summary } from "./fixtures";

function status(fingerprint: string, s: StatusEntry["status"], updated_at = "2026-01-01T00:00:00Z"): StatusEntry {
  return { fingerprint, status: s, note: "", updated_at };
}

function snap(statuses: StatusEntry[]): Snapshot {
  return { findings: [], suppressed: 0, summary: summary(), last_run: null, issues: [], statuses, seen: {}, runs: [], demo: false };
}

describe("chartkit", () => {
  it("escapes markup so tooltips cannot inject HTML", () => {
    expect(esc(`<img src=x onerror="a('b')">&\``)).toBe("&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;&#96;");
    expect(tipRow(undefined, "<b>x</b>", 3)).not.toContain("<b>x</b>");
  });

  it("removes control and bidi characters", () => {
    expect(clean("a\u0000b‮c\n")).toBe("a b c");
  });

  it("clips long labels", () => {
    expect(clip("abcdefghij", 5)).toBe("abcd…");
    expect(clip("abc", 5)).toBe("abc");
  });
});

describe("counts", () => {
  it("counts findings per severity", () => {
    const c = severityCounts([finding({ severity: "critical" }), finding({ severity: "critical" }), finding({ severity: "low" })]);
    expect(c).toEqual({ critical: 2, high: 0, medium: 0, low: 1, info: 0 });
  });

  it("returns the top entries and the remainder", () => {
    const r = topEntries(new Map([["a", 1], ["b", 5], ["c", 3], ["d", 1]]), 2);
    expect(r.top).toEqual([{ key: "b", count: 5 }, { key: "c", count: 3 }]);
    expect(r.rest).toBe(2);
    expect(r.restKeys).toBe(2);
  });

  it("counts confidence levels", () => {
    const d = confidenceDistribution([finding({ confidence_level: "very_high" }), finding({ confidence_level: "low" }), finding({ confidence_level: "low" })]);
    expect(d).toEqual({ very_high: 1, high: 0, medium: 0, low: 2 });
  });

  it("rates the posture score", () => {
    expect([100, 85, 84, 60, 59, 35, 34, 0].map(postureRating)).toEqual(["strong", "strong", "moderate", "moderate", "weak", "weak", "critical", "critical"]);
  });
});

describe("timeline", () => {
  it("validates timestamps", () => {
    expect(dayKey("2026-03-04T10:00:00Z")).toBe("2026-03-04");
    expect(dayKey("2026-02-31T10:00:00Z")).toBeNull();
    expect(dayKey("not a date")).toBeNull();
    expect(dayKey(undefined)).toBeNull();
  });

  it("picks a granularity that fits the covered period", () => {
    expect(pickGranularity("2026-01-01", "2026-02-15")).toBe("day");
    expect(pickGranularity("2026-01-01", "2026-09-01")).toBe("week");
    expect(pickGranularity("2024-01-01", "2026-09-01")).toBe("month");
  });

  it("buckets per day, fills gaps and counts per severity", () => {
    const t = buildTimeline([
      finding({ timestamp: "2026-03-01T08:00:00Z", severity: "critical" }),
      finding({ timestamp: "2026-03-01T23:59:59Z", severity: "low" }),
      finding({ timestamp: "2026-03-04T00:00:00Z", severity: "critical" }),
      finding({ timestamp: undefined }),
      finding({ timestamp: "garbage" }),
    ]);
    expect(t.granularity).toBe("day");
    expect(t.undated).toBe(2);
    expect(t.buckets.map((b) => b.key)).toEqual(["2026-03-01", "2026-03-02", "2026-03-03", "2026-03-04"]);
    expect(t.buckets[0]?.counts.critical).toBe(1);
    expect(t.buckets[0]?.counts.low).toBe(1);
    expect(t.buckets[1]?.total).toBe(0);
    expect(t.buckets[3]).toMatchObject({ from: "2026-03-04", to: "2026-03-04", total: 1 });
  });

  it("buckets per week starting on Monday", () => {
    const t = buildTimeline([finding({ timestamp: "2026-01-01T00:00:00Z" }), finding({ timestamp: "2026-04-15T00:00:00Z" })]);
    expect(t.granularity).toBe("week");
    // 2026-01-01 is a Thursday; its week starts on Monday 2025-12-29.
    expect(t.buckets[0]).toMatchObject({ key: "2025-12-29", from: "2025-12-29", to: "2026-01-04", total: 1 });
    expect(t.buckets.at(-1)).toMatchObject({ from: "2026-04-13", to: "2026-04-19", total: 1 });
    expect(t.buckets.length).toBe(16);
  });

  it("buckets per month with correct month ends", () => {
    const t = buildTimeline([finding({ timestamp: "2024-02-10T00:00:00Z" }), finding({ timestamp: "2026-01-31T00:00:00Z" })]);
    expect(t.granularity).toBe("month");
    expect(t.buckets[0]).toMatchObject({ key: "2024-02", from: "2024-02-01", to: "2024-02-29" });
    expect(t.buckets.at(-1)).toMatchObject({ key: "2026-01", to: "2026-01-31", total: 1 });
    expect(t.buckets.length).toBe(24);
  });

  it("never fills more than maxFill buckets", () => {
    const t = buildTimeline([finding({ timestamp: "2026-01-01T00:00:00Z" }), finding({ timestamp: "2026-02-20T00:00:00Z" })], 5);
    expect(t.buckets.length).toBeLessThanOrEqual(7);
    expect(t.buckets.reduce((s, b) => s + b.total, 0)).toBe(2);
  });

  it("returns no buckets without dated findings", () => {
    expect(buildTimeline([finding()])).toEqual({ granularity: "day", buckets: [], undated: 1 });
  });
});

describe("scan history", () => {
  const runs = [run(3, "2026-03-03T00:00:00Z", 7), run(1, "2026-03-01T00:00:00Z", 4), run(2, "2026-03-02T00:00:00Z", 1, { mode: "quick" })];

  it("attributes new and closed secrets to the scan period they fall in", () => {
    const seen: Record<string, [string, string]> = {
      a: ["2026-03-01T00:00:05Z", "2026-03-03T00:00:00Z"],
      b: ["2026-03-01T12:00:00Z", "2026-03-01T12:00:00Z"],
      c: ["2026-03-03T00:00:01Z", "2026-03-03T00:00:01Z"],
      old: ["2025-01-01T00:00:00Z", "2025-01-01T00:00:00Z"],
      bad: ["nope", "nope"],
    };
    const statuses = [status("a", "rotated", "2026-03-02T10:00:00Z"), status("b", "investigating", "2026-03-02T10:00:00Z"), status("c", "resolved", "2020-01-01T00:00:00Z")];
    const h = runHistory(runs, seen, statuses);
    expect(h.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(h.map((p) => p.newSecrets)).toEqual([3, 0, 1]);
    expect(h.map((p) => p.closed)).toEqual([0, 1, 0]);
    expect(h.map((p) => p.findings)).toEqual([4, 1, 7]);
    expect(h[1]?.mode).toBe("quick");
  });

  it("keeps only the most recent runs", () => {
    expect(runHistory(runs, {}, [], 2).map((p) => p.id)).toEqual([2, 3]);
    expect(runHistory([], {}, [])).toEqual([]);
  });
});

describe("unique secrets", () => {
  const findings = [
    finding({ fingerprint: "a", level: "critical", score: 95 }),
    finding({ fingerprint: "a", level: "critical", score: 90 }),
    finding({ fingerprint: "a", level: "critical", score: 90 }),
    finding({ fingerprint: "b", level: "high", score: 70 }),
    finding({ fingerprint: "b", level: "high", score: 70 }),
    finding({ fingerprint: "c", level: "low", score: 10 }),
    finding({ fingerprint: "d", level: "high", score: 65 }),
  ];
  const groups = groupBySecret(findings);
  const statuses = statusMap(snap([status("b", "rotated"), status("d", "investigating")]));

  it("lists open high-risk secrets only", () => {
    expect(openHighRisk(groups, statuses).map((g) => g.fingerprint)).toEqual(["a", "d"]);
  });

  it("summarises remediation progress per unique secret", () => {
    const p = remediationProgress(groups, statuses);
    expect(p.total).toBe(4);
    expect(p.closed).toBe(1);
    expect(p.byStatus.new).toBe(2);
    expect(p.byStatus.rotated).toBe(1);
    expect(p.byStatus.investigating).toBe(1);
  });

  it("ranks repeated exposures by occurrences", () => {
    expect(repeatedExposures(groups, 5).map((g) => [g.fingerprint, g.occurrences.length])).toEqual([["a", 3], ["b", 2]]);
    expect(repeatedExposures(groups, 1)).toHaveLength(1);
  });
});
