//! Hybrid detection: keyword prefilter → precompiled regex → secret extraction → validators,
//! entropy and placeholder / false-positive heuristics → overlap resolution.

use crate::model::Severity;
use crate::rules::{Rule, RuleSet, Validator};
use crate::validate;
use std::sync::Arc;

/// What to look for.
#[derive(Debug, Clone, Default)]
pub struct DetectOptions {
    /// Enable `deep_only` rules (high-entropy strings).
    pub deep: bool,
    /// Only privacy rules (personal data / confidential).
    pub privacy_only: bool,
    /// Skip privacy rules entirely.
    pub no_privacy: bool,
    /// Restrict to these categories (empty = all).
    pub categories: Vec<String>,
    /// Skip these rule ids.
    pub disabled_rules: Vec<String>,
    /// Minimum severity to report.
    pub min_severity: Option<Severity>,
}

/// A raw match inside one scanned text (byte offsets into that text).
#[derive(Debug, Clone, PartialEq)]
pub struct RawMatch {
    pub rule: usize,
    /// Secret span.
    pub start: usize,
    pub end: usize,
    pub confidence: u8,
    pub notes: Vec<&'static str>,
}

pub struct Detector {
    rules: Arc<RuleSet>,
    /// Rules that are reported.
    enabled: Vec<bool>,
    /// Rules that are evaluated: every rule except deep-only ones outside Deep Scan. Rules that
    /// are evaluated but not reported still take part in overlap resolution, so a filtered scan
    /// (e.g. Privacy Scan) never re-labels a password as an e-mail address.
    evaluated: Vec<bool>,
}

/// Ascending or descending digit run such as `0123456789` or `987654` (separators ignored).
fn is_digit_run(v: &str) -> bool {
    let d: Vec<i32> = v
        .chars()
        .filter_map(|c| c.to_digit(10))
        .map(|x| x as i32)
        .collect();
    if d.len() < 6 || v.chars().any(|c| c.is_alphabetic()) {
        return false;
    }
    let up = d.windows(2).all(|w| w[1] == (w[0] + 1) % 10);
    let down = d.windows(2).all(|w| w[1] == (w[0] + 9) % 10);
    up || down
}

/// Values that are certainly not a secret.
fn is_strong_placeholder(v: &str) -> bool {
    let t = v.trim();
    if t.is_empty() {
        return true;
    }
    let l = t.to_ascii_lowercase();
    const PREFIXES: &[&str] = &[
        "${",
        "$(",
        "$",
        "{{",
        "<",
        "%",
        "[",
        "{",
        "`",
        "process.env",
        "import.meta.env",
        "os.environ",
        "os.getenv",
        "getenv",
        "env(",
        "env.",
        "config(",
        "settings.",
        "request.",
        "self.",
        "this.",
        "secrets.",
        "vars.",
    ];
    if PREFIXES.iter().any(|p| l.starts_with(p)) {
        return true;
    }
    const CONTAINS: &[&str] = &[
        "your_",
        "your-",
        "yourpass",
        "yourtoken",
        "yourkey",
        "yoursecret",
        "changeme",
        "change_me",
        "change-me",
        "placeholder",
        "redacted",
        "xxxx",
        "****",
        "••",
        "replace_with",
        "replace-with",
        "replaceme",
        "insert_",
        "insert-your",
        "enter_your",
        "enter-your",
        "fill_in",
        "fill-in",
        "<your",
        "_here",
        "-here",
        "not_set",
        "notset",
        "todo",
        "fixme",
        "dummy_password",
        "example.com",
        "${",
        "{{",
    ];
    if CONTAINS.iter().any(|p| l.contains(p)) {
        return true;
    }
    if is_digit_run(t) {
        return true;
    }
    const EXACT: &[&str] = &[
        "password",
        "passwd",
        "pass",
        "pwd",
        "secret",
        "token",
        "key",
        "apikey",
        "api_key",
        "null",
        "none",
        "nil",
        "undefined",
        "true",
        "false",
        "string",
        "str",
        "number",
        "int",
        "integer",
        "bool",
        "boolean",
        "any",
        "object",
        "required",
        "optional",
        "empty",
        "test",
        "value",
        "unknown",
        "default",
        "hidden",
        "masked",
        "sensitive",
        "secure",
        "nullable",
        "text",
        "varchar",
        "char",
        "bytes",
        "uuid",
        "env",
        "...",
        "…",
        "n/a",
        "na",
        "tbd",
        "example",
        "sample",
        "foo",
        "bar",
        "baz",
        "foobar",
        "qwerty-placeholder",
        "self",
        "this",
    ];
    if EXACT.contains(&l.as_str()) {
        return true;
    }
    // A single repeated character ("aaaaaaaa", "00000000").
    let mut chars = t.chars();
    if let Some(first) = chars.next()
        && chars.all(|c| c == first)
    {
        return true;
    }
    false
}

