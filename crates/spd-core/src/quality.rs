//! Detection-quality evaluation on a labelled, fully synthetic corpus.
//!
//! The corpus covers true positives in many syntaxes (env, JSON, YAML, code, URLs, command lines,
//! escaped JSON, natural language, multi-line keys), true negatives and deliberate false-positive
//! challenges (placeholders, environment references, type annotations, hashes, UUIDs, docs).
//! Results describe THIS corpus only — they are not a general accuracy claim.

use crate::detect::Detector;
use crate::testdata::canary;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone)]
pub struct Case {
    pub text: String,
    /// Expected category, or `None` when nothing should be detected.
    pub expect: Option<&'static str>,
    /// Corpus label: tp, tn, fp-challenge, multiline, escaped, placeholder, corrupted, context.
    pub kind: &'static str,
}

fn c(text: impl Into<String>, expect: Option<&'static str>, kind: &'static str) -> Case {
    Case {
        text: text.into(),
        expect,
        kind,
    }
}

/// The labelled corpus.
pub fn corpus() -> Vec<Case> {
    let mut v = Vec::new();
    let cat_of = |rule: &str| -> &'static str {
        match rule {
            "aws-access-key-id"
            | "gcp-oauth-client-secret"
            | "digitalocean-token"
            | "azure-client-secret" => "cloud",
            "github-token" | "gitlab-token" | "npm-token" | "pypi-token" | "dockerhub-token"
            | "rubygems-api-key" | "jwt" => "authentication",
            "age-secret-key" => "private-keys",
            _ => "api-keys",
        }
    };
    // Provider tokens in several syntaxes.
    for (rule, tok) in canary::provider_tokens() {
        let cat = cat_of(rule);
        v.push(c(format!("export SERVICE_TOKEN={tok}"), Some(cat), "tp"));
        v.push(c(
            format!("{{\"credentials\": {{\"value\": \"{tok}\"}}}}"),
            Some(cat),
            "tp",
        ));
        v.push(c(
            format!("Use this key in the config: {tok} and restart."),
            Some(cat),
            "context",
        ));
    }
    // Passwords.
    let pw = canary::password();
    for t in [
        format!("\"password\": \"{pw}\""),
        format!("password: {pw}"),
        format!("$password = '{pw}';"),
        format!("sshpass -p {pw} ssh deploy@host"),
        format!("curl -u admin:{pw} https://api.example.org"),
        format!("echo '{pw}' | sudo -S systemctl restart app"),
        format!("tool --password={pw}"),
        format!("ConvertTo-SecureString \"{pw}\" -AsPlainText -Force"),
        format!("The wachtwoord is {pw} for the admin account"),
        format!("password is {pw}"),
        format!("SMTP_PASSWORD={pw}"),
        // A short phrase between the password word and "is" (preposition + at most four words).
        format!("Het wachtwoord van de testserver is {pw}"),
        format!("The password for the test server is {pw}"),
        format!("The password for the staging database is \"{pw}\"."),
        format!("Het wachtwoord voor de beheerder is '{pw}'!"),
        format!("Het wachtwoord van de mailserver luidt {pw}."),
    ] {
        v.push(c(t, Some("passwords"), "tp"));
    }
    // Databases.
    for t in [
        format!("postgres://app:{pw}@db.prod.example.org:5432/app"),
        format!("MONGO_URL=mongodb+srv://root:{pw}@cluster0.example.net/app"),
        format!("Server=sql01;Database=crm;User Id=sa;Password={pw};"),
        format!("mysql -h db -uroot -p{pw} shop"),
        format!("export PGPASSWORD={pw}"),
        format!("DB_PASSWORD={pw}"),
        format!("'password' => '{pw}',"),
    ] {
        v.push(c(t, Some("databases"), "tp"));
    }
    // Private keys: multi-line, escaped (as inside JSON), Windows line endings.
    let key = canary::private_key();
    v.push(c(key.clone(), Some("private-keys"), "multiline"));
    v.push(c(key.replace('\n', "\\n"), Some("private-keys"), "escaped"));
    v.push(c(
        key.replace('\n', "\r\n"),
        Some("private-keys"),
        "multiline",
    ));
    v.push(c(
        format!("{{\"content\":\"{}\"}}", key.replace('\n', "\\n")),
        Some("private-keys"),
        "escaped",
    ));
    // Truncated (corrupted) key: header + body without END still counts.
    let cut: String = key.chars().take(200).collect();
    v.push(c(cut, Some("private-keys"), "corrupted"));
    // Cloud secret with context.
    v.push(c(
        format!("AWS_SECRET_ACCESS_KEY={}", canary::aws_secret_access_key()),
        Some("cloud"),
        "context",
    ));
    // Personal / financial data.
    for (t, cat) in [
        ("BSN: 111222333", "personal-data"),
        ("het burgerservicenummer is 111.22.23.33", "personal-data"),
        ("IBAN NL91ABNA0417164300 t.n.v. J. Jansen", "financial"),
        ("card 4111 1111 1111 1111 exp 12/29", "financial"),
        ("bel 06-12345678 voor de afspraak", "personal-data"),
        ("contact: jan.jansen@example.org", "personal-data"),
    ] {
        v.push(c(t, Some(cat), "tp"));
    }
    // True negatives and false-positive challenges.
    for t in [
        "fn main() { println!(\"hello\"); }",
        "commit 3f786850e387550fdab836ed7e6dc881de23001b",
        "request id 123e4567-e89b-12d3-a456-426614174000",
        "sha256: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
        "API_KEY=${API_KEY}",
        "OPENAI_API_KEY=your_api_key_here",
        "PASSWORD=changeme",
        "TOKEN=<your-token>",
        "SECRET_KEY=process.env.SECRET_KEY",
        "password: string;",
        "const token = generateToken();",
        "password = getpass.getpass()",
        "DB_PASSWORD=${DB_PASSWORD:-}",
        "export SECRET_KEY=$(openssl rand -hex 32)",
        "PASSWORD_MIN_LENGTH=12",
        "token_type: bearer",
        "Authorization: Bearer <token>",
        "client_secret: \"\"",
        "\"password\": \"********\"",
        "api_key: [REDACTED]",
        "The password is incorrect, please try again.",
        "Your password is required.",
        "Reset your password via the link we sent.",
        "mysql -u root -p shop",
        "git log -p --stat",
        "curl -u $USER:$TOKEN https://api.example.org",
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
        "Use sk-... as the prefix for OpenAI keys",
        "Stripe keys start with sk_live_ or sk_test_.",
        "-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE\n-----END PUBLIC KEY-----",
        "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGb8QmJxCQ7pXzQ8 user@laptop",
        "version = \"1.2.3\"",
        "the order number is 4111 1111 1111 1112",
        "bsn veld is leeg",
        "C:/Users/someone/projects/demo/crates/secret-detector/src/lib.rs",
        "import { SecretManager } from '@aws-sdk/client-secrets-manager';",
        "let secret_name = config.secret_name;",
        "SECRET_NAME=my-app-secret",
        // Regressions found by scanning this repository with SPD itself (dogfooding):
        r#""age-secret-key" => "private-keys","#,
        "const ALNUM: &[u8] = b\"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789\";",
        "call 0123456789 for support",
        r#"assert!(masked.starts_with("-----BEGIN OPENSSH PRIVATE KEY-----"));"#,
        r#"regex = '''-----BEGIN OpenVPN Static key V1-----[\s\S]{20,}?'''"#,
        // Sentences about a password that do not contain one.
        "The password reset link is valid for 24 hours",
        "Het wachtwoord van de gebruiker is verlopen",
        "the password field is required",
        "your password for this account is stored in the keychain",
        "password policy is Strong-Enough-123",
        "The password manager is 1Password",
        "The password for the admin account is a secret we never log",
        "Het wachtwoord voor de server is niet bekend bij ons",
        "Het wachtwoord van de testserver is welkom",
        "The password for the test server is the same as before.",
        "Het wachtwoord van de database is het oude gebleven",
        "I forgot the password for staging. The new hostname is Web-Front-2291x",
        "pwd in the container is /srv/App-Data1",
    ] {
        let kind = if t.contains("${")
            || t.contains("your_")
            || t.contains("changeme")
            || t.contains("<")
            || t.contains("****")
            || t.contains("REDACTED")
        {
            "placeholder"
        } else {
            "fp-challenge"
        };
        v.push(c(t, None, kind));
    }
    v
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Score {
    pub tp: usize,
    pub fp: usize,
    pub fn_: usize,
    pub precision: f64,
    pub recall: f64,
    pub f1: f64,
}

