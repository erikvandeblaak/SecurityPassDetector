// Pure aggregations for the Projects & Sessions page. Only safe metadata is derived here
// (paths, ids, counts, timestamps) — never masked values.

import { SEV_RANK } from "../../lib/findings";
import type { AgentId, Finding, Severity } from "../../lib/types";

export interface ProjectRow {
  /** Full project path as reported by the agent ("" = findings without a project). */
  project: string;
  agents: AgentId[];
  findings: number;
  unique: number;
  highest: Severity;
  lastSeen: string | null;
}

export interface SessionRow {
  key: string;
  sessionId: string;
  agent: AgentId;
  project: string | null;
  findings: number;
  highestRisk: number;
  level: Severity;
  first: string | null;
  last: string | null;
}

const earlier = (a: string | null, b: string | undefined) => (b && (!a || b < a) ? b : a);
const later = (a: string | null, b: string | undefined) => (b && (!a || b > a) ? b : a);

/** One row per project path, most findings first. */
export function aggregateProjects(findings: Finding[]): ProjectRow[] {
  const m = new Map<string, { row: ProjectRow; agents: Set<AgentId>; fps: Set<string> }>();
  for (const f of findings) {
    const key = f.project ?? "";
    let e = m.get(key);
    if (!e) {
      e = { row: { project: key, agents: [], findings: 0, unique: 0, highest: f.severity, lastSeen: null }, agents: new Set(), fps: new Set() };
      m.set(key, e);
    }
    e.row.findings++;
    e.agents.add(f.agent);
    e.fps.add(f.fingerprint);
    if (SEV_RANK[f.severity] > SEV_RANK[e.row.highest]) e.row.highest = f.severity;
    e.row.lastSeen = later(e.row.lastSeen, f.timestamp);
  }
  return [...m.values()]
    .map((e) => ({ ...e.row, agents: [...e.agents].sort(), unique: e.fps.size }))
    .sort((a, b) => b.findings - a.findings || a.project.localeCompare(b.project));
}

/** One row per (agent, session id), highest risk first. Findings without a session are skipped. */
export function aggregateSessions(findings: Finding[]): SessionRow[] {
  const m = new Map<string, SessionRow>();
  for (const f of findings) {
    if (!f.session_id) continue;
    const key = `${f.agent}\u0000${f.session_id}`;
    let r = m.get(key);
    if (!r) {
      r = { key, sessionId: f.session_id, agent: f.agent, project: f.project ?? null, findings: 0, highestRisk: f.risk.score, level: f.risk.level, first: null, last: null };
      m.set(key, r);
    }
    r.findings++;
    if (!r.project && f.project) r.project = f.project;
    if (f.risk.score > r.highestRisk) {
      r.highestRisk = f.risk.score;
      r.level = f.risk.level;
    }
    r.first = earlier(r.first, f.timestamp);
    r.last = later(r.last, f.timestamp);
  }
  return [...m.values()].sort((a, b) => b.highestRisk - a.highestRisk || b.findings - a.findings || a.sessionId.localeCompare(b.sessionId));
}

/** Stable sorted copy. */
export function sortedBy<T>(rows: T[], compare: (a: T, b: T) => number, desc: boolean): T[] {
  const dir = desc ? -1 : 1;
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => dir * compare(a.row, b.row) || a.i - b.i)
    .map((x) => x.row);
}

/** Compact id for display (`abcd1234…wxyz`); the full id stays available as a tooltip. */
export function shortId(id: string, head = 8, tail = 4): string {
  return id.length <= head + tail + 1 ? id : `${id.slice(0, head)}…${id.slice(-tail)}`;
}

export const compareText = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").localeCompare(b ?? "", undefined, { numeric: true, sensitivity: "base" });
