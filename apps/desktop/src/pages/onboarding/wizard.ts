// Pure helpers for the onboarding wizard.

import type { Progress, Severity } from "../../lib/types";

export const STEPS = ["welcome", "privacy", "discovery", "selection", "preferences", "scan", "overview"] as const;
export type StepId = (typeof STEPS)[number];

export function clampStep(i: number): number {
  if (!Number.isFinite(i)) return 0;
  return Math.min(STEPS.length - 1, Math.max(0, Math.trunc(i)));
}

/** Step index for a keyboard key, or null when the key does not navigate. */
export function stepForKey(key: string, current: number, canAdvance: boolean): number | null {
  switch (key) {
    case "ArrowRight":
    case "PageDown":
      return canAdvance && current < STEPS.length - 1 ? current + 1 : null;
    case "ArrowLeft":
    case "PageUp":
      return current > 0 ? current - 1 : null;
    default:
      return null;
  }
}

/** True when a key event comes from a control that uses the arrow keys itself. */
export function isEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) return true;
  if (tag === "INPUT") return true;
  const role = target.getAttribute("role");
  return role === "radio" || role === "slider" || role === "tab";
}

/** Scan progress as a fraction 0..1 (bytes when known, else files), or null when unknown. */
export function progressFraction(p: Progress | null): number | null {
  if (!p) return null;
  if (p.bytes_total > 0) return Math.min(1, Math.max(0, p.bytes_done / p.bytes_total));
  if (p.files_total > 0) return Math.min(1, Math.max(0, p.files_done / p.files_total));
  return null;
}

/** Current throughput in MB/s, or 0 when it cannot be computed yet. */
export function progressRate(p: Progress | null): number {
  if (!p || p.elapsed_ms <= 0) return 0;
  return p.bytes_done / (1024 * 1024) / (p.elapsed_ms / 1000);
}

export type PostureRating = "strong" | "moderate" | "weak" | "critical";

/** Rating of the 0–100 posture score (higher is better). */
export function postureRating(score: number): PostureRating {
  if (score >= 85) return "strong";
  if (score >= 60) return "moderate";
  if (score >= 30) return "weak";
  return "critical";
}

export const RATING_COLOR: Record<PostureRating, string> = {
  strong: "var(--spd-success)",
  moderate: "var(--spd-medium)",
  weak: "var(--spd-high)",
  critical: "var(--spd-critical)",
};

/** Count for a severity from a `by_severity` map that may omit zero entries. */
export function severityCount(by: Record<string, number> | undefined, s: Severity): number {
  return by?.[s] ?? 0;
}

/** Toggles an item in a set-like array, keeping the order of `all`. */
export function toggleIn<V extends string>(all: readonly V[], selected: readonly V[], item: V): V[] {
  const next = new Set(selected);
  if (next.has(item)) next.delete(item);
  else next.add(item);
  return all.filter((x) => next.has(x));
}
