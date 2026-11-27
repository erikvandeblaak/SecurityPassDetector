// Saved views of the Findings Explorer. Only the *definition* of a view is persisted (name, row
// mode and filter values) — never findings. The free-text search is deliberately not saved, so
// nothing a user types or pastes into the search box can end up in localStorage.

import { SEVERITIES, STATUSES, type AgentId, type Exposure, type Origin } from "../../lib/types";
import type { FindingFilter } from "../../store/app";
import { cleanFilter, type ExplorerExtra, type RowMode } from "./model";

export interface SavedView {
  id: string;
  name: string;
  mode: RowMode;
  filter: FindingFilter;
  extra: ExplorerExtra;
}

export const VIEWS_KEY = "spd.findings.views";
export const MAX_VIEWS = 30;
const MAX_TEXT = 1024;

export const AGENTS: AgentId[] = ["claude_code", "codex", "custom"];
export const ORIGINS: Origin[] = ["user_input", "assistant_output", "tool_call", "tool_result", "system", "file_snapshot", "unknown"];
export const EXPOSURES: Exposure[] = ["possibly_submitted_to_ai", "tool_output_exposure", "assistant_generated", "locally_detected", "unknown"];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 && v.length <= MAX_TEXT ? v : undefined);
const date = (v: unknown): string | undefined => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

function oneOf<V extends string>(v: unknown, allowed: readonly V[]): V[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = allowed.filter((a) => v.includes(a));
  return out.length ? out : undefined;
}

function strings(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = [...new Set(v.map(str).filter((s): s is string => s !== undefined))].slice(0, 200);
  return out.length ? out : undefined;
}

/** Whitelist the persisted filter: known keys, known enum values, bounded strings, no search. */
export function sanitizeFilter(raw: unknown): FindingFilter {
  if (!isRecord(raw)) return {};
  return cleanFilter<FindingFilter>({
    severity: oneOf(raw.severity, SEVERITIES),
    agent: oneOf(raw.agent, AGENTS),
    category: strings(raw.category),
    origin: oneOf(raw.origin, ORIGINS),
    status: oneOf(raw.status, STATUSES),
    project: str(raw.project),
    session: str(raw.session),
    fingerprint: str(raw.fingerprint),
    ruleId: str(raw.ruleId),
    privacy: typeof raw.privacy === "boolean" ? raw.privacy : undefined,
    from: date(raw.from),
    to: date(raw.to),
  });
}

export function sanitizeExtra(raw: unknown): ExplorerExtra {
  if (!isRecord(raw)) return {};
  return cleanFilter<ExplorerExtra>({
    exposure: oneOf(raw.exposure, EXPOSURES),
    projects: strings(raw.projects),
    rules: strings(raw.rules),
  });
}

function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function makeView(name: string, mode: RowMode, filter: unknown, extra: unknown, id: string = newId()): SavedView {
  return { id, name: name.trim().slice(0, 60), mode, filter: sanitizeFilter(filter), extra: sanitizeExtra(extra) };
}

export function serializeViews(views: SavedView[]): string {
  return JSON.stringify(views.slice(0, MAX_VIEWS).map((v) => makeView(v.name, v.mode, v.filter, v.extra, v.id)));
}

/** Tolerant parser: anything malformed is dropped rather than trusted. */
export function parseViews(text: string | null | undefined): SavedView[] {
  if (!text) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: SavedView[] = [];
  for (const v of raw) {
    if (!isRecord(v)) continue;
    const id = str(v.id);
    const name = str(v.name)?.trim();
    if (!id || !name) continue;
    out.push(makeView(name, v.mode === "all" ? "all" : "unique", v.filter, v.extra, id));
    if (out.length >= MAX_VIEWS) break;
  }
  return out;
}

export function loadViews(): SavedView[] {
  try {
    return parseViews(localStorage.getItem(VIEWS_KEY));
  } catch {
    return [];
  }
}

export function saveViews(views: SavedView[]): void {
  try {
    localStorage.setItem(VIEWS_KEY, serializeViews(views));
  } catch {
    /* storage unavailable: views are kept for this session only */
  }
}
