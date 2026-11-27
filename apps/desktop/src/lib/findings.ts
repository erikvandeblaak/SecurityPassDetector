// Pure helpers over the (masked) findings in the snapshot. Shared by every page.

import { useMemo } from "react";
import { useAppStore, type FindingFilter } from "../store/app";
import { CLOSED_STATUSES, type Finding, type RemediationStatus, type Severity, type Snapshot } from "./types";

export function statusMap(s: Snapshot | null): Map<string, RemediationStatus> {
  const m = new Map<string, RemediationStatus>();
  for (const e of s?.statuses ?? []) m.set(e.fingerprint, e.status);
  return m;
}

export function statusOf(m: Map<string, RemediationStatus>, fp: string): RemediationStatus {
  return m.get(fp) ?? "new";
}

export function isOpen(m: Map<string, RemediationStatus>, fp: string): boolean {
  return !CLOSED_STATUSES.includes(statusOf(m, fp));
}

export function matchesFilter(f: Finding, flt: FindingFilter, statuses: Map<string, RemediationStatus>): boolean {
  if (flt.severity?.length && !flt.severity.includes(f.severity)) return false;
  if (flt.agent?.length && !flt.agent.includes(f.agent)) return false;
  if (flt.category?.length && !flt.category.includes(f.category)) return false;
  if (flt.origin?.length && !flt.origin.includes(f.origin)) return false;
  if (flt.status?.length && !flt.status.includes(statusOf(statuses, f.fingerprint))) return false;
  if (flt.project && (f.project ?? "") !== flt.project) return false;
  if (flt.session && (f.session_id ?? "") !== flt.session) return false;
  if (flt.fingerprint && f.fingerprint !== flt.fingerprint) return false;
  if (flt.ruleId && f.rule_id !== flt.ruleId) return false;
  if (flt.privacy !== undefined && f.privacy !== flt.privacy) return false;
  if (flt.from && (f.timestamp ?? "") < flt.from) return false;
  if (flt.to && (f.timestamp ?? "") > `${flt.to}T23:59:59Z`) return false;
  if (flt.search) {
    // Searches metadata only — raw secrets are never stored, so they cannot be searched.
    const q = flt.search.toLowerCase();
    const hay = [f.rule_name, f.rule_id, f.category, f.masked, f.location.path, f.project ?? "", f.session_id ?? "", f.fingerprint, f.id]
      .join("\u0000")
      .toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

export function activeFilterCount(f: FindingFilter): number {
  return Object.entries(f).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== "")).length;
}

/** All findings + statuses, plus the subset matching the global filter. */
export function useFindings() {
  const snapshot = useAppStore((s) => s.snapshot);
  const filter = useAppStore((s) => s.filter);
  return useMemo(() => {
    const all = snapshot?.findings ?? [];
    const statuses = statusMap(snapshot);
    const filtered = all.filter((f) => matchesFilter(f, filter, statuses));
    return { all, filtered, statuses, snapshot };
  }, [snapshot, filter]);
}

export interface SecretGroup {
  fingerprint: string;
  top: Finding;
  occurrences: Finding[];
  agents: Set<string>;
  projects: Set<string>;
  sessions: Set<string>;
  first: string | null;
  last: string | null;
}

/** Group occurrences by fingerprint (one entry per unique secret), highest risk first. */
export function groupBySecret(findings: Finding[]): SecretGroup[] {
  const m = new Map<string, SecretGroup>();
  for (const f of findings) {
    let g = m.get(f.fingerprint);
    if (!g) {
      g = { fingerprint: f.fingerprint, top: f, occurrences: [], agents: new Set(), projects: new Set(), sessions: new Set(), first: null, last: null };
      m.set(f.fingerprint, g);
    }
    g.occurrences.push(f);
    if (f.risk.score > g.top.risk.score) g.top = f;
    g.agents.add(f.agent);
    if (f.project) g.projects.add(f.project);
    if (f.session_id) g.sessions.add(f.session_id);
    if (f.timestamp) {
      if (!g.first || f.timestamp < g.first) g.first = f.timestamp;
      if (!g.last || f.timestamp > g.last) g.last = f.timestamp;
    }
  }
  return [...m.values()].sort((a, b) => b.top.risk.score - a.top.risk.score);
}

export function countBy<T>(items: T[], key: (t: T) => string | undefined | null): Map<string, number> {
  const m = new Map<string, number>();
  for (const it of items) {
    const k = key(it);
    if (k == null || k === "") continue;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

export const SEV_RANK: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
