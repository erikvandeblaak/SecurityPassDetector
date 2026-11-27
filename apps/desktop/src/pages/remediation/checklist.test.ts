import { beforeEach, describe, expect, it } from "vitest";
import {
  CHECKLIST_PREFIX,
  parseChecklist,
  persistReconciled,
  readChecklist,
  reconcile,
  resetChecklistCache,
  sameChecklist,
  stepId,
  toggleStep,
  validIds,
  writeChecklist,
} from "./checklist";

describe("checklist", () => {
  beforeEach(() => {
    localStorage.clear();
    resetChecklistCache();
  });

  it("builds step ids for advice and always steps", () => {
    expect(stepId("advice", 0)).toBe("a0");
    expect(stepId("always", 2)).toBe("w2");
    expect(validIds(2, 1)).toEqual(["a0", "a1", "w0"]);
  });

  it("toggles steps immutably", () => {
    const start = reconcile(null, "rotate", 2, 1);
    expect(start).toEqual({ key: "rotate", done: [], total: 3 });
    const one = toggleStep(start, "a1");
    expect(one.done).toEqual(["a1"]);
    expect(start.done).toEqual([]);
    expect(toggleStep(one, "a1").done).toEqual([]);
  });

  it("keeps valid ticks for the same advice and resets for another", () => {
    const stored = { key: "rotate", done: ["a0", "a5", "w0"], total: 7 };
    expect(reconcile(stored, "rotate", 2, 1)).toEqual({ key: "rotate", done: ["a0", "w0"], total: 3 });
    expect(reconcile(stored, "other", 2, 1)).toEqual({ key: "other", done: [], total: 3 });
  });

  it("compares states regardless of tick order", () => {
    expect(sameChecklist({ key: "k", done: ["a0", "w0"], total: 3 }, { key: "k", done: ["w0", "a0"], total: 3 })).toBe(true);
    expect(sameChecklist({ key: "k", done: ["a0"], total: 3 }, { key: "k", done: ["a1"], total: 3 })).toBe(false);
    expect(sameChecklist(null, null)).toBe(true);
    expect(sameChecklist(null, { key: "k", done: [], total: 0 })).toBe(false);
  });

  it("parses defensively", () => {
    expect(parseChecklist(null)).toBeNull();
    expect(parseChecklist("nope")).toBeNull();
    expect(parseChecklist('{"key":1,"done":[],"total":2}')).toBeNull();
    expect(parseChecklist('{"key":"k","done":["a0","a0","<x>",4],"total":2.7}')).toEqual({ key: "k", done: ["a0"], total: 2 });
  });

  it("persists per fingerprint, storing step ids only", () => {
    expect(readChecklist("fp-1")).toBeNull();
    writeChecklist("fp-1", { key: "rotate", done: ["a0"], total: 3 });
    expect(localStorage.getItem(`${CHECKLIST_PREFIX}fp-1`)).toBe('{"key":"rotate","done":["a0"],"total":3}');
    resetChecklistCache();
    expect(readChecklist("fp-1")).toEqual({ key: "rotate", done: ["a0"], total: 3 });
    expect(readChecklist("fp-2")).toBeNull();
  });

  it("persistReconciled keeps a tick made after the render it was planned in", () => {
    // Render 1 saw nothing stored and planned to persist {done: []}. Before that effect ran,
    // the user ticked a step. The effect must reconcile against the stored value, not undo the tick.
    writeChecklist("fp-race", { key: "rotate", done: ["a0"], total: 3 });
    persistReconciled("fp-race", "rotate", 2, 1);
    expect(readChecklist("fp-race")).toEqual({ key: "rotate", done: ["a0"], total: 3 });
    expect(JSON.parse(localStorage.getItem(`${CHECKLIST_PREFIX}fp-race`) ?? "{}")).toMatchObject({ done: ["a0"] });
  });

  it("persistReconciled writes the reconciled state when nothing or other advice is stored", () => {
    persistReconciled("fp-new", "rotate", 2, 1);
    expect(readChecklist("fp-new")).toEqual({ key: "rotate", done: [], total: 3 });
    writeChecklist("fp-old", { key: "other", done: ["a0", "a1"], total: 2 });
    persistReconciled("fp-old", "rotate", 2, 1);
    expect(readChecklist("fp-old")).toEqual({ key: "rotate", done: [], total: 3 });
  });
});
