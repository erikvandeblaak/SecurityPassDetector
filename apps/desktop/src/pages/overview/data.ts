// Pure data helpers for the Overview dashboard. Inputs are the masked findings of the snapshot.

import { isOpen, type SecretGroup } from "../../lib/findings";
import {
  CLOSED_STATUSES,
  STATUSES,
  type ConfidenceLevel,
  type Finding,
  type RemediationStatus,
  type RunInfo,
  type Severity,
  type StatusEntry,
} from "../../lib/types";

export type SevCounts = Record<Severity, number>;

export function emptySev(): SevCounts {
  return { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
}

export function severityCounts(findings: Finding[]): SevCounts {
  const c = emptySev();
  for (const f of findings) if (f.severity in c) c[f.severity]++;
  return c;
}

export interface Entry {
  key: string;
  count: number;
}

/** Largest `n` entries (descending, ties by key) and the summed remainder. */
export function topEntries(m: Map<string, number>, n: number): { top: Entry[]; rest: number; restKeys: number } {
  const all = [...m.entries()].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  const tail = all.slice(n);
  return { top: all.slice(0, n), rest: tail.reduce((s, e) => s + e.count, 0), restKeys: tail.length };
}

/* ------------------------------------------------------------------ Timeline */

export type Granularity = "day" | "week" | "month";

export interface Bucket {
  /** Sortable bucket id: `YYYY-MM-DD` (day, or Monday of the week) or `YYYY-MM`. */
  key: string;
  /** Inclusive ISO dates, usable as `FindingFilter.from` / `to`. */
  from: string;
  to: string;
  counts: SevCounts;
  total: number;
}

export interface Timeline {
  granularity: Granularity;
  buckets: Bucket[];
  /** Findings without a usable timestamp (not on the chart). */
  undated: number;
}

const DAY_MS = 86_400_000;

/** UTC day (`YYYY-MM-DD`) of an ISO timestamp, or null when it is missing / malformed. */
export function dayKey(ts: string | undefined | null): string | null {
  if (!ts || !/^\d{4}-\d{2}-\d{2}/.test(ts)) return null;
  const day = ts.slice(0, 10);
  const ms = Date.parse(`${day}T00:00:00Z`);
  // Reject impossible dates that Date.parse would roll over (e.g. 2026-02-31).
  return Number.isNaN(ms) || isoDay(ms) !== day ? null : day;
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function dayMs(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

function bucketRange(day: string, g: Granularity): { key: string; from: string; to: string } {
  if (g === "day") return { key: day, from: day, to: day };
  if (g === "week") {
    const ms = dayMs(day);
    const monday = ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY_MS;
    const from = isoDay(monday);
    return { key: from, from, to: isoDay(monday + 6 * DAY_MS) };
  }
  const key = day.slice(0, 7);
  return { key, from: `${key}-01`, to: isoDay(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)) };
}

/** First day of the bucket after the one starting at `from`. */
function nextBucketDay(from: string, g: Granularity): string {
  if (g === "day") return isoDay(dayMs(from) + DAY_MS);
  if (g === "week") return isoDay(dayMs(from) + 7 * DAY_MS);
  return isoDay(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)), 1));
}

export function pickGranularity(firstDay: string, lastDay: string): Granularity {
  const span = (dayMs(lastDay) - dayMs(firstDay)) / DAY_MS;
  if (span <= 60) return "day";
  if (span <= 420) return "week";
  return "month";
}

/**
 * Findings over time, counted per severity. The granularity adapts to the covered period so the
 * chart stays readable; gaps are filled with empty buckets (at most `maxFill` steps) so the time
 * axis is continuous.
 */
