//! `spd` — SecurityPassDetector command line interface.
//!
//! Read-only scanner for AI agent session history. Output never contains full secrets.

#![cfg_attr(test, allow(clippy::unwrap_used))]

mod output;
mod selftest;

use anyhow::{Context, Result, anyhow, bail};
use clap::{Args, Parser, Subcommand, ValueEnum};
use output::Out;
use spd_core::detect::{DetectOptions, Detector};
use spd_core::fingerprint::FingerprintKey;
use spd_core::model::*;
use spd_core::report::{self, Format};
use spd_core::rules::{RULES_VERSION, RuleSet};
use spd_core::scan::{self, ScanMode, ScanRequest};
use spd_core::scanfile::Limits;
use spd_core::sources;
use spd_core::store::Store;
use spd_core::{paths, redact, remediation};
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

/// Exit codes (documented in docs/CLI_REFERENCE.md).
pub mod exit {
    pub const OK: u8 = 0;
    pub const ERROR: u8 = 1;
    pub const USAGE: u8 = 2;
    pub const FINDINGS: u8 = 3;
    pub const SELFTEST_FAILED: u8 = 4;
    pub const CANCELLED: u8 = 130;
}

#[derive(Parser)]
#[command(
    name = "spd",
    version,
    about = "SecurityPassDetector — find secrets and personal data in AI agent session history (Claude Code, Codex). Local, read-only.",
    long_about = "SecurityPassDetector scans the session history that AI coding agents keep on disk for passwords, API keys, private keys and personal data. Everything runs locally and read-only; output contains masked values only.\n\nYour AI writes code. We watch the secrets.",
    after_help = "Exit codes: 0 ok · 1 error · 2 usage · 3 findings at/above --fail-on · 4 self-test failed · 130 cancelled\nDocs: docs/CLI_REFERENCE.md · https://www.vandeblaak.com"
)]
struct Cli {
    /// Machine-readable JSON output.
    #[arg(long, global = true)]
    json: bool,
    /// Only print results / errors.
    #[arg(short, long, global = true)]
    quiet: bool,
    /// Disable colors (also honours NO_COLOR).
    #[arg(long, global = true)]
    no_color: bool,
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Print version information.
    Version,
    /// Discover AI agent data on this machine (metadata only, contents are not read).
    Sources {
        #[command(subcommand)]
        cmd: SourcesCmd,
    },
    /// Scan session history for secrets (read-only).
    Scan(ScanArgs),
    /// Work with stored findings.
    Findings {
        #[command(subcommand)]
        cmd: FindingsCmd,
    },
    /// Manage exceptions (allowlist by fingerprint, rule or path).
    Exceptions {
        #[command(subcommand)]
        cmd: ExceptionsCmd,
    },
    /// List or validate detection rules.
    Rules {
        #[command(subcommand)]
        cmd: RulesCmd,
    },
    /// Export the stored findings as a report.
    Report(ReportArgs),
    /// Write a redacted COPY of a transcript (the original is never modified).
    Redact(RedactArgs),
    /// Check the environment, data directory and rule set.
    Doctor,
    /// Create synthetic Claude Code / Codex data to try SecurityPassDetector safely.
    Demo {
        /// Directory to create (must not exist or be empty).
        dir: PathBuf,
    },
    /// Self-audit: scan synthetic canary data and verify no canary leaks into DB, reports or output.
    Selftest {
        /// Also measure detection quality (precision / recall) on the labelled synthetic corpus.
        #[arg(long)]
        quality: bool,
    },
    /// Delete all stored metadata (findings, scan history, statuses, exceptions).
    Purge {
        /// Confirm deletion.
        #[arg(long)]
        yes: bool,
    },
}

#[derive(Subcommand)]
enum SourcesCmd {
    /// List agent sources and areas.
    List,
}

#[derive(Clone, Copy, ValueEnum)]
enum SourceSel {
    Claude,
    Codex,
}

