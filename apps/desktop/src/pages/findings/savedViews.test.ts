import { beforeEach, describe, expect, it } from "vitest";
import { MAX_VIEWS, VIEWS_KEY, loadViews, makeView, parseViews, sanitizeExtra, sanitizeFilter, saveViews, serializeViews } from "./savedViews";

describe("saved views", () => {
  beforeEach(() => localStorage.clear());

  it("round-trips a view definition", () => {
    const view = makeView("  Open criticals  ", "all", { severity: ["critical"], status: ["new"], project: "/w/a", from: "2026-01-01" }, { exposure: ["unknown"], rules: ["r1", "r2"] }, "v1");
    expect(view.name).toBe("Open criticals");
    expect(parseViews(serializeViews([view]))).toEqual([view]);
  });

  it("never persists the free-text search or unknown keys", () => {
    const raw = { search: "something typed", severity: ["high"], findings: [{ masked: "x" }], bogus: 1 };
    const view = makeView("v", "unique", raw, {}, "v1");
    expect(view.filter).toEqual({ severity: ["high"] });
    expect(serializeViews([view])).not.toContain("something typed");
  });

  it("drops invalid enum values, bad dates and non-string entries", () => {
    expect(sanitizeFilter({ severity: ["high", "nuclear"], agent: "codex", status: ["rotated", 5], from: "yesterday", to: "2026-02-03", privacy: "yes", category: ["cloud", 3, ""] })).toEqual({
      severity: ["high"],
      status: ["rotated"],
      to: "2026-02-03",
      category: ["cloud"],
    });
    expect(sanitizeExtra({ exposure: ["locally_detected", "nope"], projects: [], rules: "r1" })).toEqual({ exposure: ["locally_detected"] });
    expect(sanitizeFilter(null)).toEqual({});
    expect(sanitizeExtra([1, 2])).toEqual({});
  });

  it("tolerates malformed storage", () => {
    expect(parseViews(null)).toEqual([]);
    expect(parseViews("{not json")).toEqual([]);
    expect(parseViews('{"a":1}')).toEqual([]);
    expect(parseViews(JSON.stringify([null, 3, { id: "", name: "x" }, { id: "ok", name: " " }, { id: "ok", name: "Kept", mode: "weird" }]))).toEqual([
      { id: "ok", name: "Kept", mode: "unique", filter: {}, extra: {} },
    ]);
  });

  it("stores only definitions in localStorage and caps the number of views", () => {
    const many = Array.from({ length: MAX_VIEWS + 5 }, (_, i) => makeView(`View ${i}`, "unique", { severity: ["low"] }, {}, `id${i}`));
    saveViews(many);
    const stored = localStorage.getItem(VIEWS_KEY) ?? "";
    expect(Object.keys(JSON.parse(stored)[0] as object).sort()).toEqual(["extra", "filter", "id", "mode", "name"]);
    expect(loadViews()).toHaveLength(MAX_VIEWS);
    expect(loadViews()[0]?.name).toBe("View 0");
  });
});
