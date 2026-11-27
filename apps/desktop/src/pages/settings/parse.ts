// Parsing helpers for backend-persisted settings. Stored values are plain strings; anything
// unexpected falls back to a safe default instead of throwing.

export const SETTING = {
  closeToTray: "closeToTray",
  monitorDebounceMs: "monitorDebounceMs",
  scanThreads: "scanThreads",
  scanSelection: "scanSelection",
} as const;

/** The backend clamps the monitor debounce to this range (see `monitor_start`). */
export const DEBOUNCE_MIN = 500;
export const DEBOUNCE_MAX = 60_000;
export const DEBOUNCE_DEFAULT = 3000;
export const DEBOUNCE_CHOICES: readonly number[] = [500, 1000, 2000, 3000, 5000, 10_000, 30_000, 60_000];

/** The backend caps scan threads at 32; 0 means "automatic". */
export const THREADS_MAX = 32;

export function parseBool(raw: string | null | undefined, fallback = false): boolean {
  if (raw === "true") return true;
  if (raw === "false") return false;
  return fallback;
}

function parseInteger(raw: string | null | undefined): number | null {
  if (raw == null || !/^\d{1,9}$/.test(raw.trim())) return null;
  return Number.parseInt(raw.trim(), 10);
}

export function parseDebounce(raw: string | null | undefined): number {
  const n = parseInteger(raw);
  if (n === null) return DEBOUNCE_DEFAULT;
  return Math.min(DEBOUNCE_MAX, Math.max(DEBOUNCE_MIN, n));
}

/** 0 = automatic (number of CPUs, capped by the engine). */
export function parseThreads(raw: string | null | undefined): number {
  const n = parseInteger(raw);
  if (n === null) return 0;
  return Math.min(THREADS_MAX, n);
}

/** Thread choices for a machine with `available` logical CPUs: 0 (auto), then 1, 2, 4, … up to it. */
export function threadChoices(available: number, current = 0): number[] {
  const max = Math.min(THREADS_MAX, Math.max(1, Math.floor(available) || 1));
  const out = new Set<number>([0]);
  for (let n = 1; n < max; n *= 2) out.add(n);
  out.add(max);
  if (current > 0) out.add(Math.min(THREADS_MAX, current));
  return [...out].sort((a, b) => a - b);
}

/** Logical CPUs as seen by the webview (only used to offer sensible choices). */
export function hardwareThreads(): number {
  return typeof navigator !== "undefined" && navigator.hardwareConcurrency > 0 ? navigator.hardwareConcurrency : 4;
}
