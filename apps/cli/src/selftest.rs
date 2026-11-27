//! Security self-audit: scan synthetic canary credentials in an isolated temporary profile and
//! verify that no canary appears unmasked in the database, reports, CLI JSON or redacted copies.

use crate::exit;
use crate::output::Out;
use anyhow::Result;
use spd_core::detect::{DetectOptions, Detector};
use spd_core::fingerprint::FingerprintKey;
use spd_core::model::Agent;
use spd_core::report::{self, Format};
use spd_core::rules::RuleSet;
use spd_core::scan::{self, ScanRequest};
use spd_core::scanfile::Limits;
use spd_core::sources::AgentRoot;
use spd_core::store::Store;
use spd_core::testdata::{self, canary};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

struct Check {
    name: &'static str,
    ok: bool,
    detail: String,
}

fn leaks(text: &str) -> Vec<String> {
    canary::leak_needles()
        .into_iter()
        .filter(|n| text.contains(n.as_str()))
        .map(|n| format!("{}…", &n[..4.min(n.len())]))
        .collect()
}

fn files_leaks(dir: &Path) -> Vec<String> {
    let mut found = Vec::new();
    for e in walkdir_files(dir) {
        if let Ok(bytes) = std::fs::read(&e) {
            let t = String::from_utf8_lossy(&bytes);
            if !leaks(&t).is_empty() {
                found.push(e.display().to_string());
            }
        }
    }
    found
}

fn walkdir_files(dir: &Path) -> Vec<std::path::PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        if let Ok(rd) = std::fs::read_dir(&d) {
            for e in rd.flatten() {
                let p = e.path();
                if p.is_dir() {
                    stack.push(p);
                } else {
                    out.push(p);
                }
            }
        }
    }
    out
}

