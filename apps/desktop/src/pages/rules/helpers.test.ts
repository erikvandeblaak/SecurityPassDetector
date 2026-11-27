import { describe, expect, it } from "vitest";
import type { RuleInfo } from "../../lib/types";
import { CUSTOM_TEMPLATE, exceptionProblem, filterRules, groupByCategory, groupErrors, isCustomRule, isExpired, parseRuleError, utf8Length } from "./helpers";

function rule(over: Partial<RuleInfo>): RuleInfo {
  return {
    id: "r",
    name: "Rule",
    category: "api-keys",
    severity: "high",
    confidence: 80,
    keywords: [],
    validator: "none",
    privacy: false,
    deep_only: false,
    remediation: "",
    description: "",
    origin: "builtin:api-keys.toml",
    regex: "x",
    ...over,
  };
}

const RULES: RuleInfo[] = [
  rule({ id: "aws-key", name: "AWS access key", category: "cloud", severity: "critical", keywords: ["AKIA"] }),
  rule({ id: "email", name: "E-mail address", category: "personal-data", severity: "low", privacy: true }),
  rule({ id: "b64-blob", name: "Encoded blob", category: "api-keys", severity: "medium", deep_only: true }),
  rule({ id: "acme", name: "Acme codename", category: "confidential", severity: "medium", origin: "C:\\data\\rules\\custom.toml", privacy: true }),
  rule({ id: "gh-token", name: "GitHub token", category: "api-keys", severity: "critical" }),
];

describe("rule filtering and grouping", () => {
  const all = { query: "", severity: "all", flag: "all" } as const;

  it("searches id, name, category, description and keywords", () => {
    expect(filterRules(RULES, { ...all, query: "akia" }).map((r) => r.id)).toEqual(["aws-key"]);
    expect(filterRules(RULES, { ...all, query: "  GITHUB " }).map((r) => r.id)).toEqual(["gh-token"]);
    expect(filterRules(RULES, { ...all, query: "personal" }).map((r) => r.id)).toEqual(["email"]);
    expect(filterRules(RULES, { ...all, query: "zzz" })).toEqual([]);
  });

  it("filters by severity and flags", () => {
    expect(filterRules(RULES, { ...all, severity: "critical" }).map((r) => r.id)).toEqual(["aws-key", "gh-token"]);
    expect(filterRules(RULES, { ...all, flag: "privacy" }).map((r) => r.id)).toEqual(["email", "acme"]);
    expect(filterRules(RULES, { ...all, flag: "deep" }).map((r) => r.id)).toEqual(["b64-blob"]);
    expect(filterRules(RULES, { ...all, flag: "custom" }).map((r) => r.id)).toEqual(["acme"]);
  });

  it("tells built-in from custom rules by origin", () => {
    expect(isCustomRule({ origin: "builtin:custom.toml" })).toBe(false);
    expect(isCustomRule({ origin: "/home/u/rules/custom.toml" })).toBe(true);
  });

  it("groups by category with the most severe rule first", () => {
    const groups = groupByCategory(RULES);
    expect(groups.map((g) => g.category)).toEqual(["api-keys", "cloud", "confidential", "personal-data"]);
    expect(groups[0]?.rules.map((r) => r.id)).toEqual(["gh-token", "b64-blob"]);
  });
});

describe("rule validation messages", () => {
  it("parses the backend error formats", () => {
    expect(parseRuleError("custom.toml [my-rule]: regex too large")).toEqual({ origin: "custom.toml", ruleId: "my-rule", message: "regex too large" });
    expect(parseRuleError("custom.toml: expected `=` at line 3")).toEqual({ origin: "custom.toml", ruleId: null, message: "expected `=` at line 3" });
    expect(parseRuleError("C:\\data\\rules\\custom.toml [a-b]: bad: thing")).toEqual({ origin: "C:\\data\\rules\\custom.toml", ruleId: "a-b", message: "bad: thing" });
    expect(parseRuleError("something else")).toEqual({ origin: null, ruleId: null, message: "something else" });
  });

  it("groups errors per rule", () => {
    expect(groupErrors(["custom.toml [a]: one", "custom.toml: file", "custom.toml [a]: two"])).toEqual([
      { ruleId: "a", messages: ["one", "two"] },
      { ruleId: "", messages: ["file"] },
    ]);
  });

  it("ships a template that is plain TOML text with raw regex strings", () => {
    expect(CUSTOM_TEMPLATE.match(/\[\[rule\]\]/g)).toHaveLength(2);
    expect(CUSTOM_TEMPLATE).toContain("regex = '''(?i)\\b(?:project[ -]?phoenix|operation[ -]?bluebird)\\b'''");
    expect(utf8Length("é€")).toBe(5);
  });
});

describe("exception input", () => {
  it("mirrors the backend validation", () => {
    expect(exceptionProblem("fingerprint", "0123456789abcdef", "")).toBeNull();
    expect(exceptionProblem("fingerprint", "0123", "")).toBe("fingerprint");
    expect(exceptionProblem("fingerprint", "0123456789abcdeg", "")).toBe("fingerprint");
    expect(exceptionProblem("rule", "aws-access-key", "")).toBeNull();
    expect(exceptionProblem("rule", "AWS key", "")).toBe("rule");
    expect(exceptionProblem("path", "  ", "")).toBe("path");
    expect(exceptionProblem("path", "tests/fixtures", "2027-01-31")).toBeNull();
    expect(exceptionProblem("path", "tests/fixtures", "31-01-2027")).toBe("expiry");
  });

  it("detects expiry like the backend (lexical ISO comparison)", () => {
    const now = new Date("2026-11-27T12:00:00Z");
    expect(isExpired({ expires_at: null }, now)).toBe(false);
    expect(isExpired({ expires_at: "2026-11-27" }, now)).toBe(true);
    expect(isExpired({ expires_at: "2026-11-28" }, now)).toBe(false);
  });
});
