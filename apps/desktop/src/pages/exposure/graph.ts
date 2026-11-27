// Pure builder for the Exposure Map: AI agent → project → session → secret fingerprint.
// Works on masked findings only. The number of nodes is hard-capped so the force layout can
// never freeze the window, however large the history is.

import { groupBySecret, SEV_RANK, type SecretGroup } from "../../lib/findings";
import { projectName } from "../../lib/format";
import type { Finding, Severity } from "../../lib/types";
import { clean, clip } from "../overview/chartkit";

export type NodeKind = "agent" | "project" | "session" | "secret";

export interface GraphNode {
  /** Unique id: `<kind>:<raw>`. */
  id: string;
  kind: NodeKind;
  /** Agent id, project path, session id or fingerprint ("" for the placeholder project nodes). */
  raw: string;
  /** Display label (already cleaned of control characters). Never contains a secret value. */
  label: string;
  /** Highest risk level / score among the findings behind this node. */
  level: Severity;
  score: number;
  /** Number of findings (occurrences) behind this node. */
  occurrences: number;
  /** Placeholder project nodes: findings without a project, or the collapsed remainder. */
  placeholder?: "none" | "other";
  /** Secret nodes only. */
  secret?: {
    findingId: string;
    ruleName: string;
    masked: string;
    agents: number;
    projects: number;
    sessions: number;
    /** Same credential seen in more than one session, project or agent. */
    reused: boolean;
    first: string | null;
    last: string | null;
  };
}

export interface GraphLink {
  source: string;
  target: string;
  /** Findings that travel along this edge. */
  weight: number;
}

export interface GraphFilter {
  /** Risk levels to include (empty / undefined = all). */
  levels?: Severity[];
  agent?: string;
  project?: string;
  /** Only findings with a timestamp at or after this instant (ms since epoch). */
  sinceMs?: number;
  /** Only credentials seen in more than one session, project or agent. */
  reusedOnly?: boolean;
}

export interface GraphLimits {
  maxSecrets: number;
  maxSessions: number;
  maxProjects: number;
}

export const DEFAULT_LIMITS: GraphLimits = { maxSecrets: 150, maxSessions: 200, maxProjects: 60 };

export interface ReuseStats {
  /** Unique secrets (after filters) seen in more than one session / project / agent. */
  sessions: number;
  projects: number;
  agents: number;
  any: number;
}

export interface ExposureGraph {
  nodes: GraphNode[];
  links: GraphLink[];
  byId: Map<string, GraphNode>;
  neighbors: Map<string, string[]>;
  /** Totals after filtering, before the node cap. */
  totals: { findings: number; secrets: number; sessions: number; projects: number };
  shown: { secrets: number; sessions: number; projects: number };
  reuse: ReuseStats;
  /** Reused credentials among the shown secrets, most widely spread first. */
  reused: GraphNode[];
}

export function isReused(g: SecretGroup): boolean {
  return g.sessions.size > 1 || g.projects.size > 1 || g.agents.size > 1;
}

export function applyFilter(findings: Finding[], f: GraphFilter): Finding[] {
  return findings.filter((x) => {
    if (f.agent && x.agent !== f.agent) return false;
    if (f.project && (x.project ?? "") !== f.project) return false;
    if (f.sinceMs !== undefined) {
      const t = x.timestamp ? Date.parse(x.timestamp) : Number.NaN;
      if (Number.isNaN(t) || t < f.sinceMs) return false;
    }
    return true;
  });
}

const NONE = "project:";
const OTHER = "project:\u0000other";

/** Keys of the `n` largest entries (ties broken by key for a stable result). */
function topKeys(m: Map<string, number>, n: number): Set<string> {
  return new Set(
    [...m.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, n)
      .map((e) => e[0]),
  );
}

function bump(m: Map<string, number>, k: string, by = 1) {
  m.set(k, (m.get(k) ?? 0) + by);
}