export function buildTimeline(findings: Finding[], maxFill = 160): Timeline {
  const dated: Array<{ day: string; sev: Severity }> = [];
  let undated = 0;
  for (const f of findings) {
    const day = dayKey(f.timestamp);
    if (day) dated.push({ day, sev: f.severity });
    else undated++;
  }
  const head = dated[0];
  if (!head) return { granularity: "day", buckets: [], undated };
  let first = head.day;
  let last = first;
  for (const d of dated) {
    if (d.day < first) first = d.day;
    if (d.day > last) last = d.day;
  }
  const granularity = pickGranularity(first, last);
  const map = new Map<string, Bucket>();
  const ensure = (day: string): Bucket => {
    const r = bucketRange(day, granularity);
    let b = map.get(r.key);
    if (!b) {
      b = { ...r, counts: emptySev(), total: 0 };
      map.set(r.key, b);
    }
    return b;
  };
  for (const d of dated) {
    const b = ensure(d.day);
    if (d.sev in b.counts) b.counts[d.sev]++;
    b.total++;
  }
  const lastKey = bucketRange(last, granularity).key;
  let cursor = bucketRange(first, granularity).from;
  for (let steps = 0; steps < maxFill; steps++) {
    const b = ensure(cursor);
    if (b.key >= lastKey) break;
    cursor = nextBucketDay(b.from, granularity);
  }
  const buckets = [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
  return { granularity, buckets, undated };
}

/* ------------------------------------------------------------------ Scan history */

export interface RunPoint {
  id: number;
  startedAt: string;
  finishedAt: string;
  mode: string;
  cancelled: boolean;
  /** Findings reported by this scan alone (a quick scan only covers changed files). */
  findings: number;
  /** Unique secrets first seen from the start of this scan until the next scan started. */
  newSecrets: number;
  /** Unique secrets set to a closed status in that same period. */
  closed: number;
}

/** Index of the last run that started at or before `t` (starts ascending), or -1. */
function runIndexAt(starts: number[], t: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const v = starts[mid];
    if (v !== undefined && v <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/**
 * New vs resolved unique secrets per scan run (historical). Each first-seen date / status change
 * is attributed to the most recent scan that had started by then; the last `limit` runs are kept.
 */
export function runHistory(runs: RunInfo[], seen: Record<string, [string, string]>, statuses: StatusEntry[], limit = 20): RunPoint[] {
  const sorted = runs
    .map((r) => ({ r, t: Date.parse(r.started_at) }))
    .filter((x) => !Number.isNaN(x.t))
    .sort((a, b) => a.t - b.t || a.r.id - b.r.id);
  const starts = sorted.map((x) => x.t);
  const points: RunPoint[] = sorted.map(({ r }) => ({
    id: r.id,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    mode: r.mode,
    cancelled: r.cancelled,
    findings: r.summary?.total ?? r.findings,
    newSecrets: 0,
    closed: 0,
  }));
  for (const range of Object.values(seen)) {
    const t = Date.parse(range[0]);
    if (Number.isNaN(t)) continue;
    // A secret first seen before the oldest known run is attributed to that oldest run.
    const p = points[Math.max(0, runIndexAt(starts, t))];
    if (p) p.newSecrets++;
  }
  for (const s of statuses) {
    if (!CLOSED_STATUSES.includes(s.status)) continue;
    const t = Date.parse(s.updated_at);
    if (Number.isNaN(t)) continue;
    const p = points[runIndexAt(starts, t)];
    if (p) p.closed++;
  }
  return points.slice(-limit);
}

/* ------------------------------------------------------------------ Distributions */

export const CONFIDENCE_LEVELS: ConfidenceLevel[] = ["very_high", "high", "medium", "low"];

export function confidenceDistribution(findings: Finding[]): Record<ConfidenceLevel, number> {
  const c: Record<ConfidenceLevel, number> = { very_high: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) if (f.confidence_level in c) c[f.confidence_level]++;
  return c;
}

export interface Progress {
  byStatus: Record<RemediationStatus, number>;
  total: number;
  closed: number;
}

/** Remediation status of every unique secret (a secret without a stored status is "new"). */
export function remediationProgress(groups: SecretGroup[], statuses: Map<string, RemediationStatus>): Progress {
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<RemediationStatus, number>;
  let closed = 0;
  for (const g of groups) {
    const st = statuses.get(g.fingerprint) ?? "new";
    if (st in byStatus) byStatus[st]++;
    if (CLOSED_STATUSES.includes(st)) closed++;
  }
  return { byStatus, total: groups.length, closed };
}

/** Open unique secrets whose highest risk level is critical or high. */
export function openHighRisk(groups: SecretGroup[], statuses: Map<string, RemediationStatus>): SecretGroup[] {
  return groups.filter((g) => isOpen(statuses, g.fingerprint) && (g.top.risk.level === "critical" || g.top.risk.level === "high"));
}

/** Secrets that occur more than once, most occurrences first. */
export function repeatedExposures(groups: SecretGroup[], n: number): SecretGroup[] {
  return groups
    .filter((g) => g.occurrences.length > 1)
    .sort((a, b) => b.occurrences.length - a.occurrences.length || b.top.risk.score - a.top.risk.score)
    .slice(0, n);
}

export type PostureRating = "strong" | "moderate" | "weak" | "critical";

export function postureRating(score: number): PostureRating {
  if (score >= 85) return "strong";
  if (score >= 60) return "moderate";
  if (score >= 35) return "weak";
  return "critical";
}