#[derive(Clone, Copy, ValueEnum, PartialEq)]
enum OutFormat {
    Text,
    Json,
    Sarif,
    Csv,
    Html,
}

#[derive(Args)]
struct ScanArgs {
    /// Only files changed since the previous scan.
    #[arg(long, group = "mode")]
    quick: bool,
    /// All selected sources (default).
    #[arg(long, group = "mode")]
    full: bool,
    /// Full + entropy detection + opt-in state databases.
    #[arg(long, group = "mode")]
    deep: bool,
    /// Personal data and confidential information only.
    #[arg(long, group = "mode")]
    privacy: bool,
    /// Limit to an agent (repeatable).
    #[arg(long = "source", value_enum)]
    sources: Vec<SourceSel>,
    /// Only findings in projects whose path contains this text.
    #[arg(long)]
    project: Option<String>,
    /// Scan a file or directory instead of (or in addition to, with --source) the agent data.
    #[arg(long = "path")]
    paths: Vec<PathBuf>,
    /// Explicit area ids (see `spd sources list`).
    #[arg(long = "area")]
    areas: Vec<String>,
    /// Include opt-in areas (settings, config backups).
    #[arg(long)]
    include_optional: bool,
    /// Extra rule file(s).
    #[arg(long = "rules")]
    rules: Vec<PathBuf>,
    /// Only these categories (repeatable).
    #[arg(long = "category")]
    categories: Vec<String>,
    /// Minimum severity to report.
    #[arg(long, value_parser = parse_severity)]
    min_severity: Option<Severity>,
    /// Worker threads (default: CPUs, max 8).
    #[arg(long, default_value_t = 0)]
    threads: usize,
    /// Skip files larger than this many MB.
    #[arg(long)]
    max_file_mb: Option<u64>,
    /// Output format.
    #[arg(long, value_enum, default_value = "text")]
    format: OutFormat,
    /// Write the report to a file instead of stdout.
    #[arg(long, short)]
    output: Option<PathBuf>,
    /// Do not save results in the local database.
    #[arg(long)]
    no_store: bool,
    /// Exit with code 3 when a finding at or above this severity exists.
    #[arg(long, value_parser = parse_severity)]
    fail_on: Option<Severity>,
    /// Allow --path inside another user's profile (only with their permission).
    #[arg(long)]
    allow_other_profiles: bool,
    /// Number of findings to print in text mode.
    #[arg(long, default_value_t = 40)]
    show: usize,
}

#[derive(Subcommand)]
enum FindingsCmd {
    /// List stored findings.
    List {
        #[arg(long, value_parser = parse_severity)]
        severity: Option<Severity>,
        #[arg(long, value_enum)]
        agent: Option<SourceSel>,
        #[arg(long)]
        category: Option<String>,
        #[arg(long)]
        project: Option<String>,
        /// Only findings with this remediation status.
        #[arg(long)]
        status: Option<String>,
        /// One line per unique secret instead of per occurrence.
        #[arg(long)]
        group: bool,
        #[arg(long, default_value_t = 200)]
        limit: usize,
    },
    /// Counts by severity, category, agent and origin.
    Summary,
    /// Details, explanation and remediation for one finding (id or fingerprint).
    Show { id: String },
    /// Set the remediation status of a secret (all occurrences).
    Status {
        /// Finding id or fingerprint.
        id: String,
        /// new, investigating, confirmed, false-positive, accepted-risk, rotation-required, rotated, revoked, resolved
        status: String,
        #[arg(long, default_value = "")]
        note: String,
    },
}

#[derive(Subcommand)]
enum ExceptionsCmd {
    List,
    /// Add an exception. KIND: fingerprint | rule | path.
    Add {
        kind: String,
        value: String,
        #[arg(long, default_value = "")]
        reason: String,
        /// Expiry (ISO date, e.g. 2027-01-31).
        #[arg(long)]
        expires: Option<String>,
    },
    Remove {
        id: i64,
    },
}

