// TypeScript mirror of the Rust payloads (spd-core model + desktop commands).
// Findings only ever carry a masked value and a keyed fingerprint — never a raw secret.

export type Severity = "critical" | "high" | "medium" | "low" | "info";
export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low", "info"];

export type ConfidenceLevel = "low" | "medium" | "high" | "very_high";
export type AgentId = "claude_code" | "codex" | "custom";
export type Origin =
  | "user_input"
  | "assistant_output"
  | "tool_call"
  | "tool_result"
  | "system"
  | "file_snapshot"
  | "unknown";
export type Exposure =
  | "possibly_submitted_to_ai"
  | "tool_output_exposure"
  | "assistant_generated"
  | "locally_detected"
  | "unknown";

export type RemediationStatus =
  | "new"
  | "investigating"
  | "confirmed"
  | "false_positive"
  | "accepted_risk"
  | "rotation_required"
  | "rotated"
  | "revoked"
  | "resolved";
export const STATUSES: RemediationStatus[] = [
  "new",
  "investigating",
  "confirmed",
  "false_positive",
  "accepted_risk",
  "rotation_required",
  "rotated",
  "revoked",
  "resolved",
];
export const CLOSED_STATUSES: RemediationStatus[] = ["false_positive", "accepted_risk", "rotated", "revoked", "resolved"];

export interface Location {
  path: string;
  line: number;
  column: number;
  byte_offset: number;
  json_path?: string;
  compressed?: boolean;
}

export interface RiskFactor {
  label: string;
  delta: number;
}

export interface Risk {
  score: number;
  level: Severity;
  factors: RiskFactor[];
}

export interface Finding {
  id: string;
  rule_id: string;
  rule_name: string;
  category: string;
  severity: Severity;
  confidence: number;
  confidence_level: ConfidenceLevel;
  fingerprint: string;
  masked: string;
  secret_len: number;
  agent: AgentId;
  area: string;
  location: Location;
  origin: Origin;
  exposure: Exposure;
  session_id?: string;
  project?: string;
  timestamp?: string;
  privacy: boolean;
  remediation: string;
  risk: Risk;
  notes?: string[];
}

export type IssueKind = "unreadable" | "malformed_record" | "partial_record" | "oversized" | "skipped" | "decompression";

export interface ScanIssue {
  path: string;
  line?: number;
  kind: IssueKind;
  message: string;
}

export interface Summary {
  total: number;
  unique_fingerprints: number;
  by_severity: Record<string, number>;
  by_category: Record<string, number>;
  by_agent: Record<string, number>;
  by_origin: Record<string, number>;
  by_project: Record<string, number>;
  files_with_findings: number;
  sessions_with_findings: number;
  privacy_findings: number;
  posture_score: number;
}

export interface RunInfo {
  id: number;
  started_at: string;
  finished_at: string;
  mode: string;
  files_scanned: number;
  files_unchanged: number;
  bytes: number;
  findings: number;
  duration_ms: number;
  cancelled: boolean;
  rules_version: string;
  summary: Summary;
}

export interface StatusEntry {
  fingerprint: string;
  status: RemediationStatus;
  note: string;
  updated_at: string;
}

export interface Snapshot {
  findings: Finding[];
  suppressed: number;
  summary: Summary;
  last_run: RunInfo | null;
  issues: ScanIssue[];
  statuses: StatusEntry[];
  /** fingerprint → [first seen, last seen] (ISO). */
  seen: Record<string, [string, string]>;
  runs: RunInfo[];
  demo: boolean;
}

export interface AreaSummary {
  id: string;
  agent: AgentId;
  label: string;
  path: string;
  exists: boolean;
  readable: boolean;
  files: number;
  bytes: number;
  sessions: number;
  compressed_files: number;
  last_modified: string | null;
  default_enabled: boolean;
  deep_only: boolean;
  description: string;
  skipped_links: number;
}

export interface SourceSummary {
  agent: AgentId;
  root: string;
  root_origin: string;
  exists: boolean;
  status: "supported" | "not_found" | "unreadable";
  areas: AreaSummary[];
  files: number;
  bytes: number;
  sessions: number;
  last_modified: string | null;
  format_hint: string;
}

export type ScanMode = "quick" | "full" | "deep" | "privacy";

export interface ScanOptions {
  mode: ScanMode;
  agents?: string[];
  areas?: string[];
  includeOptional?: boolean;
  project?: string;
  categories?: string[];
  customPaths?: string[];
  threads?: number;
}

export interface Progress {
  files_done: number;
  files_total: number;
  bytes_done: number;
  bytes_total: number;
  findings: number;
  elapsed_ms: number;
}

export interface ScanFinished {
  cancelled: boolean;
  filesScanned: number;
  filesUnchanged: number;
  bytesScanned: number;
  durationMs: number;
  findings: number;
  newHighRisk: number;
  issues: number;
}

export interface RuleInfo {
  id: string;
  name: string;
  category: string;
  severity: Severity;
  confidence: number;
  keywords: string[];
  validator: string;
  privacy: boolean;
  deep_only: boolean;
  remediation: string;
  description: string;
  origin: string;
  regex: string;
}

export interface Advice {
  key: string;
  title_en: string;
  title_nl: string;
  steps_en: string[];
  steps_nl: string[];
}

export interface FindingDetail {
  occurrences: Finding[];
  rule: RuleInfo | null;
  advice: Advice;
  alwaysEn: string[];
  alwaysNl: string[];
  status: StatusEntry | null;
  firstSeen: string | null;
  lastSeen: string | null;
}

export interface Exception {
  id: number;
  kind: "fingerprint" | "rule" | "path";
  value: string;
  reason: string;
  expires_at: string | null;
  created_at: string;
}

export interface RulesDto {
  rules: RuleInfo[];
  version: string;
  customPath: string;
  customText: string;
  error: string | null;
}

export interface ValidationResult {
  valid: boolean;
  rules: number;
  errors: string[];
}

export interface RedactionSummary {
  source: string;
  output: string;
  redactions: number;
  by_category: Record<string, number>;
  remaining_findings: number;
  valid_jsonl_records: [number, number] | null;
  warning: string;
}

export interface Diagnostics {
  dataDir: string;
  databaseBytes: number;
  keyPresent: boolean;
  rules: number;
  ruleError: string | null;
  runs: RunInfo[];
  issues: ScanIssue[];
  threads: number;
  os: string;
  arch: string;
  monitorRunning: boolean;
}

export interface MonitorStatus {
  running: boolean;
  watched: string[];
  events: number;
  scans: number;
  lastScan: string | null;
  lastError: string | null;
}

export interface AppInfo {
  version: string;
  rules_version: string;
  rules: number;
  data_dir: string;
  demo: boolean;
  platform: string;
  developer: string;
  website: string;
  user_rule_files: string[];
}

export type ReportFormat = "html" | "json" | "csv" | "sarif";
