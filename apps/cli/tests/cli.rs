//! End-to-end tests of the `spd` binary against synthetic agent homes. Every run is isolated with
//! SPD_HOME / CLAUDE_CONFIG_DIR / CODEX_HOME so the real profile is never touched.

#![allow(clippy::unwrap_used)]

use std::path::{Path, PathBuf};
use std::process::{Command, Output};

struct Env {
    _dir: tempfile::TempDir,
    root: PathBuf,
}

impl Env {
    fn new() -> Env {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_path_buf();
        let out = Command::new(env!("CARGO_BIN_EXE_spd"))
            .arg("demo")
            .arg(root.join("demo"))
            .env("SPD_HOME", root.join("data"))
            .output()
            .unwrap();
        assert!(out.status.success(), "{out:?}");
        Env { _dir: dir, root }
    }

    fn spd(&self, args: &[&str]) -> Output {
        Command::new(env!("CARGO_BIN_EXE_spd"))
            .args(args)
            .env("SPD_HOME", self.root.join("data"))
            .env("CLAUDE_CONFIG_DIR", self.root.join("demo").join("claude"))
            .env("CODEX_HOME", self.root.join("demo").join("codex"))
            .env("NO_COLOR", "1")
            .output()
            .unwrap()
    }

    fn path(&self, p: &str) -> PathBuf {
        self.root.join(p)
    }
}

fn stdout(o: &Output) -> String {
    String::from_utf8_lossy(&o.stdout).into_owned()
}

fn all_output(o: &Output) -> String {
    format!(
        "{}{}",
        String::from_utf8_lossy(&o.stdout),
        String::from_utf8_lossy(&o.stderr)
    )
}

fn assert_no_canary(text: &str) {
    for n in spd_core_canaries() {
        assert!(!text.contains(&n), "canary fragment {n} leaked into output");
    }
}

/// Same needles as `spd_core::testdata::canary::leak_needles` (re-derived via the JSON output of
/// `spd selftest` is not possible), so link the library directly.
fn spd_core_canaries() -> Vec<String> {
    spd_core::testdata::canary::leak_needles()
}

#[test]
fn version_and_help() {
    let e = Env::new();
    let v = e.spd(&["version"]);
    assert!(v.status.success());
    assert!(stdout(&v).contains("SecurityPassDetector"));
    assert!(stdout(&v).contains("Erik van de Blaak"));
    let h = e.spd(&["--help"]);
    assert!(stdout(&h).contains("scan"));
    let bad = e.spd(&["scan", "--quick", "--deep"]);
    assert_eq!(
        bad.status.code(),
        Some(2),
        "conflicting modes are a usage error"
    );
}

#[test]
fn scan_text_json_sarif_csv_html_never_leak() {
    let e = Env::new();
    let text = e.spd(&["scan"]);
    assert!(text.status.success(), "{}", all_output(&text));
    let t = all_output(&text);
    assert!(t.contains("GitHub token"));
    assert!(t.contains("Nothing was modified"));
    assert_no_canary(&t);

    let json = e.spd(&["--json", "scan", "--no-store"]);
    let v: serde_json::Value = serde_json::from_slice(&json.stdout).unwrap();
    assert!(v["findings"].as_array().unwrap().len() >= 15);
    assert_no_canary(&stdout(&json));

    for fmt in ["sarif", "csv", "html"] {
        let out = e.path(&format!("report.{fmt}"));
        let r = e.spd(&[
            "scan",
            "--no-store",
            "--format",
            fmt,
            "-o",
            out.to_str().unwrap(),
        ]);
        assert!(r.status.success(), "{fmt}: {}", all_output(&r));
        let content = std::fs::read_to_string(&out).unwrap();
        assert!(content.len() > 200);
        assert_no_canary(&content);
    }
    let sarif: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(e.path("report.sarif")).unwrap()).unwrap();
    assert_eq!(sarif["version"], "2.1.0");
    assert!(!sarif["runs"][0]["results"].as_array().unwrap().is_empty());
}

#[test]
fn fail_on_exit_code_and_filters() {
    let e = Env::new();
    let r = e.spd(&["scan", "--no-store", "--fail-on", "critical"]);
    assert_eq!(r.status.code(), Some(3));
    let codex = e.spd(&["--json", "scan", "--no-store", "--source", "codex"]);
    let v: serde_json::Value = serde_json::from_slice(&codex.stdout).unwrap();
    assert!(
        v["findings"]
            .as_array()
            .unwrap()
            .iter()
            .all(|f| f["agent"] == "codex")
    );
    let privacy = e.spd(&["--json", "scan", "--no-store", "--privacy"]);
    let v: serde_json::Value = serde_json::from_slice(&privacy.stdout).unwrap();
    assert!(
        v["findings"]
            .as_array()
            .unwrap()
            .iter()
            .all(|f| f["privacy"] == true)
    );
}