impl Score {
    fn finish(&mut self) {
        self.precision = if self.tp + self.fp == 0 {
            1.0
        } else {
            self.tp as f64 / (self.tp + self.fp) as f64
        };
        self.recall = if self.tp + self.fn_ == 0 {
            1.0
        } else {
            self.tp as f64 / (self.tp + self.fn_) as f64
        };
        self.f1 = if self.precision + self.recall == 0.0 {
            0.0
        } else {
            2.0 * self.precision * self.recall / (self.precision + self.recall)
        };
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Miss {
    pub index: usize,
    pub kind: &'static str,
    pub expected: Option<&'static str>,
    pub detected: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct QualityReport {
    pub cases: usize,
    pub negatives: usize,
    pub true_negatives: usize,
    pub overall: Score,
    pub false_positive_rate: f64,
    pub false_negative_rate: f64,
    pub by_category: BTreeMap<String, Score>,
    pub misses: Vec<Miss>,
}

/// Evaluate a detector on the corpus. Informational detections (IP addresses, hostnames) are not
/// counted, since they are context rather than secrets.
pub fn evaluate(det: &Detector) -> QualityReport {
    let cases = corpus();
    let mut by: BTreeMap<String, Score> = BTreeMap::new();
    let mut misses = Vec::new();
    let (mut negatives, mut tn) = (0, 0);
    for (i, case) in cases.iter().enumerate() {
        let detected: BTreeSet<String> = det
            .scan(&case.text)
            .iter()
            .map(|m| det.rules().get(m.rule))
            .filter(|r| r.severity != crate::model::Severity::Info)
            .map(|r| r.category.clone())
            .collect();
        let mut ok = true;
        match case.expect {
            Some(exp) => {
                let s = by.entry(exp.to_string()).or_default();
                if detected.contains(exp) {
                    s.tp += 1;
                } else {
                    s.fn_ += 1;
                    ok = false;
                }
                for d in detected.iter().filter(|d| d.as_str() != exp) {
                    by.entry(d.clone()).or_default().fp += 1;
                    ok = false;
                }
            }
            None => {
                negatives += 1;
                if detected.is_empty() {
                    tn += 1;
                }
                for d in &detected {
                    by.entry(d.clone()).or_default().fp += 1;
                    ok = false;
                }
            }
        }
        if !ok {
            misses.push(Miss {
                index: i,
                kind: case.kind,
                expected: case.expect,
                detected: detected.into_iter().collect(),
            });
        }
    }
    let mut overall = Score::default();
    for s in by.values_mut() {
        s.finish();
        overall.tp += s.tp;
        overall.fp += s.fp;
        overall.fn_ += s.fn_;
    }
    overall.finish();
    let fp_neg = negatives - tn;
    QualityReport {
        cases: cases.len(),
        negatives,
        true_negatives: tn,
        false_positive_rate: if negatives == 0 {
            0.0
        } else {
            fp_neg as f64 / negatives as f64
        },
        false_negative_rate: 1.0 - overall.recall,
        overall,
        by_category: by,
        misses,
    }
}

/// Markdown table for docs and `spd selftest --quality`.
pub fn to_markdown(r: &QualityReport) -> String {
    let mut s = String::from(
        "| Category | TP | FP | FN | Precision | Recall | F1 |\n|---|---:|---:|---:|---:|---:|---:|\n",
    );
    for (cat, x) in &r.by_category {
        s.push_str(&format!(
            "| {cat} | {} | {} | {} | {:.3} | {:.3} | {:.3} |\n",
            x.tp, x.fp, x.fn_, x.precision, x.recall, x.f1
        ));
    }
    let o = &r.overall;
    s.push_str(&format!(
        "| **overall** | {} | {} | {} | **{:.3}** | **{:.3}** | **{:.3}** |\n\n",
        o.tp, o.fp, o.fn_, o.precision, o.recall, o.f1
    ));
    s.push_str(&format!(
        "{} cases ({} negatives / false-positive challenges). False-positive rate on negatives: {:.3}. False-negative rate: {:.3}.\n",
        r.cases, r.negatives, r.false_positive_rate, r.false_negative_rate
    ));
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::detect::DetectOptions;
    use crate::rules::RuleSet;
    use std::sync::Arc;

    #[test]
    fn corpus_quality_floor() {
        let det = Detector::new(
            Arc::new(RuleSet::builtin().unwrap()),
            &DetectOptions::default(),
        );
        let r = evaluate(&det);
        let cases = corpus();
        let detail: Vec<String> = r
            .misses
            .iter()
            .map(|m| {
                format!(
                    "#{} [{}] expected {:?} got {:?}: {:.80}",
                    m.index, m.kind, m.expected, m.detected, cases[m.index].text
                )
            })
            .collect();
        println!("{}", to_markdown(&r));
        println!("{}", detail.join("\n"));
        assert!(
            r.misses.is_empty() || r.overall.recall >= 0.97,
            "recall {:.3}\n{}",
            r.overall.recall,
            detail.join("\n")
        );
        assert!(
            r.overall.precision >= 0.95,
            "precision {:.3}\n{}",
            r.overall.precision,
            detail.join("\n")
        );
        assert!(
            r.false_positive_rate <= 0.06,
            "fp rate {:.3}\n{}",
            r.false_positive_rate,
            detail.join("\n")
        );
    }
}
