// Remediation checklist ticks, persisted in localStorage per secret. The storage key is the keyed
// fingerprint (an HMAC, not the secret) and the value holds step ids only — no step text, no
// finding data. Shared by the finding drawer and the Remediation Center.

import { useSyncExternalStore } from "react";

export interface ChecklistState {
  /** Advice key the ticks belong to; a different advice resets them. */
  key: string;
  /** Checked step ids (`a<n>` = advice step, `w<n>` = always step). */
  done: string[];
  total: number;
}

export const CHECKLIST_PREFIX = "spd.checklist.";

export function stepId(kind: "advice" | "always", index: number): string {
  return `${kind === "advice" ? "a" : "w"}${index}`;
}

export function validIds(adviceSteps: number, alwaysSteps: number): string[] {
  return [
    ...Array.from({ length: adviceSteps }, (_, i) => stepId("advice", i)),
    ...Array.from({ length: alwaysSteps }, (_, i) => stepId("always", i)),
  ];
}

export function parseChecklist(text: string | null | undefined): ChecklistState | null {
  if (!text) return null;
  try {
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== "object" || raw === null) return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.key !== "string" || !Array.isArray(r.done) || typeof r.total !== "number" || !Number.isFinite(r.total)) return null;
    const done = [...new Set(r.done.filter((d): d is string => typeof d === "string" && /^[aw]\d{1,3}$/.test(d)))];
    return { key: r.key.slice(0, 64), done, total: Math.max(0, Math.min(999, Math.trunc(r.total))) };
  } catch {
    return null;
  }
}

/** Align stored ticks with the current advice: same advice keeps valid ticks, another one resets. */
export function reconcile(stored: ChecklistState | null, adviceKey: string, adviceSteps: number, alwaysSteps: number): ChecklistState {
  const ids = validIds(adviceSteps, alwaysSteps);
  const done = stored && stored.key === adviceKey ? ids.filter((id) => stored.done.includes(id)) : [];
  return { key: adviceKey, done, total: ids.length };
}

export function toggleStep(state: ChecklistState, id: string): ChecklistState {
  return { ...state, done: state.done.includes(id) ? state.done.filter((d) => d !== id) : [...state.done, id] };
}

export function sameChecklist(a: ChecklistState | null, b: ChecklistState | null): boolean {
  if (a === null || b === null) return a === b;
  return a.key === b.key && a.total === b.total && a.done.length === b.done.length && a.done.every((d) => b.done.includes(d));
}

/* ------------------------------------------------------------------ storage + subscription */

const cache = new Map<string, ChecklistState | null>();
const listeners = new Set<() => void>();

export function readChecklist(fingerprint: string): ChecklistState | null {
  if (cache.has(fingerprint)) return cache.get(fingerprint) ?? null;
  let state: ChecklistState | null;
  try {
    state = parseChecklist(localStorage.getItem(CHECKLIST_PREFIX + fingerprint));
  } catch {
    state = null;
  }
  cache.set(fingerprint, state);
  return state;
}

export function writeChecklist(fingerprint: string, state: ChecklistState): void {
  cache.set(fingerprint, state);
  try {
    localStorage.setItem(CHECKLIST_PREFIX + fingerprint, JSON.stringify(state));
  } catch {
    /* storage unavailable: ticks are kept for this session only */
  }
  for (const l of listeners) l();
}

/**
 * Store the reconciled checklist for the current advice, based on what is stored at this moment
 * (not on an earlier render's snapshot), and only when it differs.
 */
export function persistReconciled(fingerprint: string, adviceKey: string, adviceSteps: number, alwaysSteps: number): void {
  const current = readChecklist(fingerprint);
  const next = reconcile(current, adviceKey, adviceSteps, alwaysSteps);
  if (!sameChecklist(current, next)) writeChecklist(fingerprint, next);
}

/** Test helper: forget cached values (localStorage itself is left alone). */
export function resetChecklistCache(): void {
  cache.clear();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Live checklist state for one secret (null = never opened). */
export function useChecklist(fingerprint: string | null): ChecklistState | null {
  return useSyncExternalStore(subscribe, () => (fingerprint ? readChecklist(fingerprint) : null));
}