pub fn run(out: &Out) -> Result<u8> {
    let tmp = std::env::temp_dir().join(format!("spd-selftest-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    let home = tmp.join("home");
    let data = tmp.join("data");
    std::fs::create_dir_all(&data)?;
    testdata::write_claude_home(&home.join("claude"))?;
    testdata::write_codex_home(&home.join("codex"))?;
    testdata::write_compressed_rollout(&home.join("codex"))?;
    let mut checks = Vec::new();
    let rules =
        Arc::new(RuleSet::builtin().map_err(|e| anyhow::anyhow!("{} rule errors", e.len()))?);
    let key = FingerprintKey::load_or_create(&data.join("fingerprint.spd-key"))?;
    let req = ScanRequest {
        roots: Some(vec![
            AgentRoot {
                agent: Agent::ClaudeCode,
                path: home.join("claude"),
                origin: "selftest".into(),
            },
            AgentRoot {
                agent: Agent::Codex,
                path: home.join("codex"),
                origin: "selftest".into(),
            },
        ]),
        ..Default::default()
    };
    let r = scan::run(
        &req,
        rules.clone(),
        &key,
        &Default::default(),
        &|_| {},
        &AtomicBool::new(false),
    );
    // 1. Detection works on every canary type.
    let expected = [
        "github-token",
        "aws-access-key-id",
        "pem-private-key",
        "anthropic-api-key",
        "openai-api-key",
        "stripe-secret-key",
        "jwt",
        "db-uri-password",
    ];
    let missing: Vec<&str> = expected
        .iter()
        .copied()
        .filter(|e| !r.findings.iter().any(|f| f.rule_id == *e))
        .collect();
    checks.push(Check {
        name: "Canary detection",
        ok: missing.is_empty(),
        detail: if missing.is_empty() {
            format!("{} findings, all canary types detected", r.findings.len())
        } else {
            format!("missing: {}", missing.join(", "))
        },
    });
    // 2. Credential stores untouched.
    let cred = r.findings.iter().any(|f| {
        f.location.path.ends_with(".credentials.json") || f.location.path.ends_with("auth.json")
    });
    checks.push(Check {
        name: "Credential stores skipped",
        ok: !cred,
        detail: ".credentials.json / auth.json never read".into(),
    });
    // 3. Serialized findings (IPC / JSON output).
    let json = report::render(&r, Format::Json);
    let l = leaks(&json);
    checks.push(Check {
        name: "JSON / IPC payloads",
        ok: l.is_empty(),
        detail: if l.is_empty() {
            "no canary in serialized findings".into()
        } else {
            format!("leaked: {}", l.join(", "))
        },
    });
    // 4. Every export format.
    let mut export_leaks = Vec::new();
    for f in [Format::Sarif, Format::Csv, Format::Html] {
        let text = report::render(&r, f);
        std::fs::write(data.join(format!("report.{}", f.extension())), &text)?;
        if !leaks(&text).is_empty() {
            export_leaks.push(f.extension());
        }
    }
    checks.push(Check {
        name: "Reports (SARIF/CSV/HTML)",
        ok: export_leaks.is_empty(),
        detail: if export_leaks.is_empty() {
            "masked values only".into()
        } else {
            format!("leak in {}", export_leaks.join(", "))
        },
    });
    // 5. Database (+ any journal files).
    {
        let mut store = Store::open(&data.join("spd.db"))?;
        store.save(&r)?;
        let _ = store.snapshot()?;
    }
    let db_leaks = files_leaks(&data);
    checks.push(Check {
        name: "Database & data directory",
        ok: db_leaks.is_empty(),
        detail: if db_leaks.is_empty() {
            "spd.db, journal, key and reports contain no canary".into()
        } else {
            format!("leak in {}", db_leaks.join(", "))
        },
    });
    // 6. Redacted copies.
    let det = Detector::new(rules, &DetectOptions::default());
    let red_out = data.join("redacted.jsonl");
    let src =
        home.join("claude/projects/C--Work-demo-shop/0d7c1a52-6f0e-4c1e-9d5b-1a2b3c4d5e6f.jsonl");
    let before = std::fs::read(&src)?;
    let red = spd_core::redact::redact_file(&src, &red_out, &det, &key, &Limits::default())?;
    let red_text = std::fs::read_to_string(&red_out)?;
    let red_ok = leaks(&red_text).is_empty() && red.remaining_findings == 0;
    checks.push(Check {
        name: "Redaction",
        ok: red_ok,
        detail: format!(
            "{} redactions, {} remaining",
            red.redactions, red.remaining_findings
        ),
    });
    checks.push(Check {
        name: "Source files read-only",
        ok: std::fs::read(&src)? == before,
        detail: "original transcript unchanged".into(),
    });
    // 7. Masking never shows a majority of any canary.
    let mask_ok = r
        .findings
        .iter()
        .filter(|f| f.severity != spd_core::model::Severity::Info)
        .all(|f| {
            f.masked.chars().filter(|c| *c != '*').count() * 2 <= f.secret_len.max(1)
                || f.masked.starts_with("-----BEGIN")
                || f.masked.starts_with("[redacted")
        });
    checks.push(Check {
        name: "Masking",
        ok: mask_ok,
        detail: "no masked value reveals more than half a secret".into(),
    });
    let _ = std::fs::remove_dir_all(&tmp);
    let ok = checks.iter().all(|c| c.ok);
    if out.json {
        out.print_json(&serde_json::json!({"ok": ok, "checks": checks.iter().map(|c| serde_json::json!({"check": c.name, "ok": c.ok, "detail": c.detail})).collect::<Vec<_>>()}));
    } else {
        for c in &checks {
            out.check(c.name, c.ok, &c.detail);
        }
        if ok {
            out.success(
                "Self-audit passed: canaries were detected and never stored or exported unmasked.",
            );
        } else {
            out.error("Self-audit FAILED. Please report this (without real data).");
        }
    }
    Ok(if ok { exit::OK } else { exit::SELFTEST_FAILED })
}
