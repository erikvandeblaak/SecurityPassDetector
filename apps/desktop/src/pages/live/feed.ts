// Activity feed of the Live Monitor: a bounded, newest-first list kept in component state only.
// Events carry counters and backend status messages — never file contents or secret values.

export type LiveEventKind = "started" | "stopped" | "scan" | "error";

export interface LiveEvent {
  id: number;
  /** ISO timestamp of when this window observed the event. */
  at: string;
  kind: LiveEventKind;
  /** `scan` events. */
  scans?: number;
  filesScanned?: number;
  newHighRisk?: number;
  /** `error` events: message reported by the backend. */
  message?: string;
}

export const MAX_EVENTS = 100;

/** Prepend an event and keep only the most recent `max`. Never mutates the input. */
export function pushEvent(list: readonly LiveEvent[], e: Omit<LiveEvent, "id">, max = MAX_EVENTS): LiveEvent[] {
  const id = (list[0]?.id ?? 0) + 1;
  return [{ ...e, id }, ...list].slice(0, Math.max(0, max));
}

/** Totals over the events currently in the feed. */
export function feedTotals(list: readonly LiveEvent[]): { scans: number; files: number; newHighRisk: number } {
  let scans = 0;
  let files = 0;
  let newHighRisk = 0;
  for (const e of list) {
    if (e.kind !== "scan") continue;
    scans++;
    files += e.filesScanned ?? 0;
    newHighRisk += e.newHighRisk ?? 0;
  }
  return { scans, files, newHighRisk };
}
