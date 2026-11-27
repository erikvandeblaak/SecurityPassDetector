import { describe, expect, it } from "vitest";
import { makeFinding } from "../findings/testFixtures";
import { aggregateProjects, aggregateSessions, compareText, shortId, sortedBy } from "./aggregate";

const findings = [
  makeFinding({ fingerprint: "A", project: "/w/alpha", agent: "claude_code", severity: "medium", session_id: "s1", timestamp: "2026-01-02T00:00:00Z", risk: { score: 40, level: "medium", factors: [] } }),
  makeFinding({ fingerprint: "A", project: "/w/alpha", agent: "codex", severity: "critical", session_id: "s2", timestamp: "2026-01-05T00:00:00Z", risk: { score: 90, level: "critical", factors: [] } }),
  makeFinding({ fingerprint: "B", project: "/w/alpha", agent: "claude_code", severity: "low", session_id: "s1", timestamp: "2026-01-01T00:00:00Z", risk: { score: 55, level: "medium", factors: [] } }),
  makeFinding({ fingerprint: "C", project: undefined, agent: "codex", severity: "high", session_id: undefined, timestamp: undefined }),
  makeFinding({ fingerprint: "D", project: "/w/beta", agent: "codex", severity: "info", session_id: "s1", timestamp: "2026-01-09T00:00:00Z", risk: { score: 5, level: "info", factors: [] } }),
];

describe("aggregateProjects", () => {
  it("groups by project path with counts, agents, highest severity and last seen", () => {
    const rows = aggregateProjects(findings);
    expect(rows.map((r) => r.project)).toEqual(["/w/alpha", "", "/w/beta"]);
    expect(rows[0]).toEqual({ project: "/w/alpha", agents: ["claude_code", "codex"], findings: 3, unique: 2, highest: "critical", lastSeen: "2026-01-05T00:00:00Z" });
    expect(rows[1]).toMatchObject({ project: "", findings: 1, lastSeen: null });
  });
});

describe("aggregateSessions", () => {
  it("groups by agent + session id and skips findings without a session", () => {
    const rows = aggregateSessions(findings);
    expect(rows.map((r) => `${r.agent}:${r.sessionId}`)).toEqual(["codex:s2", "claude_code:s1", "codex:s1"]);
    expect(rows[1]).toMatchObject({ findings: 2, highestRisk: 55, level: "medium", project: "/w/alpha", first: "2026-01-01T00:00:00Z", last: "2026-01-02T00:00:00Z" });
  });

  it("exposes metadata only", () => {
    expect(JSON.stringify([aggregateSessions(findings), aggregateProjects(findings)])).not.toContain("masked");
  });
});

describe("helpers", () => {
  it("sorts stably in both directions without mutating", () => {
    const rows = [
      { n: 2, id: "a" },
      { n: 1, id: "b" },
      { n: 2, id: "c" },
    ];
    expect(sortedBy(rows, (a, b) => a.n - b.n, false).map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(sortedBy(rows, (a, b) => a.n - b.n, true).map((r) => r.id)).toEqual(["a", "c", "b"]);
    expect(rows.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("shortens long ids and compares text naturally", () => {
    expect(shortId("0123456789abcdef0123")).toBe("01234567…0123");
    expect(shortId("short")).toBe("short");
    expect(compareText("item 9", "item 10")).toBeLessThan(0);
    expect(compareText(null, "a")).toBeLessThan(0);
  });
});
