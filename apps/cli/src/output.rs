//! Human-readable terminal output. Only masked values are ever printed.

use spd_core::model::*;
use spd_core::remediation;
use spd_core::rules::{Rule, RuleInfo};
use spd_core::scan::{Progress, ScanReport, Summary};
use spd_core::sources::SourceSummary;
use spd_core::store::RunInfo;
use std::collections::HashMap;
use std::io::{IsTerminal, Write};

pub struct Out {
    pub json: bool,
    pub quiet: bool,
    color: bool,
    tty_err: bool,
}

const RESET: &str = "\x1b[0m";
const BOLD: &str = "\x1b[1m";
const DIM: &str = "\x1b[2m";
const TEAL: &str = "\x1b[38;2;20;184;166m";
const SKY: &str = "\x1b[38;2;56;189;248m";
const GREEN: &str = "\x1b[38;2;34;197;94m";
const RED: &str = "\x1b[38;2;239;68;68m";
const YELLOW: &str = "\x1b[38;2;234;179;8m";

fn sev_rgb(s: Severity) -> &'static str {
    match s {
        Severity::Critical => "\x1b[38;2;239;68;68m",
        Severity::High => "\x1b[38;2;249;115;22m",
        Severity::Medium => "\x1b[38;2;234;179;8m",
        Severity::Low => "\x1b[38;2;96;165;250m",
        Severity::Info => "\x1b[38;2;148;163;184m",
    }
}

impl Out {
    pub fn new(json: bool, quiet: bool, no_color: bool) -> Self {
        let no_color_env = std::env::var_os("NO_COLOR").is_some_and(|v| !v.is_empty());
        Out {
            json,
            quiet,
            color: !json && !no_color && !no_color_env && std::io::stdout().is_terminal(),
            tty_err: std::io::stderr().is_terminal(),
        }
    }

    pub fn c(&self, code: &'static str) -> &'static str {
        if self.color { code } else { "" }
    }

    pub fn progress_enabled(&self) -> bool {
        !self.quiet && !self.json && self.tty_err
    }

    pub fn print_json<T: serde::Serialize>(&self, v: &T) {
        match serde_json::to_string_pretty(v) {
            Ok(s) => println!("{s}"),
            Err(e) => eprintln!("{{\"error\":\"serialization failed: {e}\"}}"),
        }
    }

    pub fn info(&self, msg: &str) {
        if !self.quiet && !self.json {
            eprintln!("{msg}");
        }
    }

    pub fn success(&self, msg: &str) {
        if !self.json {
            println!("{}✓{} {msg}", self.c(GREEN), self.c(RESET));
        }
    }

    pub fn warn(&self, msg: &str) {
        if !self.json {
            eprintln!("{}!{} {msg}", self.c(YELLOW), self.c(RESET));
        }
    }

    pub fn error(&self, msg: &str) {
        if self.json {
            println!("{}", serde_json::json!({"error": msg}));
        } else {
            eprintln!("{}error:{} {msg}", self.c(RED), self.c(RESET));
        }
    }

    pub fn check(&self, name: &str, ok: bool, detail: &str) {
        let (sym, col) = if ok { ("✓", GREEN) } else { ("✗", RED) };
        println!(
            "{}{sym}{} {:<28} {}{detail}{}",
            self.c(col),
            self.c(RESET),
            name,
            self.c(DIM),
            self.c(RESET)
        );
    }

    fn sev_badge(&self, s: Severity) -> String {
        format!(
            "{}{}{:<8}{}",
            self.c(sev_rgb(s)),
            self.c(BOLD),
            s.as_str().to_uppercase(),
            self.c(RESET)
        )
    }
}

pub fn banner(out: &Out) {
    eprintln!(
        "{}{}SecurityPassDetector{} {}· local, read-only · nothing leaves this machine{}",
        out.c(TEAL),
        out.c(BOLD),
        out.c(RESET),
        out.c(DIM),
        out.c(RESET)
    );
}

fn human_bytes(b: u64) -> String {
    const U: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut v = b as f64;
    let mut i = 0;
    while v >= 1024.0 && i < U.len() - 1 {
        v /= 1024.0;
        i += 1;
    }
    if i == 0 {
        format!("{b} B")
    } else {
        format!("{v:.1} {}", U[i])
    }
}

pub fn progress_line(p: &Progress) {
    let pct = if p.bytes_total > 0 {
        (p.bytes_done as f64 * 100.0 / p.bytes_total as f64).min(100.0)
    } else {
        0.0
    };
    let width = 24;
    let filled = ((pct / 100.0) * width as f64).round() as usize;
    let bar: String = "█".repeat(filled) + &"░".repeat(width - filled);
    let mut e = std::io::stderr();
    let _ = write!(
        e,
        "\r  {bar} {pct:5.1}%  {}/{} files · {} · {} findings   ",
        p.files_done,
        p.files_total,
        human_bytes(p.bytes_done),
        p.findings
    );
    let _ = e.flush();
}

pub fn progress_done() {
    let mut e = std::io::stderr();
    let _ = write!(e, "\r{}\r", " ".repeat(96));
    let _ = e.flush();
}

pub fn print_sources(out: &Out, s: &[SourceSummary]) {
    for src in s {
        let status = match src.status.as_str() {
            "supported" => format!("{}found{}", out.c(GREEN), out.c(RESET)),
            "not_found" => format!("{}not found{}", out.c(DIM), out.c(RESET)),
            other => format!("{}{other}{}", out.c(YELLOW), out.c(RESET)),
        };
        println!(
            "{}{}{}{}  {}  {}{}{}",
            out.c(BOLD),
            out.c(TEAL),
            agent_label(src.agent),
            out.c(RESET),
            status,
            out.c(DIM),
            src.root,
            out.c(RESET)
        );
        if src.root_origin != "default" {
            println!("  {}from {}{}", out.c(DIM), src.root_origin, out.c(RESET));
        }
        if src.exists {
            println!(
                "  {} files · {} · {} sessions{}",
                src.files,
                human_bytes(src.bytes),
                src.sessions,
                src.last_modified
                    .as_ref()
                    .map(|l| format!(" · last change {l}"))
                    .unwrap_or_default()
            );
            for a in src.areas.iter().filter(|a| a.exists) {
                let opt = if a.deep_only {
                    " [deep, opt-in]"
                } else if !a.default_enabled {
                    " [opt-in]"
                } else {
                    ""
                };
                println!(
                    "    {:<22} {:>6} files {:>10}{}{}{}",
                    a.id,
                    a.files,
                    human_bytes(a.bytes),
                    out.c(DIM),
                    opt,
                    out.c(RESET)
                );
            }
        }
        println!();
    }
    println!(
        "{}Credential stores (.credentials.json, auth.json) are never read.{}",
        out.c(DIM),
        out.c(RESET)
    );
}

fn agent_label(a: Agent) -> &'static str {
    a.label()
}