#[derive(Subcommand)]
enum RulesCmd {
    /// List rules.
    List {
        #[arg(long)]
        category: Option<String>,
    },
    /// Validate rule files (built-in rules when no file is given).
    Validate { files: Vec<PathBuf> },
}

#[derive(Args)]
struct ReportArgs {
    #[arg(long, value_enum, default_value = "html")]
    format: OutFormat,
    #[arg(long, short)]
    output: Option<PathBuf>,
}

#[derive(Args)]
struct RedactArgs {
    /// Transcript to redact (read-only).
    file: PathBuf,
    /// Output path (default: <name>.redacted.<ext> next to it). Must not exist.
    #[arg(long, short)]
    output: Option<PathBuf>,
}

fn parse_severity(s: &str) -> Result<Severity, String> {
    Severity::parse(s)
        .ok_or_else(|| format!("unknown severity '{s}' (critical, high, medium, low, info)"))
}

fn main() -> ExitCode {
    let cli = match Cli::try_parse() {
        Ok(c) => c,
        Err(e) => {
            let code = if e.use_stderr() {
                exit::USAGE
            } else {
                exit::OK
            };
            let _ = e.print();
            return ExitCode::from(code);
        }
    };
    let out = Out::new(cli.json, cli.quiet, cli.no_color);
    match run(&cli, &out) {
        Ok(code) => ExitCode::from(code),
        Err(e) => {
            out.error(&format!("{e:#}"));
            ExitCode::from(exit::ERROR)
        }
    }
}

fn load_rules(extra: &[PathBuf]) -> Result<Arc<RuleSet>> {
    let mut files = paths::user_rule_files();
    files.extend(extra.iter().cloned());
    let refs: Vec<&std::path::Path> = files.iter().map(PathBuf::as_path).collect();
    RuleSet::load(&refs).map(Arc::new).map_err(|errs| {
        anyhow!(
            "rule errors:\n  {}",
            errs.iter()
                .map(|e| e.to_string())
                .collect::<Vec<_>>()
                .join("\n  ")
        )
    })
}

fn open_store() -> Result<Store> {
    let p = paths::database();
    Store::open(&p).with_context(|| format!("opening database {}", p.display()))
}

fn load_key() -> Result<FingerprintKey> {
    FingerprintKey::load_or_create(&paths::fingerprint_key()).context("fingerprint key")
}

