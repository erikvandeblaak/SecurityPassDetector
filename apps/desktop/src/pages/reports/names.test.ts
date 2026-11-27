import { describe, expect, it } from "vitest";
import { defaultRedactedTarget, EXPORT_FORMAT, EXPORT_KINDS, reportFileName, sortedCategories, splitPath } from "./names";

describe("report file names", () => {
  const day = new Date(2026, 10, 7, 9, 30);

  it("uses the local date and the right extension", () => {
    expect(reportFileName("html", day)).toBe("securitypassdetector-report-2026-11-07.html");
    expect(reportFileName("json", day)).toBe("securitypassdetector-report-2026-11-07.json");
    expect(reportFileName("csv", day)).toBe("securitypassdetector-report-2026-11-07.csv");
    expect(reportFileName("sarif", day)).toBe("securitypassdetector-report-2026-11-07.sarif");
  });

  it("exports PDF-ready output as HTML (there is no PDF engine)", () => {
    expect(EXPORT_FORMAT.pdf.format).toBe("html");
    expect(reportFileName("pdf", day)).toBe("securitypassdetector-report-2026-11-07-print.html");
  });

  it("maps every kind to a backend format", () => {
    for (const k of EXPORT_KINDS) expect(["html", "json", "csv", "sarif"]).toContain(EXPORT_FORMAT[k].format);
  });
});

describe("default redaction target", () => {
  it("inserts .redacted before the extension", () => {
    expect(defaultRedactedTarget("a/s.jsonl")).toEqual({ name: "s.redacted.jsonl", ext: "jsonl", path: "a/s.redacted.jsonl" });
  });

  it("drops .zst because the copy is written uncompressed", () => {
    expect(defaultRedactedTarget("/h/r.jsonl.zst")).toEqual({ name: "r.redacted.jsonl", ext: "jsonl", path: "/h/r.redacted.jsonl" });
  });

  it("handles Windows paths, dots in folders and missing extensions", () => {
    expect(defaultRedactedTarget("C:\\Users\\me\\.agent\\session.v2.md").path).toBe("C:\\Users\\me\\.agent\\session.v2.redacted.md");
    expect(defaultRedactedTarget("C:\\logs\\transcript")).toEqual({ name: "transcript.redacted.txt", ext: "txt", path: "C:\\logs\\transcript.redacted.txt" });
    expect(defaultRedactedTarget(".hidden").name).toBe(".hidden.redacted.txt");
    expect(defaultRedactedTarget("").name).toBe("transcript.redacted.txt");
  });

  it("never proposes the source path itself", () => {
    for (const p of ["a/s.jsonl", "s", "x.redacted.jsonl", "C:\\a\\b.txt"]) expect(defaultRedactedTarget(p).path).not.toBe(p);
  });

  it("splits paths", () => {
    expect(splitPath("a/b/c.txt")).toEqual({ dir: "a/b/", name: "c.txt" });
    expect(splitPath("c.txt")).toEqual({ dir: "", name: "c.txt" });
  });

  it("sorts categories by count, then name", () => {
    expect(sortedCategories({ b: 2, a: 2, c: 9 })).toEqual([
      ["c", 9],
      ["a", 2],
      ["b", 2],
    ]);
  });
});
