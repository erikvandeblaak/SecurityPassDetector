import { describe, expect, it } from "vitest";
import { clampStep, isEditingTarget, postureRating, progressFraction, progressRate, severityCount, stepForKey, STEPS, toggleIn } from "./wizard";

describe("wizard navigation", () => {
  it("has seven steps ending with the overview", () => {
    expect(STEPS).toHaveLength(7);
    expect(STEPS[0]).toBe("welcome");
    expect(STEPS[6]).toBe("overview");
  });

  it("clamps step indexes", () => {
    expect(clampStep(-3)).toBe(0);
    expect(clampStep(99)).toBe(6);
    expect(clampStep(2.9)).toBe(2);
    expect(clampStep(Number.NaN)).toBe(0);
  });

  it("maps arrow keys to steps and respects the bounds", () => {
    expect(stepForKey("ArrowRight", 0, true)).toBe(1);
    expect(stepForKey("ArrowRight", 6, true)).toBeNull();
    expect(stepForKey("ArrowRight", 2, false)).toBeNull();
    expect(stepForKey("ArrowLeft", 2, false)).toBe(1);
    expect(stepForKey("ArrowLeft", 0, true)).toBeNull();
    expect(stepForKey("PageDown", 1, true)).toBe(2);
    expect(stepForKey("a", 1, true)).toBeNull();
  });

  it("leaves arrow keys to form controls", () => {
    const input = document.createElement("input");
    const radio = document.createElement("button");
    radio.setAttribute("role", "radio");
    expect(isEditingTarget(input)).toBe(true);
    expect(isEditingTarget(document.createElement("select"))).toBe(true);
    expect(isEditingTarget(radio)).toBe(true);
    expect(isEditingTarget(document.createElement("button"))).toBe(false);
    expect(isEditingTarget(null)).toBe(false);
  });
});

describe("scan progress", () => {
  const p = { files_done: 5, files_total: 10, bytes_done: 3 * 1048576, bytes_total: 12 * 1048576, findings: 0, elapsed_ms: 1500 };

  it("prefers bytes, falls back to files, and is null when unknown", () => {
    expect(progressFraction(p)).toBe(0.25);
    expect(progressFraction({ ...p, bytes_total: 0 })).toBe(0.5);
    expect(progressFraction({ ...p, bytes_total: 0, files_total: 0 })).toBeNull();
    expect(progressFraction(null)).toBeNull();
    expect(progressFraction({ ...p, bytes_done: 99 * 1048576 })).toBe(1);
  });

  it("computes the live rate in MB/s", () => {
    expect(progressRate(p)).toBe(2);
    expect(progressRate({ ...p, elapsed_ms: 0 })).toBe(0);
    expect(progressRate(null)).toBe(0);
  });
});

describe("overview helpers", () => {
  it("rates the posture score", () => {
    expect(postureRating(100)).toBe("strong");
    expect(postureRating(85)).toBe("strong");
    expect(postureRating(84)).toBe("moderate");
    expect(postureRating(59)).toBe("weak");
    expect(postureRating(0)).toBe("critical");
  });

  it("reads severity counts from sparse maps", () => {
    expect(severityCount({ high: 3 }, "high")).toBe(3);
    expect(severityCount({ high: 3 }, "critical")).toBe(0);
    expect(severityCount(undefined, "low")).toBe(0);
  });

  it("toggles categories while keeping the canonical order", () => {
    const all = ["a", "b", "c"] as const;
    expect(toggleIn(all, ["a", "c"], "b")).toEqual(["a", "b", "c"]);
    expect(toggleIn(all, ["a", "c"], "a")).toEqual(["c"]);
  });
});