fn run(cli: &Cli, out: &Out) -> Result<u8> {
    match &cli.cmd {
        Cmd::Version => {
            let v = serde_json::json!({
                "name": "SecurityPassDetector",
                "binary": "spd",
                "version": env!("CARGO_PKG_VERSION"),
                "rules_version": RULES_VERSION,
                "developer": "Erik van de Blaak",
                "website": "https://www.vandeblaak.com",
            });
            if out.json {
                out.print_json(&v);
            } else {
                println!(
                    "SecurityPassDetector {} (rules {RULES_VERSION})",
                    env!("CARGO_PKG_VERSION")
                );
                println!("AI Session Security & Privacy Intelligence");
                println!(
                    "Designed and developed by Erik van de Blaak · https://www.vandeblaak.com"
                );
            }
            Ok(exit::OK)
        }
        Cmd::Sources {
            cmd: SourcesCmd::List,
        } => {
            let s = sources::discover(&sources::agent_roots());
            if out.json {
                out.print_json(&s);
            } else {
                output::print_sources(out, &s);
            }
            Ok(exit::OK)
        }
        Cmd::Scan(a) => cmd_scan(a, out),
        Cmd::Findings { cmd } => cmd_findings(cmd, out),
        Cmd::Exceptions { cmd } => cmd_exceptions(cmd, out),
        Cmd::Rules { cmd } => cmd_rules(cmd, out),
        Cmd::Report(a) => {
            let store = open_store()?;
            let snap = store.snapshot()?;
            let rep = snapshot_report(snap);
            let fmt = match a.format {
                OutFormat::Text | OutFormat::Html => Format::Html,
                OutFormat::Json => Format::Json,
                OutFormat::Sarif => Format::Sarif,
                OutFormat::Csv => Format::Csv,
            };
            write_output(out, &report::render(&rep, fmt), a.output.as_ref())?;
            Ok(exit::OK)
        }
        Cmd::Redact(a) => {
            let rules = load_rules(&[])?;
            let det = Detector::new(rules, &DetectOptions::default());
            let key = load_key()?;
            let output = a
                .output
                .clone()
                .unwrap_or_else(|| redact::default_output(&a.file));
            let s = redact::redact_file(&a.file, &output, &det, &key, &Limits::default())?;
            if out.json {
                out.print_json(&s);
            } else {
                output::print_redaction(out, &s);
            }
            Ok(exit::OK)
        }
        Cmd::Doctor => cmd_doctor(out),
        Cmd::Demo { dir } => {
            if dir.exists()
                && std::fs::read_dir(dir)
                    .map(|mut d| d.next().is_some())
                    .unwrap_or(true)
            {
                bail!("{} already exists and is not empty", dir.display());
            }
            let claude = dir.join("claude");
            let codex = dir.join("codex");
            spd_core::testdata::write_claude_home(&claude)?;
            spd_core::testdata::write_codex_home(&codex)?;
            spd_core::testdata::write_compressed_rollout(&codex)?;
            if out.json {
                out.print_json(&serde_json::json!({"claude": claude, "codex": codex}));
            } else {
                println!("Synthetic demo data created (all credentials are fake):");
                println!("  Claude Code: {}", claude.display());
                println!("  Codex:       {}", codex.display());
                println!();
                let spd_data = dir.join("spd-data");
                if cfg!(windows) {
                    println!("Try it (PowerShell):");
                    println!(
                        "  $env:CLAUDE_CONFIG_DIR='{}'; $env:CODEX_HOME='{}'; $env:SPD_HOME='{}'",
                        claude.display(),
                        codex.display(),
                        spd_data.display()
                    );
                } else {
                    println!("Try it (bash/zsh):");
                    println!(
                        "  export CLAUDE_CONFIG_DIR='{}' CODEX_HOME='{}' SPD_HOME='{}'",
                        claude.display(),
                        codex.display(),
                        spd_data.display()
                    );
                }
                println!("  spd scan");
            }
            Ok(exit::OK)
        }
        Cmd::Selftest { quality } => {
            let code = selftest::run(out)?;
            if *quality {
                let det = Detector::new(load_rules(&[])?, &DetectOptions::default());
                let r = spd_core::quality::evaluate(&det);
                if out.json {
                    out.print_json(&r);
                } else {
                    println!();
                    println!(
                        "Detection quality on the synthetic labelled corpus (not a general accuracy claim):"
                    );
                    println!();
                    print!("{}", spd_core::quality::to_markdown(&r));
                }
            }
            Ok(code)
        }
        Cmd::Purge { yes } => {
            if !yes {
                bail!(
                    "this deletes all stored findings, statuses and exceptions; re-run with --yes"
                );
            }
            open_store()?.purge()?;
            out.info("All SecurityPassDetector metadata deleted. Source files were not touched.");
            Ok(exit::OK)
        }
    }
}

