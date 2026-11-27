import { describe, expect, it } from "vitest";
import type { AreaSummary, SourceSummary } from "../../lib/types";
import {
  agentEnabled,
  areaEnabled,
  areaKind,
  buildScanOptions,
  EMPTY_SELECTION,
  parseSelection,
  selectedAreas,
  selectionTotals,
  serializeSelection,
  withAgent,
  withArea,
} from "./selection";

function area(id: string, over: Partial<AreaSummary> = {}): AreaSummary {
  return {
    id,
    agent: id.startsWith("codex") ? "codex" : "claude_code",
    label: id,
    path: `/x/${id}`,
    exists: true,
    readable: true,
    files: 10,
    bytes: 1000,
    sessions: 2,
    compressed_files: 0,
    last_modified: null,
    default_enabled: true,
    deep_only: false,
    description: "",
    skipped_links: 0,
    ...over,
  };
}

function source(agent: SourceSummary["agent"], areas: AreaSummary[], status: SourceSummary["status"] = "supported"): SourceSummary {
  return { agent, root: `/x/${agent}`, root_origin: "default", exists: status !== "not_found", status, areas, files: 0, bytes: 0, sessions: 0, last_modified: null, format_hint: "jsonl" };
}

const SOURCES: SourceSummary[] = [
  source("claude_code", [area("claude.projects"), area("claude.settings", { default_enabled: false })]),
  source("codex", [area("codex.sessions"), area("codex.sqlite", { default_enabled: false, deep_only: true })]),
];

describe("scan selection persistence", () => {
  it("round-trips through JSON", () => {
    const s = withArea(withAgent(EMPTY_SELECTION, "codex", false), "claude.settings", true);
    expect(parseSelection(serializeSelection(s))).toEqual(s);
  });

  it("falls back to defaults on missing or corrupt input", () => {
    for (const raw of [null, undefined, "", "not json", "[]", "42", '"x"', "null"]) {
      expect(parseSelection(raw)).toEqual(EMPTY_SELECTION);
    }
  });

  it("drops entries that are not id → boolean", () => {
    const parsed = parseSelection(JSON.stringify({ agents: { codex: "no", claude_code: false, "bad key!": true }, areas: ["x"], extra: 1 }));
    expect(parsed).toEqual({ agents: { claude_code: false }, areas: {} });
  });

  it("does not mutate the previous selection", () => {
    const next = withArea(EMPTY_SELECTION, "claude.settings", true);
    expect(EMPTY_SELECTION.areas).toEqual({});
    expect(next.areas).toEqual({ "claude.settings": true });
  });
});

describe("scan selection semantics", () => {
  it("defaults: agents on, areas follow default_enabled", () => {
    expect(agentEnabled(EMPTY_SELECTION, "codex")).toBe(true);
    expect(areaEnabled(EMPTY_SELECTION, area("a"))).toBe(true);
    expect(areaEnabled(EMPTY_SELECTION, area("a", { default_enabled: false }))).toBe(false);
  });

  it("classifies areas", () => {
    expect(areaKind(area("a"))).toBe("default");
    expect(areaKind(area("a", { default_enabled: false }))).toBe("optin");
    expect(areaKind(area("a", { default_enabled: false, deep_only: true }))).toBe("deep");
  });

  it("selects only default areas by default", () => {
    expect(selectedAreas(EMPTY_SELECTION, SOURCES, "full")).toEqual(["claude.projects", "codex.sessions"]);
  });

  it("includes a ticked deep-only area in Deep Scan only", () => {
    const s = withArea(EMPTY_SELECTION, "codex.sqlite", true);
    expect(selectedAreas(s, SOURCES, "full")).not.toContain("codex.sqlite");
    expect(selectedAreas(s, SOURCES, "deep")).toContain("codex.sqlite");
  });

  it("excludes disabled and missing agents", () => {
    const s = withAgent(EMPTY_SELECTION, "codex", false);
    expect(selectedAreas(s, SOURCES, "full")).toEqual(["claude.projects"]);
    const missing = [source("claude_code", [area("claude.projects")], "not_found")];
    expect(selectedAreas(EMPTY_SELECTION, missing, "full")).toEqual([]);
  });

  it("builds scan options with explicit agents and areas", () => {
    const s = withAgent(withArea(EMPTY_SELECTION, "claude.settings", true), "codex", false);
    expect(buildScanOptions(s, SOURCES, "quick", { threads: 4, categories: ["passwords"] })).toEqual({
      mode: "quick",
      agents: ["claude_code"],
      areas: ["claude.projects", "claude.settings"],
      threads: 4,
      categories: ["passwords"],
    });
  });

  it("omits automatic threads and empty categories, and returns null when nothing is selected", () => {
    expect(buildScanOptions(EMPTY_SELECTION, SOURCES, "full", { threads: 0, categories: [] })).toEqual({
      mode: "full",
      agents: ["claude_code", "codex"],
      areas: ["claude.projects", "codex.sessions"],
    });
    const none = withAgent(withAgent(EMPTY_SELECTION, "codex", false), "claude_code", false);
    expect(buildScanOptions(none, SOURCES, "full")).toBeNull();
  });

  it("totals the metadata of the selection", () => {
    expect(selectionTotals(EMPTY_SELECTION, SOURCES, "full")).toEqual({ agents: 2, areas: 2, files: 20, bytes: 2000, sessions: 4 });
  });
});
