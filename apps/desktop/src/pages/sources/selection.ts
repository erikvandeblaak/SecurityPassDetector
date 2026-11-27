// Which agents / areas the user chose to scan. Persisted as JSON in the backend settings table
// (key "scanSelection") and shared by the AI Sources page and the onboarding wizard. Only ids
// and booleans are stored — never paths or content.

import type { AgentId, AreaSummary, ScanMode, ScanOptions, SourceSummary } from "../../lib/types";

export interface ScanSelection {
  /** agent id → enabled. Missing = enabled. */
  agents: Record<string, boolean>;
  /** area id → enabled. Missing = the area's own default (`default_enabled`). */
  areas: Record<string, boolean>;
}

export const EMPTY_SELECTION: ScanSelection = { agents: {}, areas: {} };

const ID = /^[a-z0-9_.-]{1,64}$/;
const MAX_ENTRIES = 128;

function boolMap(v: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (typeof v !== "object" || v === null || Array.isArray(v)) return out;
  let n = 0;
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (n >= MAX_ENTRIES) break;
    if (typeof val === "boolean" && ID.test(k)) {
      out[k] = val;
      n++;
    }
  }
  return out;
}

/** Tolerant parser: corrupt or missing input yields the empty selection (= all defaults). */
export function parseSelection(raw: string | null | undefined): ScanSelection {
  if (!raw) return EMPTY_SELECTION;
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== "object" || v === null) return EMPTY_SELECTION;
    const o = v as Record<string, unknown>;
    return { agents: boolMap(o.agents), areas: boolMap(o.areas) };
  } catch {
    return EMPTY_SELECTION;
  }
}

export function serializeSelection(s: ScanSelection): string {
  return JSON.stringify({ v: 1, agents: s.agents, areas: s.areas });
}

export function agentEnabled(s: ScanSelection, agent: AgentId | string): boolean {
  return s.agents[agent] ?? true;
}

export function areaEnabled(s: ScanSelection, area: Pick<AreaSummary, "id" | "default_enabled">): boolean {
  return s.areas[area.id] ?? area.default_enabled;
}

export function withAgent(s: ScanSelection, agent: string, enabled: boolean): ScanSelection {
  return { agents: { ...s.agents, [agent]: enabled }, areas: s.areas };
}

export function withArea(s: ScanSelection, areaId: string, enabled: boolean): ScanSelection {
  return { agents: s.agents, areas: { ...s.areas, [areaId]: enabled } };
}

export type AreaKind = "default" | "optin" | "deep";

export function areaKind(a: Pick<AreaSummary, "default_enabled" | "deep_only">): AreaKind {
  if (a.deep_only) return "deep";
  return a.default_enabled ? "default" : "optin";
}

/**
 * Area ids that a scan in `mode` will read: enabled areas of enabled, existing agents. Deep-only
 * areas are only included in a Deep Scan, even when ticked.
 */
export function selectedAreas(s: ScanSelection, sources: readonly SourceSummary[], mode: ScanMode): string[] {
  const out: string[] = [];
  for (const src of sources) {
    if (src.status !== "supported" || !agentEnabled(s, src.agent)) continue;
    for (const a of src.areas) {
      if (!areaEnabled(s, a)) continue;
      if (a.deep_only && mode !== "deep") continue;
      out.push(a.id);
    }
  }
  return out;
}

/** Scan options for the selection, or null when nothing is selected. */
export function buildScanOptions(
  s: ScanSelection,
  sources: readonly SourceSummary[],
  mode: ScanMode,
  extra: { threads?: number; categories?: string[] } = {},
): ScanOptions | null {
  const areas = selectedAreas(s, sources, mode);
  if (areas.length === 0) return null;
  const chosen = new Set(areas);
  const agents = sources.filter((src) => src.areas.some((a) => chosen.has(a.id))).map((src) => src.agent);
  const o: ScanOptions = { mode, agents, areas };
  if (extra.threads && extra.threads > 0) o.threads = extra.threads;
  if (extra.categories && extra.categories.length > 0) o.categories = extra.categories;
  return o;
}

export interface SelectionTotals {
  agents: number;
  areas: number;
  files: number;
  bytes: number;
  sessions: number;
}

/** Metadata totals of what the selection covers in `mode`. */
export function selectionTotals(s: ScanSelection, sources: readonly SourceSummary[], mode: ScanMode): SelectionTotals {
  const ids = new Set(selectedAreas(s, sources, mode));
  const t: SelectionTotals = { agents: 0, areas: ids.size, files: 0, bytes: 0, sessions: 0 };
  for (const src of sources) {
    let any = false;
    for (const a of src.areas) {
      if (!ids.has(a.id)) continue;
      any = true;
      t.files += a.files;
      t.bytes += a.bytes;
      t.sessions += a.sessions;
    }
    if (any) t.agents++;
  }
  return t;
}