/// Build a ScanReport-shaped value from the stored snapshot (for `spd report`).
fn snapshot_report(snap: spd_core::store::Snapshot) -> scan::ScanReport {
    let lr = snap.last_run.clone();
    scan::ScanReport {
        tool: "SecurityPassDetector".into(),
        version: env!("CARGO_PKG_VERSION").into(),
        rules_version: lr
            .as_ref()
            .map(|r| r.rules_version.clone())
            .unwrap_or_else(|| RULES_VERSION.into()),
        rules_enabled: 0,
        mode: lr
            .as_ref()
            .map(|r| match r.mode.as_str() {
                "quick" => ScanMode::Quick,
                "deep" => ScanMode::Deep,
                "privacy" => ScanMode::Privacy,
                _ => ScanMode::Full,
            })
            .unwrap_or_default(),
        started_at: lr
            .as_ref()
            .map(|r| r.started_at.clone())
            .unwrap_or_default(),
        finished_at: lr
            .as_ref()
            .map(|r| r.finished_at.clone())
            .unwrap_or_else(spd_core::time::now_iso),
        duration_ms: lr.as_ref().map(|r| r.duration_ms).unwrap_or(0),
        cancelled: false,
        roots: Vec::new(),
        areas: Vec::new(),
        files_planned: 0,
        files_scanned: lr
            .as_ref()
            .map(|r| r.files_scanned + r.files_unchanged)
            .unwrap_or(0),
        files_unchanged: lr.as_ref().map(|r| r.files_unchanged).unwrap_or(0),
        bytes_scanned: lr.as_ref().map(|r| r.bytes).unwrap_or(0),
        records: 0,
        skipped_blobs: 0,
        summary: snap.summary,
        findings: snap.findings,
        issues: snap.issues,
        scanned_files: Vec::new(),
    }
}

fn write_output(out: &Out, content: &str, path: Option<&PathBuf>) -> Result<()> {
    match path {
        Some(p) => {
            std::fs::write(p, content).with_context(|| format!("writing {}", p.display()))?;
            out.info(&format!("Report written to {}", p.display()));
        }
        None => println!("{content}"),
    }
    Ok(())
}

fn cmd_scan(a: &ScanArgs, out: &Out) -> Result<u8> {
    let mode = if a.quick {
        ScanMode::Quick
    } else if a.deep {
        ScanMode::Deep
    } else if a.privacy {
        ScanMode::Privacy
    } else {
        ScanMode::Full
    };
    let rules = load_rules(&a.rules)?;
    let key = load_key()?;
    let mut store = if a.no_store {
        None
    } else {
        Some(open_store()?)
    };
    let statuses = match &store {
        Some(s) => s.statuses()?,
        None => Default::default(),
    };
    let known = match (&store, mode) {
        (Some(s), ScanMode::Quick) => Some(s.file_states()?),
        _ => None,
    };
    if mode == ScanMode::Quick && known.as_ref().is_some_and(|k| k.is_empty()) {
        out.info("No previous scan found: Quick Scan will scan everything once.");
    }
    let mut limits = Limits::default();
    if let Some(mb) = a.max_file_mb {
        limits.max_file_bytes = mb.saturating_mul(1024 * 1024);
    }
    let req = ScanRequest {
        mode,
        agents: a
            .sources
            .iter()
            .map(|s| match s {
                SourceSel::Claude => Agent::ClaudeCode,
                SourceSel::Codex => Agent::Codex,
            })
            .collect(),
        areas: a.areas.clone(),
        include_optional: a.include_optional,
        custom_paths: a.paths.clone(),
        allow_other_profiles: a.allow_other_profiles,
        project: a.project.clone(),
        categories: a.categories.clone(),
        disabled_rules: Vec::new(),
        min_severity: a.min_severity,
        threads: a.threads,
        limits,
        roots: None,
        known_files: known,
    };
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let c = cancel.clone();
        let _ = ctrlc::set_handler(move || c.store(true, Ordering::SeqCst));
    }
    let show_progress = out.progress_enabled() && a.format == OutFormat::Text && a.output.is_none();
    let progress = |p: &scan::Progress| {
        if show_progress {
            output::progress_line(p);
        }
    };
    if !out.quiet && a.format == OutFormat::Text {
        output::banner(out);
    }
    let report = scan::run(&req, rules, &key, &statuses, &progress, &cancel);
    if show_progress {
        output::progress_done();
    }
    if let Some(s) = store.as_mut() {
        s.save(&report).context("saving results")?;
    }
    // For Quick Scan show the complete picture from the store.
    let shown = match (&store, mode) {
        (Some(s), ScanMode::Quick) => {
            let snap = s.snapshot()?;
            let mut r = report.clone();
            r.findings = snap.findings;
            r.summary = snap.summary;
            r
        }
        _ => report.clone(),
    };
    let fmt = match a.format {
        OutFormat::Text if out.json => Some(Format::Json),
        OutFormat::Text => None,
        OutFormat::Json => Some(Format::Json),
        OutFormat::Sarif => Some(Format::Sarif),
        OutFormat::Csv => Some(Format::Csv),
        OutFormat::Html => Some(Format::Html),
    };
    match fmt {
        Some(f) => write_output(out, &report::render(&shown, f), a.output.as_ref())?,
        None => output::print_scan(out, &shown, a.show, store.is_some()),
    }
    if report.cancelled {
        out.warn("Scan cancelled: results are incomplete.");
        return Ok(exit::CANCELLED);
    }
    if let Some(level) = a.fail_on
        && shown.findings.iter().any(|f| f.severity >= level)
    {
        return Ok(exit::FINDINGS);
    }
    Ok(exit::OK)
}

