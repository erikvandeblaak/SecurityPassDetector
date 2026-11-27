// Pure helpers for the Diagnostics page.

import type { IssueKind, RunInfo, ScanIssue } from "../../lib/types";

const MIB = 1024 * 1024;

/** Scan throughput in MB/s (0 when nothing was read or the duration is unknown). */
export function throughput(run: Pick<RunInfo, "bytes" | "duration_ms">): number {
  if (run.duration_ms <= 0 || run.bytes <= 0) return 0;
  return run.bytes / MIB / (run.duration_ms / 1000);
}

export interface PerfPoint {
  id: number;
  mode: string;
  mbps: number;
  cancelled: boolean;
}

/** The most recent `limit` runs in chronological order, with their throughput. */
export function perfSeries(runs: readonly RunInfo[], limit = 40): PerfPoint[] {
  return [...runs]
    .sort((a, b) => a.id - b.id)
    .slice(-limit)
    .map((r) => ({ id: r.id, mode: r.mode, mbps: Math.round(throughput(r) * 10) / 10, cancelled: r.cancelled }));
}

/** Display order: most actionable first. */
export const ISSUE_KINDS: readonly IssueKind[] = ["unreadable", "decompression", "malformed_record", "partial_record", "oversized", "skipped"];

export interface IssueGroup {
  kind: IssueKind;
  issues: ScanIssue[];
}

/** Non-empty groups in display order; unknown kinds are kept at the end rather than dropped. */
export function groupIssues(issues: readonly ScanIssue[]): IssueGroup[] {
  const map = new Map<IssueKind, ScanIssue[]>();
  for (const i of issues) {
    const list = map.get(i.kind);
    if (list) list.push(i);
    else map.set(i.kind, [i]);
  }
  const order = (k: IssueKind) => {
    const i = ISSUE_KINDS.indexOf(k);
    return i < 0 ? ISSUE_KINDS.length : i;
  };
  return [...map.entries()].sort(([a], [b]) => order(a) - order(b)).map(([kind, list]) => ({ kind, issues: list }));
}

export function isKnownKind(k: string): k is IssueKind {
  return (ISSUE_KINDS as readonly string[]).includes(k);
}