pub fn print_scan(out: &Out, r: &ScanReport, show: usize, stored: bool) {
    let s = &r.summary;
    if !out.quiet {
        eprintln!(
            "{}Scanned {} file{} ({}, {} records) in {:.2}s{}{}",
            out.c(DIM),
            r.files_scanned,
            if r.files_scanned == 1 { "" } else { "s" },
            human_bytes(r.bytes_scanned),
            r.records,
            r.duration_ms as f64 / 1000.0,
            if r.files_unchanged > 0 {
                format!(" · {} unchanged skipped", r.files_unchanged)
            } else {
                String::new()
            },
            out.c(RESET)
        );
        if r.roots.is_empty() {
            eprintln!(
                "{}No AI agent data found. Use --path to scan a directory or `spd sources list`.{}",
                out.c(YELLOW),
                out.c(RESET)
            );
        }
        eprintln!();
    }
    let mut list: Vec<&Finding> = r.findings.iter().collect();
    list.sort_by(|a, b| {
        b.risk
            .score
            .cmp(&a.risk.score)
            .then(a.location.path.cmp(&b.location.path))
            .then(a.location.line.cmp(&b.location.line))
    });
    for f in list.iter().take(show) {
        print_finding_line(out, f);
    }
    if list.len() > show {
        println!(
            "{}… and {} more. Use `spd findings list` or --show N.{}",
            out.c(DIM),
            list.len() - show,
            out.c(RESET)
        );
    }
    if !list.is_empty() {
        println!();
    }
    print_summary_line(out, s);
    let issues = r
        .issues
        .iter()
        .filter(|i| i.kind != IssueKind::Skipped)
        .count();
    let skipped = r.issues.len() - issues;
    if issues > 0 || skipped > 0 {
        println!(
            "{}{} file/record issue{} (partial or malformed records were still scanned as text){}{}",
            out.c(DIM),
            issues,
            if issues == 1 { "" } else { "s" },
            if skipped > 0 {
                format!(" · {skipped} skipped (links / limits)")
            } else {
                String::new()
            },
            out.c(RESET)
        );
    }
    if !r.findings.is_empty() {
        println!(
            "{}Nothing was modified. Rotate real credentials first — editing a transcript does not revoke them.{}",
            out.c(DIM),
            out.c(RESET)
        );
        if stored {
            println!(
                "{}Details: spd findings show <id> · Report: spd report --format html -o report.html{}",
                out.c(DIM),
                out.c(RESET)
            );
        }
    }
}