fn find_fingerprint(store: &Store, id: &str) -> Result<(String, Vec<Finding>)> {
    let snap = store.snapshot()?;
    let matching: Vec<Finding> = snap
        .findings
        .iter()
        .filter(|f| f.id == id || f.fingerprint == id || (id.len() >= 6 && f.id.starts_with(id)))
        .cloned()
        .collect();
    let Some(first) = matching.first() else {
        bail!("no finding with id or fingerprint '{id}' (see `spd findings list`)");
    };
    let fp = first.fingerprint.clone();
    let selected = first.id.clone();
    let mut all: Vec<Finding> = snap
        .findings
        .into_iter()
        .filter(|f| f.fingerprint == fp)
        .collect();
    // The occurrence the user asked for comes first.
    all.sort_by_key(|f| f.id != selected);
    Ok((fp, all))
}

fn cmd_findings(cmd: &FindingsCmd, out: &Out) -> Result<u8> {
    let store = open_store()?;
    match cmd {
        FindingsCmd::List {
            severity,
            agent,
            category,
            project,
            status,
            group,
            limit,
        } => {
            let snap = store.snapshot()?;
            let statuses = store.statuses()?;
            let status_filter = match status {
                Some(s) => Some(
                    RemediationStatus::parse(s).ok_or_else(|| anyhow!("unknown status '{s}'"))?,
                ),
                None => None,
            };
            let agent = agent.map(|a| match a {
                SourceSel::Claude => Agent::ClaudeCode,
                SourceSel::Codex => Agent::Codex,
            });
            let mut list: Vec<Finding> = snap
                .findings
                .into_iter()
                .filter(|f| severity.is_none_or(|s| f.severity >= s))
                .filter(|f| agent.is_none_or(|a| f.agent == a))
                .filter(|f| category.as_ref().is_none_or(|c| &f.category == c))
                .filter(|f| {
                    project.as_ref().is_none_or(|p| {
                        f.project
                            .as_deref()
                            .unwrap_or("")
                            .to_lowercase()
                            .contains(&p.to_lowercase())
                    })
                })
                .filter(|f| {
                    status_filter.is_none_or(|s| {
                        statuses
                            .get(&f.fingerprint)
                            .copied()
                            .unwrap_or(RemediationStatus::New)
                            == s
                    })
                })
                .collect();
            list.sort_by(|a, b| {
                b.risk
                    .score
                    .cmp(&a.risk.score)
                    .then(a.location.path.cmp(&b.location.path))
            });
            if *group {
                let mut seen = std::collections::HashSet::new();
                list.retain(|f| seen.insert(f.fingerprint.clone()));
            }
            list.truncate(*limit);
            if out.json {
                out.print_json(&list);
            } else {
                output::print_findings(out, &list, &statuses);
            }
            Ok(exit::OK)
        }
        FindingsCmd::Summary => {
            let snap = store.snapshot()?;
            if out.json {
                out.print_json(&serde_json::json!({"summary": snap.summary, "suppressed": snap.suppressed, "last_run": snap.last_run}));
            } else {
                output::print_summary(out, &snap.summary, snap.last_run.as_ref(), snap.suppressed);
            }
            Ok(exit::OK)
        }
        FindingsCmd::Show { id } => {
            let (fp, all) = find_fingerprint(&store, id)?;
            let statuses = store.statuses()?;
            let rules = load_rules(&[])?;
            if out.json {
                let first = &all[0];
                out.print_json(&serde_json::json!({
                    "fingerprint": fp,
                    "status": statuses.get(&fp).map(|s| s.as_str()).unwrap_or("new"),
                    "rule": rules.by_id(&first.rule_id).map(|r| r.info()),
                    "remediation": remediation::advice(&first.remediation),
                    "occurrences": all,
                }));
            } else {
                output::print_detail(
                    out,
                    &all,
                    statuses.get(&fp).copied(),
                    rules.by_id(&all[0].rule_id),
                );
            }
            Ok(exit::OK)
        }
        FindingsCmd::Status { id, status, note } => {
            let st = RemediationStatus::parse(status).ok_or_else(|| {
                anyhow!(
                    "unknown status '{status}'. Use one of: {}",
                    RemediationStatus::ALL
                        .iter()
                        .map(|s| s.as_str().replace('_', "-"))
                        .collect::<Vec<_>>()
                        .join(", ")
                )
            })?;
            let (fp, all) = find_fingerprint(&store, id)?;
            store.set_status(&fp, st, note)?;
            if out.json {
                out.print_json(&serde_json::json!({"fingerprint": fp, "status": st.as_str(), "occurrences": all.len()}));
            } else {
                out.info(&format!(
                    "Status of secret {fp} set to {} ({} occurrence{}).",
                    st.as_str().replace('_', " "),
                    all.len(),
                    if all.len() == 1 { "" } else { "s" }
                ));
                if matches!(st, RemediationStatus::Resolved) {
                    out.info("Reminder: removing it from a transcript does not revoke it. Make sure it was rotated.");
                }
            }
            Ok(exit::OK)
        }
    }
}