/// Values that look like code references rather than literal secrets (only checked for
/// key/value rules, never for provider-format tokens).
fn looks_like_code(v: &str) -> bool {
    let t = v.trim();
    // function call: getPassword(), config.get("x")
    if let Some(p) = t.find('(') {
        let head = &t[..p];
        if !head.is_empty()
            && head
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == ':')
        {
            return true;
        }
    }
    // dotted identifier: settings.DB_PASSWORD, cfg.db.password
    if t.contains('.')
        && t.len() < 64
        && !t.chars().any(|c| c.is_ascii_digit())
        && t.split('.')
            .all(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphabetic() || c == '_'))
    {
        return true;
    }
    // type annotations / trailing code punctuation
    let l = t.to_ascii_lowercase();
    let stripped = l.trim_end_matches([';', ',', '?', '|']);
    if stripped != l
        && matches!(
            stripped,
            "string"
                | "str"
                | "number"
                | "boolean"
                | "bool"
                | "any"
                | "null"
                | "undefined"
                | "option<string>"
                | "secretstring"
                | "secret"
        )
    {
        return true;
    }
    if l.starts_with("option<") || l.starts_with("vec<") || l.starts_with("string?") {
        return true;
    }
    // ALL_CAPS_IDENTIFIER referencing another variable (e.g. PASSWORD=DB_PASSWORD)
    if t.len() >= 4 && t.chars().all(|c| c.is_ascii_uppercase() || c == '_') && t.contains('_') {
        return true;
    }
    false
}

/// Soft signals that the value is an example / test value. Lowers confidence, never drops it:
/// real credentials do end up in tests and docs.
fn soft_placeholder(v: &str) -> bool {
    let l = v.to_ascii_lowercase();
    [
        "example",
        "sample",
        "dummy",
        "fake",
        "demo",
        "mock",
        "lorem",
        "testtest",
        "test123",
        "1234567890",
        "abcdef",
    ]
    .iter()
    .any(|p| l.contains(p))
}

fn priority(rule: &Rule, confidence: u8) -> u32 {
    let sev = match rule.severity {
        Severity::Critical => 5,
        Severity::High => 4,
        Severity::Medium => 3,
        Severity::Low => 2,
        Severity::Info => 1,
    };
    // Specific formats (secret_group 0, i.e. the whole token) beat key/value heuristics.
    let specific = if rule.token { 1 } else { 0 };
    sev * 1000 + confidence as u32 * 2 + specific
}