fn print_finding_line(out: &Out, f: &Finding) {
    println!(
        "{} {}{:>3}{} {:<34} {}{:<28}{} {}{}{}",
        out.sev_badge(f.severity),
        out.c(BOLD),
        f.risk.score,
        out.c(RESET),
        truncate(&f.rule_name, 34),
        out.c(SKY),
        truncate(&f.masked, 28),
        out.c(RESET),
        out.c(DIM),
        f.origin.label(),
        out.c(RESET)
    );
    println!(
        "         {}{}{}  {}id {}{}",
        out.c(DIM),
        f.location.editor_ref_display(),
        out.c(RESET),
        out.c(DIM),
        &f.id[..10.min(f.id.len())],
        out.c(RESET)
    );
}

trait EditorRef {
    fn editor_ref_display(&self) -> String;
}

impl EditorRef for Location {
    fn editor_ref_display(&self) -> String {
        if self.line == 0 {
            format!("{} @ byte {}", self.path, self.byte_offset)
        } else if self.compressed {
            format!(
                "{} (zstd) line {} col {}",
                self.path, self.line, self.column
            )
        } else {
            self.editor_ref()
        }
    }
}

fn truncate(s: &str, n: usize) -> String {
    if s.chars().count() <= n {
        s.to_string()
    } else {
        let t: String = s.chars().take(n - 1).collect();
        format!("{t}…")
    }
}

fn print_summary_line(out: &Out, s: &Summary) {
    if s.total == 0 {
        println!(
            "{}{}✓ No possible secrets found.{} {}(This does not guarantee that none exist.){}",
            out.c(GREEN),
            out.c(BOLD),
            out.c(RESET),
            out.c(DIM),
            out.c(RESET)
        );
        return;
    }
    let parts: Vec<String> = Severity::ALL
        .iter()
        .filter_map(|sev| {
            s.by_severity
                .get(sev.as_str())
                .filter(|n| **n > 0)
                .map(|n| {
                    format!(
                        "{}{n} {}{}",
                        out.c(sev_rgb(*sev)),
                        sev.as_str(),
                        out.c(RESET)
                    )
                })
        })
        .collect();
    println!(
        "{}{} finding{}{} ({} unique secret{}) · {} · posture {}{}/100{}",
        out.c(BOLD),
        s.total,
        if s.total == 1 { "" } else { "s" },
        out.c(RESET),
        s.unique_fingerprints,
        if s.unique_fingerprints == 1 { "" } else { "s" },
        parts.join(", "),
        out.c(BOLD),
        s.posture_score,
        out.c(RESET)
    );
}

pub fn print_summary(out: &Out, s: &Summary, last: Option<&RunInfo>, suppressed: usize) {
    if let Some(l) = last {
        println!(
            "{}Last scan {} ({} mode, {} files, {:.2}s){}",
            out.c(DIM),
            l.finished_at,
            l.mode,
            l.files_scanned + l.files_unchanged,
            l.duration_ms as f64 / 1000.0,
            out.c(RESET)
        );
    } else {
        println!("No scans yet. Run `spd scan`.");
        return;
    }
    print_summary_line(out, s);
    let table = |title: &str, m: &std::collections::BTreeMap<String, usize>| {
        if m.is_empty() {
            return;
        }
        println!("\n{}{title}{}", out.c(BOLD), out.c(RESET));
        let mut v: Vec<_> = m.iter().collect();
        v.sort_by(|a, b| b.1.cmp(a.1));
        let max = *v[0].1 as f64;
        for (k, n) in v {
            let w = ((*n as f64 / max) * 24.0).ceil() as usize;
            println!(
                "  {:<30} {:>6}  {}{}{}",
                truncate(k, 30),
                n,
                out.c(TEAL),
                "▇".repeat(w),
                out.c(RESET)
            );
        }
    };
    table("By category", &s.by_category);
    table("By agent", &s.by_agent);
    table("By origin", &s.by_origin);
    table("By project", &s.by_project);
    if suppressed > 0 {
        println!(
            "\n{}{suppressed} finding(s) hidden by exceptions.{}",
            out.c(DIM),
            out.c(RESET)
        );
    }
}

pub fn print_findings(out: &Out, list: &[Finding], statuses: &HashMap<String, RemediationStatus>) {
    if list.is_empty() {
        println!("No findings match.");
        return;
    }
    for f in list {
        print_finding_line(out, f);
        if let Some(s) = statuses.get(&f.fingerprint) {
            println!(
                "         {}status: {}{}",
                out.c(DIM),
                s.as_str().replace('_', " "),
                out.c(RESET)
            );
        }
    }
}

