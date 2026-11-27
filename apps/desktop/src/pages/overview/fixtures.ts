// Synthetic findings for unit tests (masked placeholders only — never a real-looking token).

import type { Finding, RunInfo, Severity, Summary } from "../../lib/types";

let seq = 0;

export function finding(over: Partial<Finding> & { level?: Severity; score?: number } = {}): Finding {
  const { level, score, ...rest } = over;
  const sev = rest.severity ?? level ?? "medium";
  seq++;
  return {
    id: `f${seq}`,
    rule_id: "test-rule",
    rule_name: "Test rule",
    category: "api-keys",
    severity: sev,
    confidence: 0.9,
    confidence_level: "high",
    fingerprint: `fp${seq}`,
    masked: "test****mask",
    secret_len: 20,
    agent: "claude_code",
    area: "projects",
    location: { path: `/synthetic/s${seq}.jsonl`, line: 1, column: 1, byte_offset: 0 },
    origin: "user_input",
    exposure: "possibly_submitted_to_ai",
    privacy: false,
    remediation: "rotate",
    risk: { score: score ?? 50, level: level ?? sev, factors: [] },
    ...rest,
  };
}

export function summary(total = 0): Summary {
  return {
    total,
    unique_fingerprints: 0,
    by_severity: {},
    by_category: {},
    by_agent: {},
    by_origin: {},
    by_project: {},
    files_with_findings: 0,
    sessions_with_findings: 0,
    privacy_findings: 0,
    posture_score: 100,
  };
}

export function run(id: number, startedAt: string, total = 0, over: Partial<RunInfo> = {}): RunInfo {
  return {
    id,
    started_at: startedAt,
    finished_at: startedAt,
    mode: "full",
    files_scanned: 1,
    files_unchanged: 0,
    bytes: 0,
    findings: total,
    duration_ms: 10,
    cancelled: false,
    rules_version: "test",
    summary: summary(total),
    ...over,
  };
}
