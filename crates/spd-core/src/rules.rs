//! Rule loading and validation. Built-in rules are compiled into the binary from `rules/*.toml`.

use crate::model::Severity;
use aho_corasick::{AhoCorasick, AhoCorasickBuilder, MatchKind};
use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::Path;

/// Version of the built-in rule set (bump when rules change).
pub const RULES_VERSION: &str = "2026.11.1";

/// Maximum compiled size of one rule regex (protects against malicious rule files).
const REGEX_SIZE_LIMIT: usize = 2 * 1024 * 1024;
const MAX_RULES: usize = 2_000;
const MAX_KEYWORDS: usize = 64;

pub const BUILTIN_FILES: &[(&str, &str)] = &[
    (
        "passwords.toml",
        include_str!("../../../rules/passwords.toml"),
    ),
    (
        "api-keys.toml",
        include_str!("../../../rules/api-keys.toml"),
    ),
    ("cloud.toml", include_str!("../../../rules/cloud.toml")),
    (
        "databases.toml",
        include_str!("../../../rules/databases.toml"),
    ),
    (
        "private-keys.toml",
        include_str!("../../../rules/private-keys.toml"),
    ),
    (
        "authentication.toml",
        include_str!("../../../rules/authentication.toml"),
    ),
    (
        "infrastructure.toml",
        include_str!("../../../rules/infrastructure.toml"),
    ),
    (
        "financial.toml",
        include_str!("../../../rules/financial.toml"),
    ),
    (
        "personal-data.toml",
        include_str!("../../../rules/personal-data.toml"),
    ),
    ("custom.toml", include_str!("../../../rules/custom.toml")),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Validator {
    None,
    Luhn,
    Iban,
    Bsn,
    Jwt,
    BasicAuth,
    /// At least three character classes, or two with length >= 12: separates real passwords from
    /// ordinary words in natural-language rules.
    Complex,
    /// Contains a digit, or both upper- and lowercase letters: rejects slugs and identifiers
    /// such as `private-keys` or `my-app-secret` in generic key/value rules.
    TokenLike,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MaskStyle {
    /// Show a few leading (and for tokens trailing) characters.
    Edges,
    /// Show only leading characters (URLs, passwords).
    Prefix,
    /// Show only a label (private keys, seed phrases).
    Label,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
struct RuleDef {
    id: String,
    name: String,
    category: String,
    severity: String,
    #[serde(default = "default_confidence")]
    confidence: u8,
    regex: String,
    #[serde(default)]
    secret_group: usize,
    #[serde(default)]
    keywords: Vec<String>,
    #[serde(default)]
    entropy_min: f64,
    #[serde(default)]
    validator: String,
    #[serde(default)]
    mask: String,
    #[serde(default = "default_reveal")]
    reveal: usize,
    #[serde(default)]
    privacy: bool,
    #[serde(default)]
    deep_only: bool,
    /// Fixed vendor token format (default: true when `secret_group` is 0). Token rules skip the
    /// code-reference heuristics that key/value rules use.
    #[serde(default)]
    token: Option<bool>,
    #[serde(default)]
    remediation: String,
    #[serde(default)]
    description: String,
}

fn default_confidence() -> u8 {
    70
}
fn default_reveal() -> usize {
    4
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct RuleFile {
    #[serde(default)]
    rule: Vec<RuleDef>,
}

/// A compiled rule.
#[derive(Debug, Clone)]
pub struct Rule {
    pub id: String,
    pub name: String,
    pub category: String,
    pub severity: Severity,
    pub confidence: u8,
    pub re: Regex,
    pub secret_group: usize,
    pub keywords: Vec<String>,
    pub entropy_min: f64,
    pub validator: Validator,
    pub mask: MaskStyle,
    pub reveal: usize,
    pub privacy: bool,
    pub deep_only: bool,
    pub token: bool,
    pub remediation: String,
    pub description: String,
    /// File the rule came from (`builtin:passwords.toml` or a path).
    pub origin: String,
}

/// Public, serializable description of a rule (no compiled state).
#[derive(Debug, Clone, Serialize)]
pub struct RuleInfo {
    pub id: String,
    pub name: String,
    pub category: String,
    pub severity: Severity,
    pub confidence: u8,
    pub keywords: Vec<String>,
    pub validator: Validator,
    pub privacy: bool,
    pub deep_only: bool,
    pub remediation: String,
    pub description: String,
    pub origin: String,
    pub regex: String,
}

impl Rule {
    pub fn info(&self) -> RuleInfo {
        RuleInfo {
            id: self.id.clone(),
            name: self.name.clone(),
            category: self.category.clone(),
            severity: self.severity,
            confidence: self.confidence,
            keywords: self.keywords.clone(),
            validator: self.validator,
            privacy: self.privacy,
            deep_only: self.deep_only,
            remediation: self.remediation.clone(),
            description: self.description.clone(),
            origin: self.origin.clone(),
            regex: self.re.as_str().to_string(),
        }
    }
}

/// A problem found while loading rules.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RuleError {
    pub origin: String,
    pub rule_id: Option<String>,
    pub message: String,
}

impl std::fmt::Display for RuleError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match &self.rule_id {
            Some(id) => write!(f, "{} [{}]: {}", self.origin, id, self.message),
            None => write!(f, "{}: {}", self.origin, self.message),
        }
    }
}

/// The compiled rule set with a keyword prefilter.
#[derive(Debug)]
pub struct RuleSet {
    rules: Vec<Rule>,
    prefilter: Option<AhoCorasick>,
    /// For each prefilter pattern: the rules that use it.
    keyword_rules: Vec<Vec<usize>>,
    /// Rules without keywords (always evaluated).
    always: Vec<usize>,
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && !id.starts_with('-')
}

fn compile(def: RuleDef, origin: &str) -> Result<Rule, RuleError> {
    let err = |m: String| RuleError {
        origin: origin.to_string(),
        rule_id: Some(def.id.clone()),
        message: m,
    };
    if !valid_id(&def.id) {
        return Err(err("id must be 1-64 chars of a-z, 0-9 and '-'".into()));
    }
    if def.name.trim().is_empty() || def.name.len() > 120 {
        return Err(err("name must be 1-120 characters".into()));
    }
    if !valid_id(&def.category) {
        return Err(err("category must be kebab-case".into()));
    }
    let severity = Severity::parse(&def.severity)
        .ok_or_else(|| err(format!("unknown severity '{}'", def.severity)))?;
    if def.confidence > 100 {
        return Err(err("confidence must be 0-100".into()));
    }
    if def.regex.is_empty() || def.regex.len() > 4096 {
        return Err(err("regex must be 1-4096 characters".into()));
    }
    let re = RegexBuilder::new(&def.regex)
        .size_limit(REGEX_SIZE_LIMIT)
        .dfa_size_limit(REGEX_SIZE_LIMIT * 2)
        .build()
        .map_err(|e| err(format!("invalid regex: {e}")))?;
    if def.secret_group >= re.captures_len() {
        return Err(err(format!(
            "secret_group {} but the regex has only {} group(s)",
            def.secret_group,
            re.captures_len() - 1
        )));
    }
    if !(0.0..=8.0).contains(&def.entropy_min) {
        return Err(err("entropy_min must be between 0 and 8".into()));
    }
    if def.keywords.len() > MAX_KEYWORDS {
        return Err(err(format!("at most {MAX_KEYWORDS} keywords")));
    }
    if def.keywords.iter().any(|k| k.is_empty() || k.len() > 64) {
        return Err(err("keywords must be 1-64 characters".into()));
    }
    let validator = match def.validator.as_str() {
        "" | "none" => Validator::None,
        "luhn" => Validator::Luhn,
        "iban" => Validator::Iban,
        "bsn" => Validator::Bsn,
        "jwt" => Validator::Jwt,
        "basic-auth" => Validator::BasicAuth,
        "complex" => Validator::Complex,
        "token-like" => Validator::TokenLike,
        other => return Err(err(format!("unknown validator '{other}'"))),
    };
    let mask = match def.mask.as_str() {
        "" | "edges" => MaskStyle::Edges,
        "prefix" => MaskStyle::Prefix,
        "label" => MaskStyle::Label,
        other => return Err(err(format!("unknown mask style '{other}'"))),
    };
    if def.reveal > 128 {
        return Err(err("reveal must be <= 128".into()));
    }
    Ok(Rule {
        id: def.id,
        name: def.name,
        category: def.category,
        severity,
        confidence: def.confidence,
        re,
        secret_group: def.secret_group,
        keywords: def
            .keywords
            .iter()
            .map(|k| k.to_ascii_lowercase())
            .collect(),
        entropy_min: def.entropy_min,
        validator,
        mask,
        reveal: def.reveal,
        privacy: def.privacy,
        deep_only: def.deep_only,
        token: def.token.unwrap_or(def.secret_group == 0),
        remediation: if def.remediation.is_empty() {
            "generic".into()
        } else {
            def.remediation
        },
        description: def.description,
        origin: origin.to_string(),
    })
}

/// Parse and compile one TOML rule file. Returns the rules that compiled and every error.
pub fn parse_rule_file(text: &str, origin: &str) -> (Vec<Rule>, Vec<RuleError>) {
    let file: RuleFile = match toml::from_str(text) {
        Ok(f) => f,
        Err(e) => {
            return (
                Vec::new(),
                vec![RuleError {
                    origin: origin.to_string(),
                    rule_id: None,
                    message: format!("TOML: {e}"),
                }],
            );
        }
    };
    let mut rules = Vec::new();
    let mut errors = Vec::new();
    for def in file.rule {
        match compile(def, origin) {
            Ok(r) => rules.push(r),
            Err(e) => errors.push(e),
        }
    }
    (rules, errors)
}

impl RuleSet {
    /// The built-in rules only.
    pub fn builtin() -> Result<Self, Vec<RuleError>> {
        Self::load(&[])
    }

    /// Built-in rules plus extra rule files. Any error makes loading fail (fail closed: a broken
    /// custom rule file must not silently reduce coverage).
    pub fn load(extra: &[&Path]) -> Result<Self, Vec<RuleError>> {
        let mut all = Vec::new();
        let mut errors = Vec::new();
        for (name, text) in BUILTIN_FILES {
            let (r, e) = parse_rule_file(text, &format!("builtin:{name}"));
            all.extend(r);
            errors.extend(e);
        }
        for path in extra {
            let origin = path.display().to_string();
            match read_rule_file(path) {
                Ok(text) => {
                    let (r, e) = parse_rule_file(&text, &origin);
                    all.extend(r);
                    errors.extend(e);
                }
                Err(message) => errors.push(RuleError {
                    origin,
                    rule_id: None,
                    message,
                }),
            }
        }
        if !errors.is_empty() {
            return Err(errors);
        }
        Self::from_rules(all)
    }

    pub fn from_rules(rules: Vec<Rule>) -> Result<Self, Vec<RuleError>> {
        let mut errors = Vec::new();
        if rules.len() > MAX_RULES {
            errors.push(RuleError {
                origin: "ruleset".into(),
                rule_id: None,
                message: format!("too many rules ({} > {MAX_RULES})", rules.len()),
            });
        }
        let mut seen = HashSet::new();
        for r in &rules {
            if !seen.insert(r.id.clone()) {
                errors.push(RuleError {
                    origin: r.origin.clone(),
                    rule_id: Some(r.id.clone()),
                    message: "duplicate rule id".into(),
                });
            }
        }
        if !errors.is_empty() {
            return Err(errors);
        }
        let mut patterns: Vec<String> = Vec::new();
        let mut keyword_rules: Vec<Vec<usize>> = Vec::new();
        let mut always = Vec::new();
        for (i, r) in rules.iter().enumerate() {
            if r.keywords.is_empty() {
                always.push(i);
            }
            for k in &r.keywords {
                match patterns.iter().position(|p| p == k) {
                    Some(pi) => keyword_rules[pi].push(i),
                    None => {
                        patterns.push(k.clone());
                        keyword_rules.push(vec![i]);
                    }
                }
            }
        }
        let prefilter = if patterns.is_empty() {
            None
        } else {
            Some(
                AhoCorasickBuilder::new()
                    .ascii_case_insensitive(true)
                    .match_kind(MatchKind::Standard)
                    .build(&patterns)
                    .map_err(|e| {
                        vec![RuleError {
                            origin: "ruleset".into(),
                            rule_id: None,
                            message: format!("keyword prefilter: {e}"),
                        }]
                    })?,
            )
        };
        Ok(RuleSet {
            rules,
            prefilter,
            keyword_rules,
            always,
        })
    }

    pub fn rules(&self) -> &[Rule] {
        &self.rules
    }

    pub fn get(&self, idx: usize) -> &Rule {
        &self.rules[idx]
    }

    pub fn by_id(&self, id: &str) -> Option<&Rule> {
        self.rules.iter().find(|r| r.id == id)
    }

    pub fn len(&self) -> usize {
        self.rules.len()
    }

    pub fn is_empty(&self) -> bool {
        self.rules.is_empty()
    }

    /// Mark in `out` (len = rules) the rules whose keywords occur in `text`, plus keyword-less rules.
    pub fn candidates(&self, text: &str, out: &mut [bool]) {
        out.iter_mut().for_each(|b| *b = false);
        for &i in &self.always {
            out[i] = true;
        }
        if let Some(ac) = &self.prefilter {
            for m in ac.find_overlapping_iter(text) {
                for &ri in &self.keyword_rules[m.pattern().as_usize()] {
                    out[ri] = true;
                }
            }
        }
    }
}

fn read_rule_file(path: &Path) -> Result<String, String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("cannot read: {e}"))?;
    if meta.len() > 4 * 1024 * 1024 {
        return Err("rule file larger than 4 MiB".into());
    }
    std::fs::read_to_string(path).map_err(|e| format!("cannot read: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtin_rules_compile() {
        let rs = RuleSet::builtin().unwrap_or_else(|e| {
            panic!(
                "{}",
                e.iter()
                    .map(|x| x.to_string())
                    .collect::<Vec<_>>()
                    .join("\n")
            )
        });
        assert!(rs.len() >= 80, "only {} rules", rs.len());
    }

    #[test]
    fn rejects_bad_rules() {
        let cases = [
            (
                "[[rule]]\nid='Bad Id'\nname='x'\ncategory='x'\nseverity='low'\nregex='a'",
                "id",
            ),
            (
                "[[rule]]\nid='a'\nname='x'\ncategory='x'\nseverity='nope'\nregex='a'",
                "severity",
            ),
            (
                "[[rule]]\nid='a'\nname='x'\ncategory='x'\nseverity='low'\nregex='('",
                "invalid regex",
            ),
            (
                "[[rule]]\nid='a'\nname='x'\ncategory='x'\nseverity='low'\nregex='a'\nsecret_group=3",
                "secret_group",
            ),
            (
                "[[rule]]\nid='a'\nname='x'\ncategory='x'\nseverity='low'\nregex='a'\nvalidator='x'",
                "validator",
            ),
            (
                "[[rule]]\nid='a'\nname='x'\ncategory='x'\nseverity='low'\nregex='a'\nunknown=1",
                "TOML",
            ),
            // Catastrophically large regex (repetition blow-up) is refused by the size limit.
            (
                "[[rule]]\nid='a'\nname='x'\ncategory='x'\nseverity='low'\nregex='(?:\\w{100}){100}'",
                "invalid regex",
            ),
        ];
        for (text, needle) in cases {
            let (r, e) = parse_rule_file(text, "test");
            assert!(r.is_empty(), "accepted: {text}");
            assert!(
                e.iter()
                    .any(|x| x.message.contains(needle) || x.message.starts_with(needle)),
                "{text}: {e:?}"
            );
        }
    }

    #[test]
    fn duplicate_ids_rejected() {
        let t = "[[rule]]\nid='a'\nname='x'\ncategory='x'\nseverity='low'\nregex='a'\n";
        let (mut r, _) = parse_rule_file(t, "one");
        let (r2, _) = parse_rule_file(t, "two");
        r.extend(r2);
        assert!(RuleSet::from_rules(r).is_err());
    }

    #[test]
    fn prefilter_selects_rules() {
        let rs = RuleSet::builtin().unwrap_or_else(|_| panic!("builtin"));
        let mut c = vec![false; rs.len()];
        rs.candidates("nothing special here", &mut c);
        let gh = rs
            .rules()
            .iter()
            .position(|r| r.id == "github-token")
            .unwrap_or(usize::MAX);
        assert!(!c[gh]);
        rs.candidates("token GHP_abc", &mut c);
        assert!(c[gh], "case-insensitive keyword");
    }
}
