import { describe, expect, it } from "vitest";
import { feedTotals, MAX_EVENTS, pushEvent, type LiveEvent } from "./feed";

const at = "2026-01-01T00:00:00.000Z";

describe("live feed", () => {
  it("prepends events with increasing ids without mutating the input", () => {
    const a: LiveEvent[] = [];
    const b = pushEvent(a, { at, kind: "started" });
    const c = pushEvent(b, { at, kind: "scan", filesScanned: 2, newHighRisk: 1 });
    expect(a).toEqual([]);
    expect(b).toHaveLength(1);
    expect(c.map((e) => [e.id, e.kind])).toEqual([[2, "scan"], [1, "started"]]);
  });

  it("is bounded to the last 100 events with unique ids", () => {
    let list: LiveEvent[] = [];
    for (let i = 0; i < 250; i++) list = pushEvent(list, { at, kind: "scan", filesScanned: 1, newHighRisk: 0 });
    expect(list).toHaveLength(MAX_EVENTS);
    expect(list[0]?.id).toBe(250);
    expect(list.at(-1)?.id).toBe(151);
    expect(new Set(list.map((e) => e.id)).size).toBe(MAX_EVENTS);
    expect(pushEvent(list, { at, kind: "stopped" }, 3)).toHaveLength(3);
  });

  it("totals scan events only", () => {
    let list: LiveEvent[] = [];
    list = pushEvent(list, { at, kind: "started" });
    list = pushEvent(list, { at, kind: "scan", filesScanned: 3, newHighRisk: 2 });
    list = pushEvent(list, { at, kind: "error", message: "x" });
    list = pushEvent(list, { at, kind: "scan", filesScanned: 1 });
    expect(feedTotals(list)).toEqual({ scans: 2, files: 4, newHighRisk: 2 });
  });
});