fn cmd_exceptions(cmd: &ExceptionsCmd, out: &Out) -> Result<u8> {
    let store = open_store()?;
    match cmd {
        ExceptionsCmd::List => {
            let ex = store.exceptions()?;
            if out.json {
                out.print_json(&ex);
            } else if ex.is_empty() {
                println!("No exceptions.");
            } else {
                for e in ex {
                    println!(
                        "#{:<4} {:<12} {:<40} {}{}",
                        e.id,
                        e.kind,
                        e.value,
                        e.reason,
                        e.expires_at
                            .map(|x| format!(" (expires {x})"))
                            .unwrap_or_default()
                    );
                }
            }
        }
        ExceptionsCmd::Add {
            kind,
            value,
            reason,
            expires,
        } => {
            if !matches!(kind.as_str(), "fingerprint" | "rule" | "path") {
                bail!("kind must be fingerprint, rule or path");
            }
            if kind == "fingerprint"
                && !(value.len() == 16 && value.chars().all(|c| c.is_ascii_hexdigit()))
            {
                bail!(
                    "a fingerprint is 16 hex characters (see `spd findings list`); never pass a secret here"
                );
            }
            let id = store.add_exception(kind, value, reason, expires.as_deref())?;
            out.info(&format!("Exception #{id} added."));
        }
        ExceptionsCmd::Remove { id } => {
            if store.remove_exception(*id)? {
                out.info(&format!("Exception #{id} removed."));
            } else {
                bail!("no exception #{id}");
            }
        }
    }
    Ok(exit::OK)
}

