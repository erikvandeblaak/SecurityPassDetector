// Typed wrappers around the Tauri commands. The frontend has no direct filesystem, shell or
// network access; every operation goes through these validated backend commands.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AppInfo,
  Diagnostics,
  Exception,
  FindingDetail,
  MonitorStatus,
  Progress,
  RedactionSummary,
  RemediationStatus,
  ReportFormat,
  RulesDto,
  ScanFinished,
  ScanOptions,
  Snapshot,
  SourceSummary,
  ValidationResult,
} from "./types";

/** True when running inside the Tauri webview (false in unit tests / plain browser). */
export function inTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!inTauri()) return Promise.reject(new Error("Backend not available (not running inside the desktop app)."));
  return invoke<T>(cmd, args);
}

export const api = {
  appInfo: () => call<AppInfo>("app_info"),
  setDemo: (enabled: boolean) => call<boolean>("set_demo", { enabled }),
  discover: () => call<SourceSummary[]>("discover"),
  startScan: (options: ScanOptions) => call<void>("start_scan", { options }),
  cancelScan: () => call<void>("cancel_scan"),
  scanRunning: () => call<boolean>("scan_running"),
  snapshot: () => call<Snapshot>("snapshot"),
  findingDetail: (id: string) => call<FindingDetail>("finding_detail", { id }),
  setStatus: (fingerprints: string[], status: RemediationStatus, note = "") =>
    call<number>("set_status", { fingerprints, status, note }),
  exceptions: () => call<Exception[]>("exceptions"),
  addException: (kind: Exception["kind"], value: string, reason: string, expiresAt?: string) =>
    call<number>("add_exception", { kind, value, reason, expiresAt: expiresAt ?? null }),
  removeException: (id: number) => call<boolean>("remove_exception", { id }),
  listRules: () => call<RulesDto>("list_rules"),
  validateCustomRules: (text: string) => call<ValidationResult>("validate_custom_rules", { text }),
  saveCustomRules: (text: string) => call<ValidationResult>("save_custom_rules", { text }),
  exportReport: (format: ReportFormat, path: string) => call<string>("export_report", { format, path }),
  redactCopy: (source: string, output: string) => call<RedactionSummary>("redact_copy", { source, output }),
  openInEditor: (id: string) => call<void>("open_in_editor", { id }),
  revealInFolder: (id: string) => call<void>("reveal_in_folder", { id }),
  diagnostics: () => call<Diagnostics>("diagnostics"),
  purgeData: () => call<void>("purge_data"),
  getSetting: (key: string) => call<string | null>("get_setting", { key }),
  setSetting: (key: string, value: string) => call<void>("set_setting", { key, value }),
  monitorStart: (debounceMs?: number) => call<MonitorStatus>("monitor_start", { debounceMs: debounceMs ?? null }),
  monitorStop: () => call<MonitorStatus>("monitor_stop"),
  monitorStatus: () => call<MonitorStatus>("monitor_status"),
};

export function onProgress(cb: (p: Progress) => void): Promise<UnlistenFn> {
  if (!inTauri()) return Promise.resolve(() => {});
  return listen<Progress>("scan://progress", (e) => cb(e.payload));
}

export function onScanFinished(cb: (r: ScanFinished) => void): Promise<UnlistenFn> {
  if (!inTauri()) return Promise.resolve(() => {});
  return listen<ScanFinished>("scan://finished", (e) => cb(e.payload));
}

export function onScanError(cb: (msg: string) => void): Promise<UnlistenFn> {
  if (!inTauri()) return Promise.resolve(() => {});
  return listen<string>("scan://error", (e) => cb(e.payload));
}

export function onMonitorScan(cb: (p: { scans: number; lastScan: string | null; filesScanned: number; newHighRisk: number }) => void): Promise<UnlistenFn> {
  if (!inTauri()) return Promise.resolve(() => {});
  return listen<{ scans: number; lastScan: string | null; filesScanned: number; newHighRisk: number }>("monitor://scan", (e) => cb(e.payload));
}

/** Native dialogs (plugin-dialog). Return null when cancelled or outside Tauri. */
export async function saveDialog(defaultName: string, ext: string): Promise<string | null> {
  if (!inTauri()) return null;
  const { save } = await import("@tauri-apps/plugin-dialog");
  return save({ defaultPath: defaultName, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
}

export async function openFileDialog(): Promise<string | null> {
  if (!inTauri()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: false, directory: false, filters: [{ name: "Transcripts", extensions: ["jsonl", "json", "md", "txt", "log", "zst"] }] });
  return typeof r === "string" ? r : null;
}

export async function openDirDialog(): Promise<string | null> {
  if (!inTauri()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: false, directory: true });
  return typeof r === "string" ? r : null;
}

/** Human-readable message from an invoke rejection. */
export function errMsg(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "Unexpected error";
}
