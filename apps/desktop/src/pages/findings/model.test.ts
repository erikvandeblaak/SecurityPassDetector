import { describe, expect, it } from "vitest";
import type { RemediationStatus } from "../../lib/types";
import { buildRows, chunk, cleanFilter, facets, matchesExtra, selectedProjects, selectedRules, sortRows, withProjects, withRules, SORT_IDS, type RowContext } from "./model";
import { makeFinding } from "./testFixtures";

const ctx = (over: Partial<RowContext> = {}): RowContext => ({ seen: {}, statuses: new Map(), counts: new Map(), ...over });

describe("buildRows", () => {
  const a1 = makeFinding({ id: "a1", fingerprint: "A", risk: { score: 40, level: "medium", factors: [] } });
  const a2 = makeFinding({ id: "a2", fingerprint: "A", risk: { score: 90, level: "critical", factors: [] } });
  const b1 = makeFinding({ id: "b1", fingerprint: "B" });
  const context = ctx({
    seen: { A: ["2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"] },
    statuses: new Map<string, RemediationStatus>([["A", "rotated"]]),
    counts: new Map([
      ["A", 2],
      ["B", 1],
    ]),
  });

  it("keeps every occurrence in 'all' mode, with per-secret counts and seen dates", () => {
    const rows = buildRows([a1, a2, b1], "all", context);
    expect(rows.map((r) => r.id)).toEqual(["a1", "a2", "b1"]);
    expect(rows[0]).toMatchObject({ occurrences: 2, firstSeen: "2026-01-01T00:00:00Z", lastSeen: "2026-02-01T00:00:00Z", status: "rotated" });
    expect(rows[2]).toMatchObject({ occurrences: 1, firstSeen: null, lastSeen: null, status: "new" });
  });

  it("collapses to one row per fingerprint and represents it by the highest-risk occurrence", () => {
    const rows = buildRows([a1, a2, b1], "unique", context);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: "a2", fingerprint: "A", occurrences: 2 });
  });
});

describe("sortRows", () => {
  const rows = buildRows(
    [
      makeFinding({ id: "1", fingerprint: "x", severity: "low", rule_name: "beta 10", project: "/w/zeta", risk: { score: 10, level: "low", factors: [] } }),
      makeFinding({ id: "2", fingerprint: "y", severity: "critical", rule_name: "Alpha", project: "/w/alpha", risk: { score: 95, level: "critical", factors: [] } }),
      makeFinding({ id: "3", fingerprint: "z", severity: "medium", rule_name: "beta 9", project: undefined, risk: { score: 50, level: "medium", factors: [] } }),
    ],
    "all",
    ctx({ statuses: new Map<string, RemediationStatus>([["x", "resolved"]]), counts: new Map([["z", 7]]), seen: { y: ["2026-01-01T00:00:00Z", "2026-03-01T00:00:00Z"] } }),
  );
  const ids = (id: (typeof SORT_IDS)[number], desc: boolean) => sortRows(rows, { id, desc }).map((r) => r.id);

  it("sorts by severity rank, not alphabetically", () => {
    expect(ids("severity", true)).toEqual(["2", "3", "1"]);
    expect(ids("severity", false)).toEqual(["1", "3", "2"]);
  });

  it("sorts text naturally and case-insensitively", () => {
    expect(ids("rule", false)).toEqual(["2", "3", "1"]);
  });

  it("sorts by project name, occurrences, status order and dates", () => {
    expect(ids("project", false)).toEqual(["3", "2", "1"]);
    expect(ids("occurrences", true)[0]).toBe("3");
    expect(ids("status", true)[0]).toBe("1");
    expect(ids("lastSeen", true)[0]).toBe("2");
  });

  it("breaks ties by risk, highest first, and does not mutate its input", () => {
    const before = rows.map((r) => r.id);
    expect(ids("agent", false)).toEqual(["2", "3", "1"]);
    expect(rows.map((r) => r.id)).toEqual(before);
  });

  it("has a comparator for every sortable column", () => {
    for (const id of SORT_IDS) expect(() => sortRows(rows, { id, desc: false })).not.toThrow();
  });
});

describe("page-local filters", () => {
  const f = makeFinding({ exposure: "tool_output_exposure", project: "/w/a", rule_id: "r1" });

  it("matchesExtra applies exposure, projects and rules", () => {
    expect(matchesExtra(f, {})).toBe(true);
    expect(matchesExtra(f, { exposure: ["tool_output_exposure"], projects: ["/w/a", "/w/b"], rules: ["r1"] })).toBe(true);
    expect(matchesExtra(f, { exposure: ["unknown"] })).toBe(false);
    expect(matchesExtra(f, { projects: ["/w/b"] })).toBe(false);
    expect(matchesExtra(f, { rules: ["r2"] })).toBe(false);
  });

  it("cleanFilter drops empty values", () => {
    expect(cleanFilter({ search: "", severity: [], project: undefined, agent: ["codex"], privacy: false })).toEqual({ agent: ["codex"], privacy: false });
  });

  it("keeps a single project in the global filter and several page-locally", () => {
    const one = withProjects({ filter: { severity: ["high"] }, extra: {} }, ["/w/a"]);
    expect(one).toEqual({ filter: { severity: ["high"], project: "/w/a" }, extra: {} });
    const two = withProjects(one, ["/w/a", "/w/b"]);
    expect(two).toEqual({ filter: { severity: ["high"] }, extra: { projects: ["/w/a", "/w/b"] } });
    expect(selectedProjects(one)).toEqual(["/w/a"]);
    expect(selectedProjects(two)).toEqual(["/w/a", "/w/b"]);
    expect(withProjects(two, [])).toEqual({ filter: { severity: ["high"] }, extra: {} });
  });

  it("does the same for rules", () => {
    const two = withRules({ filter: { ruleId: "r1" }, extra: {} }, ["r1", "r2"]);
    expect(two).toEqual({ filter: {}, extra: { rules: ["r1", "r2"] } });
    expect(selectedRules(two)).toEqual(["r1", "r2"]);
    expect(selectedRules({ filter: { ruleId: "r1" }, extra: {} })).toEqual(["r1"]);
  });
});

describe("facets / chunk", () => {
  it("counts occurrences per value", () => {
    const list = [
      makeFinding({ fingerprint: "A", severity: "high", rule_id: "r1", rule_name: "Rule one", project: "/w/a" }),
      makeFinding({ fingerprint: "A", severity: "high", rule_id: "r1", rule_name: "Rule one", project: undefined }),
      makeFinding({ fingerprint: "B", severity: "low", rule_id: "r2", rule_name: "Rule two", project: "/w/a" }),
    ];
    const out = facets(list, new Map<string, RemediationStatus>([["A", "confirmed"]]));
    expect(out.severity.get("high")).toBe(2);
    expect(out.status.get("confirmed")).toBe(2);
    expect(out.status.get("new")).toBe(1);
    expect(out.project.get("/w/a")).toBe(2);
    expect(out.rule.get("r1")).toEqual({ name: "Rule one", count: 2 });
  });

  it("chunks lists", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 3)).toEqual([]);
  });
});