impl Detector {
    pub fn new(rules: Arc<RuleSet>, opts: &DetectOptions) -> Self {
        let enabled = rules
            .rules()
            .iter()
            .map(|r| {
                if r.deep_only && !opts.deep {
                    return false;
                }
                if opts.privacy_only && !r.privacy {
                    return false;
                }
                if opts.no_privacy && r.privacy {
                    return false;
                }
                if !opts.categories.is_empty() && !opts.categories.iter().any(|c| c == &r.category)
                {
                    return false;
                }
                if opts.disabled_rules.iter().any(|d| d == &r.id) {
                    return false;
                }
                if let Some(min) = opts.min_severity
                    && r.severity < min
                {
                    return false;
                }
                true
            })
            .collect();
        let evaluated = rules
            .rules()
            .iter()
            .map(|r| !r.deep_only || opts.deep)
            .collect();
        Detector {
            rules,
            enabled,
            evaluated,
        }
    }

    pub fn rules(&self) -> &RuleSet {
        &self.rules
    }

    pub fn enabled_count(&self) -> usize {
        self.enabled.iter().filter(|b| **b).count()
    }

    /// Find possible secrets in `text`. Results are sorted by start offset and do not overlap.
    pub fn scan(&self, text: &str) -> Vec<RawMatch> {
        if text.len() < 6 {
            return Vec::new();
        }
        let mut cand = vec![false; self.rules.len()];
        self.rules.candidates(text, &mut cand);
        let mut found: Vec<(u32, RawMatch)> = Vec::new();
        for (i, rule) in self.rules.rules().iter().enumerate() {
            if !cand[i] || !self.evaluated[i] {
                continue;
            }
            for caps in rule.re.captures_iter(text) {
                // The configured group, else the first participating group (alternations), else 0.
                let m = if rule.secret_group == 0 {
                    caps.get(0)
                } else {
                    caps.get(rule.secret_group)
                        .or_else(|| (1..caps.len()).find_map(|g| caps.get(g)))
                };
                let Some(m) = m else { continue };
                let value = m.as_str();
                if value.is_empty() {
                    continue;
                }
                let Some((confidence, notes)) = self.evaluate(rule, value) else {
                    continue;
                };
                found.push((
                    priority(rule, confidence),
                    RawMatch {
                        rule: i,
                        start: m.start(),
                        end: m.end(),
                        confidence,
                        notes,
                    },
                ));
            }
        }
        let mut kept = resolve_overlaps(found);
        kept.retain(|m| self.enabled[m.rule]);
        kept
    }

    /// Validate a candidate; returns the adjusted confidence or `None` to drop it.
    fn evaluate(&self, rule: &Rule, value: &str) -> Option<(u8, Vec<&'static str>)> {
        let mut confidence = rule.confidence as i32;
        let mut notes = Vec::new();
        let key_value_rule = !rule.token;
        if key_value_rule {
            if is_strong_placeholder(value) || looks_like_code(value) {
                return None;
            }
        } else if is_strong_placeholder(value) && rule.validator == Validator::None {
            // Provider tokens rarely contain placeholder markers; if they do it's documentation.
            if value.contains("xxxx")
                || value.contains("****")
                || value.to_ascii_lowercase().contains("your")
            {
                return None;
            }
        }
        if rule.entropy_min > 0.0 && validate::shannon_entropy(value) < rule.entropy_min {
            return None;
        }
        let ok = match rule.validator {
            Validator::None => true,
            Validator::Luhn => validate::luhn(value),
            Validator::Iban => validate::iban(value),
            Validator::Bsn => validate::bsn(value),
            Validator::Jwt => validate::jwt(value),
            Validator::BasicAuth => validate::basic_auth(value),
            Validator::Complex => validate::complex(value),
            Validator::TokenLike => validate::token_like(value),
        };
        if !ok {
            return None;
        }
        if !matches!(
            rule.validator,
            Validator::None | Validator::Complex | Validator::TokenLike
        ) {
            confidence += 10;
            notes.push("checksum / structure valid");
        }
        if soft_placeholder(value) {
            confidence -= 30;
            notes.push("looks like an example or test value");
        }
        if rule.id == "high-entropy-string" && !high_entropy_shape(value) {
            return None;
        }
        Some((confidence.clamp(1, 100) as u8, notes))
    }
}