#[test]
fn findings_workflow_status_and_exceptions() {
    let e = Env::new();
    assert!(e.spd(&["scan"]).status.success());
    let list = e.spd(&["--json", "findings", "list", "--group"]);
    let v: serde_json::Value = serde_json::from_slice(&list.stdout).unwrap();
    let first = &v.as_array().unwrap()[0];
    let fp = first["fingerprint"].as_str().unwrap().to_string();
    let id = first["id"].as_str().unwrap().to_string();

    let show = e.spd(&["findings", "show", &id]);
    let s = all_output(&show);
    assert!(s.contains("What to do"), "{s}");
    assert!(s.contains("does NOT revoke"));
    assert_no_canary(&s);

    assert!(
        e.spd(&[
            "findings",
            "status",
            &fp,
            "rotated",
            "--note",
            "rotated in vault"
        ])
        .status
        .success()
    );
    let rotated = e.spd(&["--json", "findings", "list", "--status", "rotated"]);
    let v: serde_json::Value = serde_json::from_slice(&rotated.stdout).unwrap();
    assert!(
        v.as_array()
            .unwrap()
            .iter()
            .all(|f| f["fingerprint"] == fp.as_str())
    );
    assert!(!v.as_array().unwrap().is_empty());
    assert!(
        !e.spd(&["findings", "status", &fp, "bogus"])
            .status
            .success()
    );

    // Exceptions: secrets can never be passed as a "fingerprint".
    let bad = e.spd(&["exceptions", "add", "fingerprint", "ghp_notafingerprint"]);
    assert!(!bad.status.success());
    assert!(
        e.spd(&[
            "exceptions",
            "add",
            "rule",
            "email-address",
            "--reason",
            "noise"
        ])
        .status
        .success()
    );
    let summary = e.spd(&["--json", "findings", "summary"]);
    let v: serde_json::Value = serde_json::from_slice(&summary.stdout).unwrap();
    assert!(v["suppressed"].as_u64().unwrap_or(0) <= v["summary"]["total"].as_u64().unwrap() + 100);
}

#[test]
fn quick_scan_is_incremental() {
    let e = Env::new();
    assert!(e.spd(&["scan"]).status.success());
    let q = e.spd(&["--json", "scan", "--quick"]);
    let v: serde_json::Value = serde_json::from_slice(&q.stdout).unwrap();
    assert_eq!(v["files_scanned"], 0);
    assert!(v["files_unchanged"].as_u64().unwrap() > 0);
    assert!(
        !v["findings"].as_array().unwrap().is_empty(),
        "quick scan shows the stored picture"
    );
}

#[test]
fn redact_writes_a_copy_only() {
    let e = Env::new();
    let src = find_file(&e.path("demo/claude/projects"), "jsonl");
    let before = std::fs::read(&src).unwrap();
    let out = e.path("clean.jsonl");
    let r = e.spd(&[
        "--json",
        "redact",
        src.to_str().unwrap(),
        "-o",
        out.to_str().unwrap(),
    ]);
    assert!(r.status.success(), "{}", all_output(&r));
    let v: serde_json::Value = serde_json::from_slice(&r.stdout).unwrap();
    assert!(v["redactions"].as_u64().unwrap() > 0);
    assert_eq!(
        std::fs::read(&src).unwrap(),
        before,
        "source must not change"
    );
    assert_no_canary(&std::fs::read_to_string(&out).unwrap());
    // Refuses to overwrite.
    let again = e.spd(&["redact", src.to_str().unwrap(), "-o", out.to_str().unwrap()]);
    assert!(!again.status.success());
}

#[test]
fn rules_validate_and_custom_rules() {
    let e = Env::new();
    assert!(e.spd(&["rules", "validate"]).status.success());
    let good = e.path("good.toml");
    std::fs::write(&good, "[[rule]]\nid='acme-codename'\nname='Codename'\ncategory='confidential'\nseverity='medium'\nregex='(?i)project-phoenix'\n").unwrap();
    assert!(
        e.spd(&["rules", "validate", good.to_str().unwrap()])
            .status
            .success()
    );
    let bad = e.path("bad.toml");
    std::fs::write(
        &bad,
        "[[rule]]\nid='x'\nname='x'\ncategory='x'\nseverity='low'\nregex='('\n",
    )
    .unwrap();
    let r = e.spd(&["rules", "validate", bad.to_str().unwrap()]);
    assert_eq!(r.status.code(), Some(1));
    assert!(all_output(&r).contains("invalid regex"));
    // A broken custom rule file fails the scan instead of silently reducing coverage.
    let s = e.spd(&["scan", "--no-store", "--rules", bad.to_str().unwrap()]);
    assert!(!s.status.success());
}

#[test]
fn selftest_passes() {
    let e = Env::new();
    let r = e.spd(&["--json", "selftest"]);
    assert!(r.status.success(), "{}", all_output(&r));
    let v: serde_json::Value = serde_json::from_slice(&r.stdout).unwrap();
    assert_eq!(v["ok"], true);
}

fn find_file(dir: &Path, ext: &str) -> PathBuf {
    for e in std::fs::read_dir(dir).unwrap() {
        let p = e.unwrap().path();
        if p.is_dir()
            && let Some(x) = std::fs::read_dir(&p)
                .unwrap()
                .filter_map(Result::ok)
                .map(|d| d.path())
                .find(|f| {
                    f.extension().is_some_and(|x| x == ext)
                        && f.metadata().map(|m| m.len() > 1000).unwrap_or(false)
                })
            {
                return x;
            }
    }
    panic!("no .{ext} file in {}", dir.display());
}
