import { describe, expect, it } from "vitest";
import type { Finding } from "../../lib/types";
import { finding } from "../overview/fixtures";
import { applyFilter, buildGraph, DEFAULT_LIMITS, filterOptions, nodeSize } from "./graph";

const base: Finding[] = [
  // "shared" travels across two agents, two projects and three sessions.
  finding({ id: "s1", fingerprint: "shared", level: "critical", score: 96, agent: "claude_code", project: "/work/alpha", session_id: "sess-1", timestamp: "2026-05-01T10:00:00Z" }),
  finding({ id: "s2", fingerprint: "shared", level: "critical", score: 90, agent: "claude_code", project: "/work/alpha", session_id: "sess-2", timestamp: "2026-05-02T10:00:00Z" }),
  finding({ id: "s3", fingerprint: "shared", level: "critical", score: 90, agent: "codex", project: "/work/beta", session_id: "sess-3", timestamp: "2026-05-03T10:00:00Z" }),
  finding({ id: "o1", fingerprint: "once", level: "low", score: 12, agent: "codex", project: "/work/beta", session_id: "sess-3", timestamp: "2026-01-01T10:00:00Z" }),
  finding({ id: "n1", fingerprint: "loose", level: "medium", score: 40, agent: "codex", project: undefined, session_id: undefined, timestamp: undefined }),
];

