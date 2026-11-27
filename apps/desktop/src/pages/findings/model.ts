// Pure helpers behind the Findings Explorer: row building, sorting, extra (page-local) filters
// and facet counts. Everything here works on masked findings only.

import { SEV_RANK, statusOf } from "../../lib/findings";
import { projectName } from "../../lib/format";
import { STATUSES, type Exposure, type Finding, type RemediationStatus } from "../../lib/types";
import type { FindingFilter } from "../../store/app";

export type RowMode = "unique" | "all";

/** Filters the global `FindingFilter` cannot express (multi-select project / rule, exposure). */
export interface ExplorerExtra {
  exposure?: Exposure[];
  projects?: string[];
  rules?: string[];
}

export interface FindingRow {
  /** Finding id (the highest-risk occurrence in "unique" mode). */
  id: string;
  finding: Finding;
  fingerprint: string;
  /** Total occurrences of this secret across the whole snapshot. */
  occurrences: number;
  firstSeen: string | null;
  lastSeen: string | null;
  status: RemediationStatus;
}

export interface RowContext {
  seen: Record<string, [string, string]>;
  statuses: Map<string, RemediationStatus>;
  /** fingerprint → number of occurrences in the snapshot. */
  counts: Map<string, number>;
}

export function buildRows(findings: Finding[], mode: RowMode, ctx: RowContext): FindingRow[] {
  const make = (f: Finding): FindingRow => {
    const seen = ctx.seen[f.fingerprint];
    return {
      id: f.id,
      finding: f,
      fingerprint: f.fingerprint,
      occurrences: ctx.counts.get(f.fingerprint) ?? 1,
      firstSeen: seen?.[0] ?? null,
      lastSeen: seen?.[1] ?? null,
      status: statusOf(ctx.statuses, f.fingerprint),
    };
  };
  if (mode === "all") return findings.map(make);
  const byFp = new Map<string, FindingRow>();
  for (const f of findings) {
    const row = byFp.get(f.fingerprint);
    if (!row) byFp.set(f.fingerprint, make(f));
    else if (f.risk.score > row.finding.risk.score) {
      row.finding = f;
      row.id = f.id;
    }
  }
  return [...byFp.values()];
}

export const SORT_IDS = [
  "severity",
  "risk",
  "confidence",
  "rule",
  "masked",
  "agent",
  "project",
  "source",
  "firstSeen",
  "lastSeen",
  "occurrences",
  "exposure",
  "status",
] as const;
export type SortId = (typeof SORT_IDS)[number];

export interface SortState {
  id: SortId;
  desc: boolean;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const text = (a: string | null | undefined, b: string | null | undefined) => collator.compare(a ?? "", b ?? "");
const iso = (a: string | null, b: string | null) => (a === b ? 0 : (a ?? "") < (b ?? "") ? -1 : 1);
const STATUS_RANK = new Map<RemediationStatus, number>(STATUSES.map((s, i) => [s, i]));
const project = (r: FindingRow) => (r.finding.project ? projectName(r.finding.project) : "");

/** Ascending comparators, one per sortable column. */
export const COMPARATORS: Record<SortId, (a: FindingRow, b: FindingRow) => number> = {
  severity: (a, b) => SEV_RANK[a.finding.severity] - SEV_RANK[b.finding.severity],
  risk: (a, b) => a.finding.risk.score - b.finding.risk.score,
  confidence: (a, b) => a.finding.confidence - b.finding.confidence,
  rule: (a, b) => text(a.finding.rule_name, b.finding.rule_name),
  masked: (a, b) => text(a.finding.masked, b.finding.masked),
  agent: (a, b) => text(a.finding.agent, b.finding.agent),
  project: (a, b) => text(project(a), project(b)),
  source: (a, b) =>
    text(a.finding.area, b.finding.area) || text(a.finding.location.path, b.finding.location.path) || a.finding.location.line - b.finding.location.line,
  firstSeen: (a, b) => iso(a.firstSeen, b.firstSeen),
  lastSeen: (a, b) => iso(a.lastSeen, b.lastSeen),
  occurrences: (a, b) => a.occurrences - b.occurrences,
  exposure: (a, b) => text(a.finding.exposure, b.finding.exposure),
  status: (a, b) => (STATUS_RANK.get(a.status) ?? 0) - (STATUS_RANK.get(b.status) ?? 0),
};

/** Sorted copy. Ties fall back to risk (highest first), then id, so the order is deterministic. */
export function sortRows(rows: FindingRow[], sort: SortState): FindingRow[] {
  const cmp = COMPARATORS[sort.id];
  const dir = sort.desc ? -1 : 1;
  return [...rows].sort((a, b) => dir * cmp(a, b) || b.finding.risk.score - a.finding.risk.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function matchesExtra(f: Finding, extra: ExplorerExtra): boolean {
  if (extra.exposure?.length && !extra.exposure.includes(f.exposure)) return false;
  if (extra.projects?.length && !extra.projects.includes(f.project ?? "")) return false;
  if (extra.rules?.length && !extra.rules.includes(f.rule_id)) return false;
  return true;
}

/** Drop empty values so "no filter" is always the empty object. */
export function cleanFilter<T extends object>(f: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out as T;
}

export interface FilterPair {
  filter: FindingFilter;
  extra: ExplorerExtra;
}

/** Selected projects: the single global one (set by charts elsewhere) or the page-local list. */
export function selectedProjects({ filter, extra }: FilterPair): string[] {
  return extra.projects?.length ? extra.projects : filter.project ? [filter.project] : [];
}

export function selectedRules({ filter, extra }: FilterPair): string[] {
  return extra.rules?.length ? extra.rules : filter.ruleId ? [filter.ruleId] : [];
}

/** One value lives in the global filter (so other pages stay in sync); several live page-locally. */
export function withProjects({ filter, extra }: FilterPair, values: string[]): FilterPair {
  return {
    filter: cleanFilter({ ...filter, project: values.length === 1 ? values[0] : undefined }),
    extra: cleanFilter({ ...extra, projects: values.length > 1 ? values : undefined }),
  };
}

export function withRules({ filter, extra }: FilterPair, values: string[]): FilterPair {
  return {
    filter: cleanFilter({ ...filter, ruleId: values.length === 1 ? values[0] : undefined }),
    extra: cleanFilter({ ...extra, rules: values.length > 1 ? values : undefined }),
  };
}

export interface Facets {
  severity: Map<string, number>;
  agent: Map<string, number>;
  category: Map<string, number>;
  origin: Map<string, number>;
  exposure: Map<string, number>;
  status: Map<string, number>;
  project: Map<string, number>;
  rule: Map<string, { name: string; count: number }>;
}

/** Occurrence counts per filterable value, in a single pass. */
export function facets(findings: Finding[], statuses: Map<string, RemediationStatus>): Facets {
  const out: Facets = {
    severity: new Map(),
    agent: new Map(),
    category: new Map(),
    origin: new Map(),
    exposure: new Map(),
    status: new Map(),
    project: new Map(),
    rule: new Map(),
  };
  const inc = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const f of findings) {
    inc(out.severity, f.severity);
    inc(out.agent, f.agent);
    inc(out.category, f.category);
    inc(out.origin, f.origin);
    inc(out.exposure, f.exposure);
    inc(out.status, statusOf(statuses, f.fingerprint));
    if (f.project) inc(out.project, f.project);
    const r = out.rule.get(f.rule_id);
    if (r) r.count++;
    else out.rule.set(f.rule_id, { name: f.rule_name, count: 1 });
  }
  return out;
}

/** Split a list into chunks (the backend accepts a bounded number of fingerprints per call). */
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