export function buildGraph(findings: Finding[], filter: GraphFilter = {}, limits: GraphLimits = DEFAULT_LIMITS): ExposureGraph {
  const scoped = applyFilter(findings, filter);
  let groups = groupBySecret(scoped);
  if (filter.levels?.length) {
    const levels = new Set(filter.levels);
    groups = groups.filter((g) => levels.has(g.top.risk.level));
  }
  const reuse: ReuseStats = { sessions: 0, projects: 0, agents: 0, any: 0 };
  for (const g of groups) {
    if (g.sessions.size > 1) reuse.sessions++;
    if (g.projects.size > 1) reuse.projects++;
    if (g.agents.size > 1) reuse.agents++;
    if (isReused(g)) reuse.any++;
  }
  if (filter.reusedOnly) groups = groups.filter(isReused);

  const allSessions = new Set<string>();
  const allProjects = new Set<string>();
  let totalFindings = 0;
  for (const g of groups) {
    totalFindings += g.occurrences.length;
    for (const s of g.sessions) allSessions.add(s);
    for (const p of g.projects) allProjects.add(p);
  }

  // Hard cap: highest risk first, then the most widely repeated.
  const shownGroups = [...groups]
    .sort((a, b) => b.top.risk.score - a.top.risk.score || b.occurrences.length - a.occurrences.length || a.fingerprint.localeCompare(b.fingerprint))
    .slice(0, Math.max(0, limits.maxSecrets));
  const visible = shownGroups.flatMap((g) => g.occurrences);

  const projectCounts = new Map<string, number>();
  const sessionSecrets = new Map<string, Set<string>>();
  for (const f of visible) {
    if (f.project) bump(projectCounts, f.project);
    if (f.session_id) {
      let s = sessionSecrets.get(f.session_id);
      if (!s) sessionSecrets.set(f.session_id, (s = new Set()));
      s.add(f.fingerprint);
    }
  }
  const keepProjects = topKeys(projectCounts, limits.maxProjects);
  // Sessions that connect several secrets tell the most; keep those first.
  const keepSessions = topKeys(new Map([...sessionSecrets].map(([k, v]) => [k, v.size])), limits.maxSessions);

  const byId = new Map<string, GraphNode>();
  const linkMap = new Map<string, GraphLink>();
  const touch = (id: string, make: () => GraphNode, f: Finding): GraphNode => {
    let n = byId.get(id);
    if (!n) byId.set(id, (n = make()));
    n.occurrences++;
    if (f.risk.score > n.score) n.score = f.risk.score;
    if (SEV_RANK[f.risk.level] > SEV_RANK[n.level]) n.level = f.risk.level;
    return n;
  };
  const link = (source: string, target: string) => {
    const key = `${source}\u0001${target}`;
    const l = linkMap.get(key);
    if (l) l.weight++;
    else linkMap.set(key, { source, target, weight: 1 });
  };
  const blank = { level: "info" as Severity, score: 0, occurrences: 0 };

  for (const g of shownGroups) {
    const top = g.top;
    const secretId = `secret:${g.fingerprint}`;
    byId.set(secretId, {
      id: secretId,
      kind: "secret",
      raw: g.fingerprint,
      label: clip(`${clean(top.rule_name)} · ${clean(top.masked)}`, 44),
      level: top.risk.level,
      score: top.risk.score,
      occurrences: g.occurrences.length,
      secret: {
        findingId: top.id,
        ruleName: clean(top.rule_name),
        masked: clean(top.masked),
        agents: g.agents.size,
        projects: g.projects.size,
        sessions: g.sessions.size,
        reused: isReused(g),
        first: g.first,
        last: g.last,
      },
    });
    for (const f of g.occurrences) {
      const agentId = `agent:${f.agent}`;
      touch(agentId, () => ({ ...blank, id: agentId, kind: "agent", raw: f.agent, label: clean(f.agent) }), f);

      let projectId: string;
      if (!f.project) {
        projectId = NONE;
        touch(projectId, () => ({ ...blank, id: NONE, kind: "project", raw: "", label: "", placeholder: "none" }), f);
      } else if (!keepProjects.has(f.project)) {
        projectId = OTHER;
        touch(projectId, () => ({ ...blank, id: OTHER, kind: "project", raw: "", label: "", placeholder: "other" }), f);
      } else {
        const p = f.project;
        projectId = `project:${p}`;
        touch(projectId, () => ({ ...blank, id: projectId, kind: "project", raw: p, label: clip(projectName(p), 32) }), f);
      }
      link(agentId, projectId);

      if (f.session_id && keepSessions.has(f.session_id)) {
        const sid = f.session_id;
        const sessionId = `session:${sid}`;
        touch(sessionId, () => ({ ...blank, id: sessionId, kind: "session", raw: sid, label: clip(sid, 9) }), f);
        link(projectId, sessionId);
        link(sessionId, secretId);
      } else {
        link(projectId, secretId);
      }
    }
  }

  const links = [...linkMap.values()];
  const neighborSets = new Map<string, Set<string>>();
  for (const l of links) {
    if (!neighborSets.has(l.source)) neighborSets.set(l.source, new Set());
    if (!neighborSets.has(l.target)) neighborSets.set(l.target, new Set());
    neighborSets.get(l.source)?.add(l.target);
    neighborSets.get(l.target)?.add(l.source);
  }
  const neighbors = new Map([...neighborSets].map(([k, v]) => [k, [...v]]));
  const nodes = [...byId.values()];
  const spread = (n: GraphNode) => (n.secret ? n.secret.agents * 100 + n.secret.projects * 10 + n.secret.sessions : 0);
  const reused = nodes.filter((n) => n.secret?.reused).sort((a, b) => spread(b) - spread(a) || b.score - a.score);

  return {
    nodes,
    links,
    byId,
    neighbors,
    totals: { findings: totalFindings, secrets: groups.length, sessions: allSessions.size, projects: allProjects.size },
    shown: {
      secrets: shownGroups.length,
      sessions: nodes.filter((n) => n.kind === "session").length,
      projects: nodes.filter((n) => n.kind === "project" && !n.placeholder).length,
    },
    reuse,
    reused,
  };
}

/** Node diameter in px: structural nodes are fixed-ish, secrets grow with log(occurrences). */
export function nodeSize(n: GraphNode): number {
  const grow = Math.log2(1 + n.occurrences);
  if (n.kind === "agent") return 34;
  if (n.kind === "project") return Math.min(30, 16 + grow * 2);
  if (n.kind === "session") return Math.min(18, 9 + grow * 1.5);
  return Math.min(40, 10 + grow * 5);
}

export interface FilterOptions {
  agents: string[];
  /** Project paths, most findings first (bounded). */
  projects: string[];
}

export function filterOptions(findings: Finding[], maxProjects = 200): FilterOptions {
  const agents = new Map<string, number>();
  const projects = new Map<string, number>();
  for (const f of findings) {
    bump(agents, f.agent);
    if (f.project) bump(projects, f.project);
  }
  const order = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map((e) => e[0]);
  return { agents: order(agents), projects: order(projects).slice(0, maxProjects) };
}
