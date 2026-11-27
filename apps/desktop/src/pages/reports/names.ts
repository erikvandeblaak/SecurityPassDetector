// File-name helpers for report export and the Safe Redaction tool. Pure string handling: no
// filesystem access happens in the webview.

import type { ReportFormat } from "../../lib/types";

/** What the user can export. "pdf" is print-ready HTML: there is no separate PDF engine. */
export type ExportKind = "html" | "pdf" | "json" | "csv" | "sarif";
export const EXPORT_KINDS: readonly ExportKind[] = ["html", "pdf", "json", "csv", "sarif"];

export const EXPORT_FORMAT: Record<ExportKind, { format: ReportFormat; ext: string }> = {
  html: { format: "html", ext: "html" },
  pdf: { format: "html", ext: "html" },
  json: { format: "json", ext: "json" },
  csv: { format: "csv", ext: "csv" },
  sarif: { format: "sarif", ext: "sarif" },
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** e.g. `securitypassdetector-report-2026-11-27.html` (local date). */
export function reportFileName(kind: ExportKind, now: Date = new Date()): string {
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const suffix = kind === "pdf" ? "-print" : "";
  return `securitypassdetector-report-${day}${suffix}.${EXPORT_FORMAT[kind].ext}`;
}

/** Splits a Windows or POSIX path into its directory (with trailing separator) and file name. */
export function splitPath(path: string): { dir: string; name: string } {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return i < 0 ? { dir: "", name: path } : { dir: path.slice(0, i + 1), name: path.slice(i + 1) };
}

export interface RedactedTarget {
  /** Suggested file name: `<name>.redacted.<ext>`. */
  name: string;
  ext: string;
  /** Suggested full path, next to the source file. */
  path: string;
}

/**
 * Default output for a redacted copy, mirroring `redact::default_output` in the engine:
 * `s.jsonl` → `s.redacted.jsonl`, `r.jsonl.zst` → `r.redacted.jsonl` (the copy is written
 * uncompressed), no extension → `.redacted.txt`.
 */
export function defaultRedactedTarget(source: string): RedactedTarget {
  const { dir, name: raw } = splitPath(source);
  let name = raw || "transcript";
  if (name.toLowerCase().endsWith(".zst") && name.length > 4) name = name.slice(0, -4);
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 && dot < name.length - 1 ? name.slice(dot + 1) : "txt";
  const out = `${stem}.redacted.${ext}`;
  return { name: out, ext, path: `${dir}${out}` };
}

/** Redactions per category, largest first. */
export function sortedCategories(by: Record<string, number>): Array<[string, number]> {
  return Object.entries(by).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
