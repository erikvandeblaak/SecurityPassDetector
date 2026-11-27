import { describe, expect, it } from "vitest";
import { finding } from "../overview/fixtures";
import { groupByRule, isPrivacyFinding, kindCounts, kindFilter, privacyKind, ruleFilter } from "./data";

const findings = [
  finding({ rule_id: "email-address", rule_name: "E-mail address", category: "personal-data", privacy: true, fingerprint: "e1", masked: "a***@example.test", session_id: "s1", project: "/p/a", level: "low" }),
  finding({ rule_id: "email-address", rule_name: "E-mail address", category: "personal-data", privacy: true, fingerprint: "e1", masked: "a***@example.test", session_id: "s2", project: "/p/a", level: "low" }),
  finding({ rule_id: "email-address", rule_name: "E-mail address", category: "personal-data", privacy: true, fingerprint: "e2", masked: "b***@example.test", session_id: "s2", project: "/p/b", level: "medium" }),
  finding({ rule_id: "iban", rule_name: "IBAN", category: "financial", privacy: false, fingerprint: "i1", masked: "NL**************00", level: "high" }),
  finding({ rule_id: "private-ipv4", rule_name: "Private IPv4 address", category: "infrastructure", privacy: true, fingerprint: "ip1", masked: "10.*.*.5" }),
  finding({ rule_id: "custom-pii", rule_name: "Custom", category: "confidential", privacy: true, fingerprint: "c1" }),
  finding({ rule_id: "aws", rule_name: "Cloud key", category: "cloud", privacy: false, fingerprint: "k1" }),
];

describe("privacy data", () => {
  const privacy = findings.filter(isPrivacyFinding);

  it("selects privacy-flagged findings and the personal / financial categories", () => {
    expect(privacy).toHaveLength(6);
    expect(privacy.some((f) => f.rule_id === "aws")).toBe(false);
    expect(privacy.map(privacyKind)).toEqual(["personal", "personal", "personal", "financial", "infrastructure", "other"]);
  });

  it("counts findings and unique values per kind", () => {
    const k = kindCounts(privacy);
    expect(k.personal).toEqual({ findings: 3, unique: 2, allFlagged: true });
    expect(k.financial).toEqual({ findings: 1, unique: 1, allFlagged: false });
    expect(k.infrastructure.findings).toBe(1);
    expect(k.other.findings).toBe(1);
  });

  it("builds filters that match the counted findings", () => {
    const k = kindCounts(privacy);
    expect(kindFilter("personal", k.personal)).toEqual({ privacy: true, category: ["personal-data"] });
    // The IBAN finding is not privacy-flagged, so the privacy filter would hide it.
    expect(kindFilter("financial", k.financial)).toEqual({ category: ["financial"] });
    expect(kindFilter("other", k.other)).toEqual({ privacy: true });
  });

  it("groups by rule with unique counts, spread and masked samples", () => {
    const rules = groupByRule(privacy);
    expect(rules.map((r) => r.ruleId)).toEqual(["email-address", "custom-pii", "iban", "private-ipv4"]);
    expect(rules[0]).toMatchObject({ count: 3, unique: 2, sessions: 2, projects: 2, level: "medium", kind: "personal", samples: ["a***@example.test", "b***@example.test"], allFlagged: true });
    expect(ruleFilter(rules[0]!)).toEqual({ privacy: true, ruleId: "email-address" });
    const iban = rules.find((r) => r.ruleId === "iban");
    expect(iban && ruleFilter(iban)).toEqual({ ruleId: "iban" });
    expect(Object.keys(rules[0]!)).not.toContain("fps");
  });

  it("limits the number of samples", () => {
    const many = Array.from({ length: 10 }, (_, i) => finding({ rule_id: "r", privacy: true, fingerprint: `x${i}`, masked: `m***${i}` }));
    expect(groupByRule(many, 3)[0]?.samples).toHaveLength(3);
    expect(groupByRule([])).toEqual([]);
  });
});
