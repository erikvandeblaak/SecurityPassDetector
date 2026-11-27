// Pure helpers for the Remediation Center: status lanes and progress over unique secrets.

import { statusOf, type SecretGroup } from "../../lib/findings";
import { CLOSED_STATUSES, SEVERITIES, type RemediationStatus, type Severity } from "../../lib/types";

export type LaneId = "new" | "investigating" | "confirmed" | "rotation_required" | "done" | "dismissed";

export interface Lane {
  id: LaneId;
  statuses: RemediationStatus[];
}

/** Board columns, in workflow order. Every status belongs to exactly one lane. */
export const LANES: Lane[] = [
  { id: "new", statuses: ["new"] },
  { id: "investigating", statuses: ["investigating"] },
  { id: "confirmed", statuses: ["confirmed"] },
  { id: "rotation_required", statuses: ["rotation_required"] },
  { id: "done", statuses: ["rotated", "revoked", "resolved"] },
  { id: "dismissed", statuses: ["false_positive", "accepted_risk"] },
];

export function laneOf(status: RemediationStatus): LaneId {
  return LANES.find((l) => l.statuses.includes(status))?.id ?? "new";
}

export interface LaneItem {
  group: SecretGroup;
  status: RemediationStatus;
}

/** Distribute unique secrets over the lanes, keeping the incoming (highest risk first) order. */
export function buildLanes(groups: SecretGroup[], statuses: Map<string, RemediationStatus>): Record<LaneId, LaneItem[]> {
  const out: Record<LaneId, LaneItem[]> = { new: [], investigating: [], confirmed: [], rotation_required: [], done: [], dismissed: [] };
  for (const group of groups) {
    const status = statusOf(statuses, group.fingerprint);
    out[laneOf(status)].push({ group, status });
  }
  return out;
}

export interface Progress {
  total: number;
  open: number;
  handled: number;
  /** 0-100, share of unique secrets that are handled. */
  percent: number;
  bySeverity: Record<Severity, { total: number; open: number }>;
}

/** Open vs handled unique secrets, overall and per severity (of the highest-risk occurrence). */
export function progress(groups: SecretGroup[], statuses: Map<string, RemediationStatus>): Progress {
  const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, { total: 0, open: 0 }])) as Progress["bySeverity"];
  let open = 0;
  for (const g of groups) {
    const isOpen = !CLOSED_STATUSES.includes(statusOf(statuses, g.fingerprint));
    const sev = bySeverity[g.top.severity];
    sev.total++;
    if (isOpen) {
      sev.open++;
      open++;
    }
  }
  const total = groups.length;
  return { total, open, handled: total - open, percent: total === 0 ? 0 : Math.round(((total - open) / total) * 100), bySeverity };
}

/**
 * Group fingerprints by their existing note, so a status change can be sent without wiping notes
 * the user wrote earlier (the backend stores status and note together).
 */
export function groupByNote(fingerprints: string[], notes: Map<string, string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const fp of fingerprints) {
    const note = notes.get(fp) ?? "";
    const list = out.get(note);
    if (list) list.push(fp);
    else out.set(note, [fp]);
  }
  return out;
}
