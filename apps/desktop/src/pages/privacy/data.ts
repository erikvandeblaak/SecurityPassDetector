// Pure helpers for the Privacy Center. Inputs are masked findings; nothing here can recover a value.

import { SEV_RANK } from "../../lib/findings";
import type { Finding, Severity } from "../../lib/types";
import type { FindingFilter } from "../../store/app";

export type PrivacyKind = "personal" | "financial" | "infrastructure" | "other";
export const PRIVACY_KINDS: PrivacyKind[] = ["personal", "financial", "infrastructure", "other"];

const KIND_CATEGORY: Record<Exclude<PrivacyKind, "other">, string> = {
  personal: "personal-data",
  financial: "financial",
  infrastructure: "infrastructure",
};

/** Privacy-relevant: flagged by the rule, or in the personal-data / financial categories. */
export function isPrivacyFinding(f: Finding): boolean {
  return f.privacy || f.category === KIND_CATEGORY.personal || f.category === KIND_CATEGORY.financial;
}

export function privacyKind(f: Finding): PrivacyKind {
  if (f.category === KIND_CATEGORY.personal) return "personal";
  if (f.category === KIND_CATEGORY.financial) return "financial";
  if (f.category === KIND_CATEGORY.infrastructure) return "infrastructure";
  return "other";
}

export interface KindCount {
  findings: number;
  unique: number;
  /** Every finding of this kind carries the rule's privacy flag (so `privacy: true` is a safe filter). */
  allFlagged: boolean;
}

export function kindCounts(findings: Finding[]): Record<PrivacyKind, KindCount> {
  const sets: Record<PrivacyKind, Set<string>> = { personal: new Set(), financial: new Set(), infrastructure: new Set(), other: new Set() };
  const out: Record<PrivacyKind, KindCount> = {
    personal: { findings: 0, unique: 0, allFlagged: true },
    financial: { findings: 0, unique: 0, allFlagged: true },
    infrastructure: { findings: 0, unique: 0, allFlagged: true },
    other: { findings: 0, unique: 0, allFlagged: true },
  };
  for (const f of findings) {
    const k = privacyKind(f);
    out[k].findings++;
    if (!f.privacy) out[k].allFlagged = false;
    sets[k].add(f.fingerprint);
  }
  for (const k of PRIVACY_KINDS) out[k].unique = sets[k].size;
  return out;
}

/**
 * Findings Explorer filter for one kind. For the three named kinds the filter matches exactly the
 * counted findings; "other" has no category of its own and opens all privacy-flagged findings.
 */
export function kindFilter(kind: PrivacyKind, c: KindCount): FindingFilter {
  if (kind === "other") return { privacy: true };
  const category = [KIND_CATEGORY[kind]];
  return c.allFlagged ? { privacy: true, category } : { category };
}

export interface RuleGroup {
  ruleId: string;
  ruleName: string;
  category: string;
  kind: PrivacyKind;
  count: number;
  unique: number;
  sessions: number;
  projects: number;
  /** Highest risk level among the findings of this rule. */
  level: Severity;
  /** Up to three distinct masked examples. */
  samples: string[];
  allFlagged: boolean;
}

/** One entry per detection rule, most findings first. */
export function groupByRule(findings: Finding[], maxSamples = 3): RuleGroup[] {
  interface Acc extends RuleGroup {
    fps: Set<string>;
    sess: Set<string>;
    proj: Set<string>;
  }
  const m = new Map<string, Acc>();
  for (const f of findings) {
    let g = m.get(f.rule_id);
    if (!g) {
      g = {
        ruleId: f.rule_id,
        ruleName: f.rule_name,
        category: f.category,
        kind: privacyKind(f),
        count: 0,
        unique: 0,
        sessions: 0,
        projects: 0,
        level: f.risk.level,
        samples: [],
        allFlagged: true,
        fps: new Set(),
        sess: new Set(),
        proj: new Set(),
      };
      m.set(f.rule_id, g);
    }
    g.count++;
    if (!f.privacy) g.allFlagged = false;
    if (SEV_RANK[f.risk.level] > SEV_RANK[g.level]) g.level = f.risk.level;
    if (!g.fps.has(f.fingerprint)) {
      g.fps.add(f.fingerprint);
      if (g.samples.length < maxSamples && !g.samples.includes(f.masked)) g.samples.push(f.masked);
    }
    if (f.session_id) g.sess.add(f.session_id);
    if (f.project) g.proj.add(f.project);
  }
  return [...m.values()]
    .map(({ fps, sess, proj, ...g }) => ({ ...g, unique: fps.size, sessions: sess.size, projects: proj.size }))
    .sort((a, b) => b.count - a.count || a.ruleName.localeCompare(b.ruleName));
}

export function ruleFilter(g: RuleGroup): FindingFilter {
  return g.allFlagged ? { privacy: true, ruleId: g.ruleId } : { ruleId: g.ruleId };
}