pub fn print_detail(
    out: &Out,
    all: &[Finding],
    status: Option<RemediationStatus>,
    rule: Option<&Rule>,
) {
    let f = &all[0];
    println!(
        "{} {}{}{}",
        out.sev_badge(f.severity),
        out.c(BOLD),
        f.rule_name,
        out.c(RESET)
    );
    println!("  {}{}{}", out.c(SKY), f.masked, out.c(RESET));
    println!();
    let kv = |k: &str, v: String| println!("  {}{:<16}{} {v}", out.c(DIM), k, out.c(RESET));
    kv(
        "What",
        format!(
            "{} ({}, {} characters)",
            f.rule_name, f.category, f.secret_len
        ),
    );
    if let Some(r) = rule {
        kv("Why", r.description.clone());
        kv("Rule", format!("{} ({})", r.id, r.origin));
    }
    kv(
        "Confidence",
        format!(
            "{}/100 ({}){}",
            f.confidence,
            f.confidence_level.as_str().replace('_', " "),
            if f.notes.is_empty() {
                String::new()
            } else {
                format!(" — {}", f.notes.join("; "))
            }
        ),
    );
    kv(
        "Exposure",
        format!("{} — found in {}", f.exposure.label(), f.origin.label()),
    );
    kv(
        "Risk",
        format!("{}/100 ({})", f.risk.score, f.risk.level.label()),
    );
    for factor in &f.risk.factors {
        println!(
            "  {:<16}   {}{:+4}{}  {}",
            "",
            out.c(DIM),
            factor.delta,
            out.c(RESET),
            factor.label
        );
    }
    kv(
        "Status",
        status
            .map(|s| s.as_str().replace('_', " "))
            .unwrap_or_else(|| "new".into()),
    );
    kv("Fingerprint", f.fingerprint.clone());
    if let Some(p) = &f.project {
        kv("Project", p.clone());
    }
    println!();
    println!("{}Occurrences ({}){}", out.c(BOLD), all.len(), out.c(RESET));
    for o in all {
        println!(
            "  {}  {}{}{}  {}{}",
            o.location.editor_ref_display(),
            out.c(DIM),
            o.origin.label(),
            out.c(RESET),
            o.timestamp.as_deref().unwrap_or(""),
            o.location
                .json_path
                .as_ref()
                .map(|p| format!("  [{p}]"))
                .unwrap_or_default()
        );
    }
    let a = remediation::advice(&f.remediation);
    println!();
    println!("{}What to do: {}{}", out.c(BOLD), a.title_en, out.c(RESET));
    for (i, s) in a.steps_en.iter().enumerate() {
        println!("  {}. {s}", i + 1);
    }
    for s in remediation::ALWAYS_EN {
        println!("  {}•{} {s}", out.c(TEAL), out.c(RESET));
    }
    println!();
    println!(
        "{}Open in VS Code:  code -g \"{}\"{}",
        out.c(DIM),
        f.location.editor_ref(),
        out.c(RESET)
    );
    println!(
        "{}Mark handled:     spd findings status {} rotated{}",
        out.c(DIM),
        f.fingerprint,
        out.c(RESET)
    );
}

pub fn print_rules(out: &Out, list: &[RuleInfo]) {
    let mut cat = String::new();
    for r in list {
        if r.category != cat {
            cat = r.category.clone();
            println!("\n{}{}{}{}", out.c(BOLD), out.c(TEAL), cat, out.c(RESET));
        }
        println!(
            "  {} {:<30} {}{}{}{}",
            out.sev_badge(r.severity),
            r.id,
            out.c(DIM),
            r.name,
            if r.deep_only { " [deep]" } else { "" },
            out.c(RESET)
        );
    }
    println!("\n{} rules.", list.len());
}

pub fn print_redaction(out: &Out, s: &spd_core::redact::RedactionSummary) {
    out.success(&format!("Redacted copy written: {}", s.output));
    println!(
        "  {} redaction{} applied",
        s.redactions,
        if s.redactions == 1 { "" } else { "s" }
    );
    for (c, n) in &s.by_category {
        println!("    {c:<18} {n}");
    }
    if let Some((ok, total)) = s.valid_jsonl_records {
        println!("  JSONL records valid: {ok}/{total}");
    }
    if s.remaining_findings > 0 {
        out.warn(&format!(
            "{} possible secret(s) still detected in the copy — review it manually.",
            s.remaining_findings
        ));
    } else {
        println!("  Verification scan of the copy: no remaining findings.");
    }
    println!(
        "  {}The original file was not modified.{}",
        out.c(DIM),
        out.c(RESET)
    );
    out.warn(spd_core::redact::WARNING);
}