describe("buildGraph", () => {
  it("links agents → projects → sessions → secrets", () => {
    const g = buildGraph(base);
    const ids = g.nodes.map((n) => n.id).sort();
    expect(ids).toEqual(
      ["agent:claude_code", "agent:codex", "project:", "project:/work/alpha", "project:/work/beta", "secret:loose", "secret:once", "secret:shared", "session:sess-1", "session:sess-2", "session:sess-3"].sort(),
    );
    const has = (s: string, t: string) => g.links.some((l) => l.source === s && l.target === t);
    expect(has("agent:claude_code", "project:/work/alpha")).toBe(true);
    expect(has("project:/work/alpha", "session:sess-1")).toBe(true);
    expect(has("session:sess-1", "secret:shared")).toBe(true);
    // No session: the secret hangs directly under the "no project" placeholder.
    expect(has("agent:codex", "project:")).toBe(true);
    expect(has("project:", "secret:loose")).toBe(true);
    expect(g.byId.get("project:")?.placeholder).toBe("none");
    // Every link refers to an existing node.
    for (const l of g.links) expect(g.byId.has(l.source) && g.byId.has(l.target)).toBe(true);
    expect(g.links.find((l) => l.source === "agent:claude_code" && l.target === "project:/work/alpha")?.weight).toBe(2);
  });

  it("describes secrets by rule name and masked value only", () => {
    const g = buildGraph([finding({ fingerprint: "x", rule_name: "API <key>", masked: "ab****yz" })]);
    const node = g.byId.get("secret:x");
    expect(node?.label).toBe("API <key> · ab****yz");
    expect(node?.secret).toMatchObject({ ruleName: "API <key>", masked: "ab****yz", reused: false });
  });

  it("flags credentials reused across sessions, projects and agents", () => {
    const g = buildGraph(base);
    expect(g.reuse).toEqual({ sessions: 1, projects: 1, agents: 1, any: 1 });
    const shared = g.byId.get("secret:shared");
    expect(shared?.secret).toMatchObject({ reused: true, sessions: 3, projects: 2, agents: 2, findingId: "s1", first: "2026-05-01T10:00:00Z", last: "2026-05-03T10:00:00Z" });
    expect(shared?.occurrences).toBe(3);
    expect(g.reused.map((n) => n.id)).toEqual(["secret:shared"]);
    expect(buildGraph(base, { reusedOnly: true }).nodes.filter((n) => n.kind === "secret").map((n) => n.id)).toEqual(["secret:shared"]);
  });

  it("propagates the highest risk level to structure nodes", () => {
    const g = buildGraph(base);
    expect(g.byId.get("project:/work/beta")).toMatchObject({ level: "critical", score: 90, occurrences: 2 });
    expect(g.byId.get("session:sess-3")?.level).toBe("critical");
    expect(g.byId.get("project:")?.level).toBe("medium");
    expect(g.neighbors.get("session:sess-3")?.sort()).toEqual(["project:/work/beta", "secret:once", "secret:shared"]);
  });

  it("filters by risk level, agent, project and time", () => {
    expect(buildGraph(base, { levels: ["low"] }).nodes.filter((n) => n.kind === "secret").map((n) => n.id)).toEqual(["secret:once"]);
    expect(buildGraph(base, { agent: "claude_code" }).nodes.some((n) => n.id === "agent:codex")).toBe(false);
    expect(buildGraph(base, { project: "/work/beta" }).totals).toMatchObject({ findings: 2, secrets: 2 });
    const since = Date.parse("2026-05-02T00:00:00Z");
    // Findings without a timestamp are excluded once a period is chosen.
    expect(applyFilter(base, { sinceMs: since }).map((f) => f.id)).toEqual(["s2", "s3"]);
    expect(buildGraph(base, { levels: [] }).totals.secrets).toBe(3);
  });

  it("caps the number of secrets, keeping the highest risk", () => {
    const many: Finding[] = [];
    for (let i = 0; i < 1000; i++) many.push(finding({ fingerprint: `fp-${i}`, score: i % 100, level: "medium", project: `/p/${i % 300}`, session_id: `s-${i}` }));
    const g = buildGraph(many);
    const count = (k: string) => g.nodes.filter((n) => n.kind === k).length;
    expect(g.totals.secrets).toBe(1000);
    expect(g.shown.secrets).toBe(DEFAULT_LIMITS.maxSecrets);
    expect(count("secret")).toBe(150);
    expect(Math.min(...g.nodes.filter((n) => n.kind === "secret").map((n) => n.score))).toBeGreaterThanOrEqual(85);
    expect(count("session")).toBeLessThanOrEqual(DEFAULT_LIMITS.maxSessions);
    // Kept projects + at most the two placeholders.
    expect(count("project")).toBeLessThanOrEqual(DEFAULT_LIMITS.maxProjects + 2);
    expect(g.nodes.length).toBeLessThanOrEqual(150 + 200 + 62 + 3);
  });

  it("collapses surplus projects and sessions instead of dropping findings", () => {
    const fs = [
      finding({ fingerprint: "a", project: "/p/big", session_id: "s1" }),
      finding({ fingerprint: "b", project: "/p/big", session_id: "s1" }),
      finding({ fingerprint: "c", project: "/p/small", session_id: "s2" }),
    ];
    const g = buildGraph(fs, {}, { maxSecrets: 10, maxSessions: 1, maxProjects: 1 });
    expect(g.byId.get("project:\u0000other")?.placeholder).toBe("other");
    expect(g.byId.has("project:/p/small")).toBe(false);
    expect(g.byId.has("session:s2")).toBe(false);
    expect(g.links.some((l) => l.source === "project:\u0000other" && l.target === "secret:c")).toBe(true);
    expect(g.shown).toEqual({ secrets: 3, sessions: 1, projects: 1 });
    expect(g.totals).toMatchObject({ sessions: 2, projects: 2 });
  });

  it("handles an empty input", () => {
    const g = buildGraph([]);
    expect(g.nodes).toEqual([]);
    expect(g.links).toEqual([]);
    expect(g.totals).toEqual({ findings: 0, secrets: 0, sessions: 0, projects: 0 });
  });
});

describe("helpers", () => {
  it("sizes secrets by occurrences within bounds", () => {
    const g = buildGraph(base);
    const shared = g.byId.get("secret:shared");
    const once = g.byId.get("secret:once");
    if (!shared || !once) throw new Error("missing nodes");
    expect(nodeSize(shared)).toBeGreaterThan(nodeSize(once));
    expect(nodeSize({ ...shared, occurrences: 1_000_000 })).toBeLessThanOrEqual(40);
  });

  it("lists filter options by number of findings", () => {
    const o = filterOptions(base);
    expect(o.agents).toEqual(["codex", "claude_code"]);
    expect(o.projects).toEqual(["/work/alpha", "/work/beta"]);
    expect(filterOptions(base, 1).projects).toHaveLength(1);
  });
});
