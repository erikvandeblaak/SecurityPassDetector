// Pure helpers for the Rules page: filtering / grouping, parsing validation messages and
// client-side checks that mirror the backend's exception validation.

import { SEVERITIES, type Exception, type RuleInfo, type Severity } from "../../lib/types";

/** The example from rules/custom.toml, uncommented, as a starting point for the editor. */
export const CUSTOM_TEMPLATE = `# Your own rules: confidential project names, customer names, internal URLs, company identifiers.

[[rule]]
id = "acme-project-codename"
name = "Confidential project codename"
category = "confidential"
severity = "medium"
confidence = 80
regex = '''(?i)\\b(?:project[ -]?phoenix|operation[ -]?bluebird)\\b'''
keywords = ["phoenix", "bluebird"]
privacy = true
mask = "prefix"
reveal = 64
remediation = "confidential"
description = "Internal codename that must not leave the company."

[[rule]]
id = "acme-internal-url"
name = "Internal Acme URL"
category = "confidential"
severity = "low"
confidence = 90
regex = '''https?://[a-z0-9.\\-]+\\.acme-internal\\.example\\b[^\\s"']*'''
keywords = ["acme-internal"]
privacy = true
mask = "prefix"
reveal = 40
remediation = "confidential"
description = "Link to an internal system."
`;

/** The backend rejects rule files larger than this (bytes). */
export const RULE_FILE_LIMIT = 1024 * 1024;

export function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

export type RuleFlag = "all" | "privacy" | "deep" | "custom";

export interface RuleFilter {
  query: string;
  severity: Severity | "all";
  flag: RuleFlag;
}

/** Built-in rules have the origin `builtin:<file>`; everything else was loaded from disk. */
export function isCustomRule(r: Pick<RuleInfo, "origin">): boolean {
  return !r.origin.startsWith("builtin:");
}

export function filterRules(rules: readonly RuleInfo[], f: RuleFilter): RuleInfo[] {
  const q = f.query.trim().toLowerCase();
  return rules.filter((r) => {
    if (f.severity !== "all" && r.severity !== f.severity) return false;
    if (f.flag === "privacy" && !r.privacy) return false;
    if (f.flag === "deep" && !r.deep_only) return false;
    if (f.flag === "custom" && !isCustomRule(r)) return false;
    if (!q) return true;
    return (
      r.id.toLowerCase().includes(q) ||
      r.name.toLowerCase().includes(q) ||
      r.category.toLowerCase().includes(q) ||
      r.description.toLowerCase().includes(q) ||
      r.keywords.some((k) => k.toLowerCase().includes(q))
    );
  });
}

export interface RuleGroup {
  category: string;
  rules: RuleInfo[];
}

/** Groups by category (alphabetical); inside a group most severe first, then by name. */
export function groupByCategory(rules: readonly RuleInfo[]): RuleGroup[] {
  const map = new Map<string, RuleInfo[]>();
  for (const r of rules) {
    const list = map.get(r.category);
    if (list) list.push(r);
    else map.set(r.category, [r]);
  }
  const rank = (s: Severity) => SEVERITIES.indexOf(s);
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, list]) => ({
      category,
      rules: [...list].sort((a, b) => rank(a.severity) - rank(b.severity) || a.name.localeCompare(b.name)),
    }));
}

export interface RuleError {
  origin: string | null;
  ruleId: string | null;
  message: string;
}

const ERROR_WITH_ID = /^(.+?) \[([^\]]+)\]: ([\s\S]+)$/;
const ERROR_PLAIN = /^(.+?\.toml|ruleset): ([\s\S]+)$/;

/** Backend format: `origin [rule-id]: message` or `origin: message`. */
export function parseRuleError(raw: string): RuleError {
  const withId = raw.match(ERROR_WITH_ID);
  if (withId) return { origin: withId[1] ?? null, ruleId: withId[2] ?? null, message: withId[3] ?? raw };
  const plain = raw.match(ERROR_PLAIN);
  if (plain) return { origin: plain[1] ?? null, ruleId: null, message: plain[2] ?? raw };
  return { origin: null, ruleId: null, message: raw };
}

/** Errors grouped per rule id ("" = the file as a whole), in first-seen order. */
export function groupErrors(errors: readonly string[]): Array<{ ruleId: string; messages: string[] }> {
  const out: Array<{ ruleId: string; messages: string[] }> = [];
  for (const raw of errors) {
    const e = parseRuleError(raw);
    const id = e.ruleId ?? "";
    const g = out.find((x) => x.ruleId === id);
    if (g) g.messages.push(e.message);
    else out.push({ ruleId: id, messages: [e.message] });
  }
  return out;
}

export type ExceptionKind = Exception["kind"];
export type ExceptionProblem = "fingerprint" | "rule" | "path" | "expiry";

/** Mirrors `add_exception` in the backend so the user gets feedback before the round trip. */
export function exceptionProblem(kind: ExceptionKind, value: string, expires: string): ExceptionProblem | null {
  const v = value.trim();
  if (kind === "fingerprint" && !/^[0-9a-fA-F]{16}$/.test(v)) return "fingerprint";
  if (kind === "rule" && !/^[a-z0-9-]{1,64}$/.test(v)) return "rule";
  if (kind === "path" && (v.length === 0 || v.length > 1024)) return "path";
  if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) return "expiry";
  return null;
}

/** Expiry is stored as an ISO date or timestamp and compared lexically, like the backend does. */
export function isExpired(e: Pick<Exception, "expires_at">, now: Date = new Date()): boolean {
  if (!e.expires_at) return false;
  return e.expires_at < now.toISOString();
}