fn cmd_rules(cmd: &RulesCmd, out: &Out) -> Result<u8> {
    match cmd {
        RulesCmd::List { category } => {
            let rules = load_rules(&[])?;
            let list: Vec<_> = rules
                .rules()
                .iter()
                .filter(|r| category.as_ref().is_none_or(|c| &r.category == c))
                .map(|r| r.info())
                .collect();
            if out.json {
                out.print_json(&list);
            } else {
                output::print_rules(out, &list);
            }
            Ok(exit::OK)
        }
        RulesCmd::Validate { files } => {
            let refs: Vec<&std::path::Path> = files.iter().map(PathBuf::as_path).collect();
            match RuleSet::load(&refs) {
                Ok(rs) => {
                    if out.json {
                        out.print_json(&serde_json::json!({"valid": true, "rules": rs.len()}));
                    } else {
                        out.success(&format!(
                            "{} rules valid ({} built-in files{}).",
                            rs.len(),
                            spd_core::rules::BUILTIN_FILES.len(),
                            if files.is_empty() {
                                String::new()
                            } else {
                                format!(" + {}", files.len())
                            }
                        ));
                    }
                    Ok(exit::OK)
                }
                Err(errs) => {
                    if out.json {
                        out.print_json(&serde_json::json!({"valid": false, "errors": errs}));
                    } else {
                        for e in &errs {
                            out.error(&e.to_string());
                        }
                    }
                    Ok(exit::ERROR)
                }
            }
        }
    }
}

fn cmd_doctor(out: &Out) -> Result<u8> {
    let mut checks: Vec<(String, bool, String)> = Vec::new();
    let data = paths::data_dir();
    checks.push(("Data directory".into(), true, data.display().to_string()));
    match load_rules(&[]) {
        Ok(r) => checks.push((
            "Rules".into(),
            true,
            format!(
                "{} rules (built-in {RULES_VERSION}, {} user file(s))",
                r.len(),
                paths::user_rule_files().len()
            ),
        )),
        Err(e) => checks.push(("Rules".into(), false, e.to_string())),
    }
    match open_store() {
        Ok(s) => {
            let last = s
                .last_run()?
                .map(|r| format!("last scan {}", r.finished_at))
                .unwrap_or_else(|| "no scans yet".into());
            checks.push((
                "Database".into(),
                true,
                format!("{} ({last})", paths::database().display()),
            ));
        }
        Err(e) => checks.push(("Database".into(), false, e.to_string())),
    }
    match load_key() {
        Ok(_) => checks.push((
            "Fingerprint key".into(),
            true,
            paths::fingerprint_key().display().to_string(),
        )),
        Err(e) => checks.push(("Fingerprint key".into(), false, e.to_string())),
    }
    for root in sources::agent_roots() {
        let exists = root.path.is_dir();
        checks.push((
            format!("{} data", root.agent.label()),
            true,
            format!(
                "{} ({}{})",
                root.path.display(),
                if exists { "found" } else { "not found" },
                if root.origin == "default" {
                    String::new()
                } else {
                    format!(", from {}", root.origin)
                }
            ),
        ));
    }
    checks.push((
        "Network access".into(),
        true,
        "none (SecurityPassDetector never connects to the internet)".into(),
    ));
    let ok = checks.iter().all(|c| c.1);
    if out.json {
        out.print_json(&serde_json::json!({"ok": ok, "checks": checks.iter().map(|c| serde_json::json!({"check": c.0, "ok": c.1, "detail": c.2})).collect::<Vec<_>>()}));
    } else {
        for (name, good, detail) in &checks {
            out.check(name, *good, detail);
        }
    }
    Ok(if ok { exit::OK } else { exit::ERROR })
}