/// Extra shape checks for the generic entropy rule: mixed character classes, not a path, not hex
/// (git SHAs, digests), not a UUID.
fn high_entropy_shape(v: &str) -> bool {
    let has_upper = v.chars().any(|c| c.is_ascii_uppercase());
    let has_lower = v.chars().any(|c| c.is_ascii_lowercase());
    let has_digit = v.chars().any(|c| c.is_ascii_digit());
    let separators = v.chars().filter(|c| matches!(c, '/' | '-' | '_')).count();
    let is_hex = v.chars().all(|c| c.is_ascii_hexdigit());
    has_upper && has_lower && has_digit && separators <= 2 && !is_hex
}

/// Keep the highest-priority match where secret spans overlap.
fn resolve_overlaps(mut found: Vec<(u32, RawMatch)>) -> Vec<RawMatch> {
    found.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.start.cmp(&b.1.start)));
    let mut kept: Vec<RawMatch> = Vec::with_capacity(found.len());
    for (_, m) in found {
        if kept.iter().any(|k| m.start < k.end && m.end > k.start) {
            continue;
        }
        kept.push(m);
    }
    kept.sort_by_key(|m| m.start);
    kept
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testdata::canary;

    fn rules() -> Arc<RuleSet> {
        static R: std::sync::OnceLock<Arc<RuleSet>> = std::sync::OnceLock::new();
        R.get_or_init(|| Arc::new(RuleSet::builtin().unwrap()))
            .clone()
    }

    fn det(opts: DetectOptions) -> Detector {
        Detector::new(rules(), &opts)
    }

    fn ids(d: &Detector, text: &str) -> Vec<String> {
        d.scan(text)
            .iter()
            .map(|m| d.rules().get(m.rule).id.clone())
            .collect()
    }

    fn secret<'a>(d: &Detector, text: &'a str) -> Vec<&'a str> {
        d.scan(text).iter().map(|m| &text[m.start..m.end]).collect()
    }

    #[test]
    fn provider_tokens() {
        let d = det(DetectOptions::default());
        for (rule, value) in canary::provider_tokens() {
            let text = format!("export TOKEN_VALUE={value} && run");
            let got = ids(&d, &text);
            assert!(
                got.contains(&rule.to_string()),
                "{rule}: got {got:?} for {text}"
            );
            assert!(secret(&d, &text).contains(&value.as_str()), "{rule} span");
        }
    }

    #[test]
    fn passwords_in_many_syntaxes() {
        let d = det(DetectOptions::default());
        let pw = canary::password();
        let cases = [
            format!("DB_PASSWORD={pw}"),
            format!("export MYSQL_PWD={pw}"),
            format!("\"password\": \"{pw}\""),
            format!("password: {pw}"),
            format!("  db_password = '{pw}'"),
            format!("$password = \"{pw}\";"),
            format!("'password' => '{pw}',"),
            format!("define('DB_PASSWORD', '{pw}');"),
            format!("mysql -uroot -p{pw} app"),
            format!("sshpass -p {pw} ssh host"),
            format!("curl -u admin:{pw} https://api.internal.test"),
            format!("echo '{pw}' | sudo -S apt-get install x"),
            format!("tool --password={pw}"),
            format!("postgres://app:{pw}@db.internal:5432/app"),
            format!("Server=db;Database=app;User Id=sa;Password={pw};"),
            format!("$cred = ConvertTo-SecureString \"{pw}\" -AsPlainText -Force"),
            format!("wachtwoord = \"{pw}\""),
            format!("Connect to the db, password is {pw}"),
            format!("het wachtwoord is {pw}."),
        ];
        for c in cases {
            assert!(
                secret(&d, &c).contains(&pw.as_str()),
                "not found in: {c} -> {:?}",
                ids(&d, &c)
            );
        }
    }

    #[test]
    fn password_in_a_sentence_with_a_short_phrase_before_is() {
        let d = det(DetectOptions::default());
        // Invented passphrases, assembled from parts.
        let nl_pw = ["Herfst", "Soep", "9154k"].join("-");
        let en_pw = ["Lente", "Vla", "2267m"].join("-");
        let cases = [
            (
                format!("Het wachtwoord van de testserver is {nl_pw}"),
                &nl_pw,
            ),
            (
                format!("The password for the test server is {en_pw}"),
                &en_pw,
            ),
            (
                format!("The password for the test server is \"{en_pw}\"."),
                &en_pw,
            ),
            (
                format!("Het wachtwoord voor de beheerder is '{nl_pw}'!"),
                &nl_pw,
            ),
            (
                format!("het wachtwoord van de mailserver luidt {nl_pw}."),
                &nl_pw,
            ),
            (
                format!("The passphrase of the backup key was {en_pw}, change it"),
                &en_pw,
            ),
            (
                format!("the password for db01.intern is now {en_pw}"),
                &en_pw,
            ),
            (
                format!("The password for one two three four is {en_pw}"),
                &en_pw,
            ),
        ];
        for (text, pw) in cases {
            assert_eq!(
                ids(&d, &text),
                vec!["password-natural-language"],
                "rule for: {text}"
            );
            assert_eq!(secret(&d, &text), vec![pw.as_str()], "span for: {text}");
        }
    }

    #[test]
    fn placeholders_and_code_are_ignored() {
        let d = det(DetectOptions::default());
        for c in [
            "API_KEY=${API_KEY}",
            "PASSWORD=changeme",
            "TOKEN=<your-token-here>",
            "SECRET_KEY=process.env.SECRET",
            "password: string;",
            "password = getPassword()",
            "DB_PASSWORD=env('DB_PASSWORD')",
            "\"password\": \"********\"",
            "password: \"[REDACTED]\"",
            "PASSWORD=DB_PASSWORD_FROM_VAULT",
            "mysql -u root -p app",
            "curl -u $USER:$TOKEN https://x",
            "tool --password=$PASS",
            "echo hello | grep h",
            "git log -p",
            "commit 3f786850e387550fdab836ed7e6dc881de23001b",
            "id 123e4567-e89b-12d3-a456-426614174000",
            "C:/Users/someone/projects/demo/crates/secret-detector/src",
            "password = settings.DATABASE_PASSWORD",
            "the password is incorrect",
            "your password is required.",
            "password is Welcome (capital W)",
            "the pw is stored in the vault",
            "The password reset link is valid for 24 hours",
            "Het wachtwoord van de gebruiker is verlopen",
            "the password field is required",
            "your password for this account is stored in the keychain",
            "password policy is Strong-Enough-123",
            "The password manager is 1Password",
            "The password for the admin account is a secret we never log",
            "Het wachtwoord voor de server is niet bekend bij ons",
            "Het wachtwoord van de testserver is welkom",
            "Het wachtwoord van de database is het oude gebleven",
            "I forgot the password for staging. The new hostname is Web-Front-2291x",
            "The password for one two three four five is Lente-Vla-2267m",
            "The password for the\nserver is Lente-Vla-2267m",
            "pwd in the container is /srv/App-Data1",
        ] {
            let found: Vec<_> = ids(&d, c)
                .into_iter()
                .filter(|id| {
                    !matches!(
                        id.as_str(),
                        "email-address" | "internal-hostname" | "private-ipv4"
                    )
                })
                .collect();
            assert!(found.is_empty(), "false positive on {c:?}: {found:?}");
        }
    }

    #[test]
    fn example_values_get_lower_confidence() {
        let d = det(DetectOptions::default());
        let ex = "AKIAIOSFODNN7EXAMPLE";
        let m = d.scan(&format!("key {ex}"));
        assert_eq!(m.len(), 1);
        assert!(m[0].confidence < 70, "{}", m[0].confidence);
        assert!(m[0].notes.iter().any(|n| n.contains("example")));
    }

    #[test]
    fn private_keys_multiline_and_escaped() {
        let d = det(DetectOptions::default());
        let key = canary::private_key();
        assert_eq!(ids(&d, &key), vec!["pem-private-key"]);
        // As it appears inside a JSON string that was not decoded (literal \n).
        let escaped = key.replace('\n', "\\n");
        assert_eq!(ids(&d, &escaped), vec!["pem-private-key"]);
    }

    #[test]
    fn overlap_prefers_specific_rule() {
        let d = det(DetectOptions::default());
        let gh = canary::github_token();
        let got = ids(&d, &format!("GITHUB_TOKEN={gh}"));
        assert_eq!(got, vec!["github-token"]);
        // The password in a DB URI is not reported again as an e-mail address.
        let pw = canary::password();
        let got = ids(&d, &format!("mysql://root:{pw}@db.example.org/app"));
        assert_eq!(got, vec!["db-uri-password"], "{got:?}");
    }

    #[test]
    fn privacy_rules_and_validators() {
        let d = det(DetectOptions::default());
        assert!(ids(&d, "mijn bsn is 111222333").contains(&"bsn".into()));
        assert!(!ids(&d, "mijn bsn is 111222334").contains(&"bsn".into()));
        assert!(ids(&d, "card 4111 1111 1111 1111 exp").contains(&"credit-card".into()));
        assert!(!ids(&d, "order 4111 1111 1111 1112").contains(&"credit-card".into()));
        assert!(ids(&d, "IBAN NL91ABNA0417164300").contains(&"iban".into()));
        assert!(ids(&d, "mail jan.jansen@example.org now").contains(&"email-address".into()));
        let only_priv = det(DetectOptions {
            privacy_only: true,
            ..Default::default()
        });
        assert!(ids(&only_priv, &format!("x {}", canary::github_token())).is_empty());
        // A database password in a URI is never re-labelled as an e-mail address, even when the
        // database rule is not reported (Privacy Scan).
        let pw = canary::password();
        let uri = format!("postgres://app:{pw}@db.payments.internal:5432/app");
        assert!(
            !ids(&only_priv, &uri).contains(&"email-address".to_string()),
            "{:?}",
            ids(&only_priv, &uri)
        );
        assert!(ids(&only_priv, &uri).contains(&"internal-hostname".to_string()));
    }

    #[test]
    fn deep_only_entropy() {
        let normal = det(DetectOptions::default());
        let deep = det(DetectOptions {
            deep: true,
            ..Default::default()
        });
        let v = "value Zx8Qp2LmN7vR4tY9wK3sJ6hF1dG5bC0aXeUoIi end";
        assert!(ids(&normal, v).is_empty());
        assert_eq!(ids(&deep, v), vec!["high-entropy-string"]);
        assert!(
            ids(
                &deep,
                "sha 3f786850e387550fdab836ed7e6dc881de23001b3f786850"
            )
            .is_empty()
        );
    }

    proptest::proptest! {
        #[test]
        fn never_panics(s in "\\PC{0,400}") {
            let d = det(DetectOptions { deep: true, ..Default::default() });
            for m in d.scan(&s) {
                proptest::prop_assert!(m.start < m.end && m.end <= s.len());
                proptest::prop_assert!(s.is_char_boundary(m.start) && s.is_char_boundary(m.end));
            }
        }

        #[test]
        fn token_found_regardless_of_surroundings(prefix in "[a-z =:\"']{0,20}", suffix in "[ ;,\"'\n]{1,5}[a-z ]{0,20}") {
            let d = det(DetectOptions::default());
            let gh = canary::github_token();
            let text = format!("{prefix} {gh}{suffix}");
            let found = d.scan(&text).iter().any(|m| text[m.start..m.end] == *gh);
            proptest::prop_assert!(found, "{}", text);
        }
    }
}
