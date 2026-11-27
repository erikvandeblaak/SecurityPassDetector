// Synthetic fixtures for unit tests. Values are obviously fake and already masked — never use
// real transcripts or real-looking tokens here.

import type { Finding, FindingDetail, Snapshot } from "../../lib/types";

let seq = 0;

export function makeFinding(over: Partial<Finding> = {}): Finding {
  seq += 1;
  return {
    id: `f${seq}`,
    rule_id: "test-token",
    rule_name: "Test token",
    category: "api-keys",
    severity: "high",
    confidence: 80,
    confidence_level: "high",
    fingerprint: `fp${seq}`,
    masked: "test…••••",
    secret_len: 24,
    agent: "claude_code",
    area: "projects",
    location: { path: "/synthetic/demo/session.jsonl", line: 3, column: 14, byte_offset: 120 },
    origin: "user_input",
    exposure: "possibly_submitted_to_ai",
    session_id: "session-a",
    project: "/work/demo-app",
    timestamp: "2026-01-10T10:00:00Z",
    privacy: false,
    remediation: "rotate",
    risk: { score: 70, level: "high", factors: [{ label: "Typed by the user", delta: 10 }] },
    ...over,
  };
}

export function makeSnapshot(findings: Finding[], over: Partial<Snapshot> = {}): Snapshot {
  return {
    findings,
    suppressed: 0,
    summary: {
      total: findings.length,
      unique_fingerprints: new Set(findings.map((f) => f.fingerprint)).size,
      by_severity: {},
      by_category: {},
      by_agent: {},
      by_origin: {},
      by_project: {},
      files_with_findings: 1,
      sessions_with_findings: 1,
      privacy_findings: 0,
      posture_score: 50,
    },
    last_run: null,
    issues: [],
    statuses: [],
    seen: {},
    runs: [],
    demo: true,
    ...over,
  };
}

export function makeDetail(occurrences: Finding[], over: Partial<FindingDetail> = {}): FindingDetail {
  return {
    occurrences,
    rule: {
      id: "test-token",
      name: "Test token",
      category: "api-keys",
      severity: "high",
      confidence: 80,
      keywords: ["token"],
      validator: "none",
      privacy: false,
      deep_only: false,
      remediation: "rotate",
      description: "Synthetic rule used in tests.",
      origin: "builtin",
      regex: "",
    },
    advice: { key: "rotate", title_en: "Rotate the token", title_nl: "Roteer het token", steps_en: ["Revoke it at the provider", "Issue a new one"], steps_nl: ["Trek het in", "Maak een nieuwe"] },
    alwaysEn: ["Check the access logs"],
    alwaysNl: ["Controleer de logboeken"],
    status: null,
    firstSeen: "2026-01-10T10:00:00Z",
    lastSeen: "2026-01-12T10:00:00Z",
    ...over,
  };
}
