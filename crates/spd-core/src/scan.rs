//! Scan orchestration: plan → parallel bounded scan → correlation → risk → summary.

use crate::detect::{DetectOptions, Detector};
use crate::fingerprint::FingerprintKey;
use crate::model::*;
use crate::risk;
use crate::rules::{RULES_VERSION, RuleSet};
use crate::scanfile::{self, FileResult, Limits};
use crate::sources::{self, AgentRoot, FileJob, Walk};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ScanMode {
    /// Only files that changed since the previous scan.
    Quick,
    #[default]
    Full,
    /// Full + entropy-based detection + opt-in areas (SQLite state).
    Deep,
    /// Personal data and confidential information only.
    Privacy,
}

impl ScanMode {
    pub fn as_str(self) -> &'static str {
        match self {
            ScanMode::Quick => "quick",
            ScanMode::Full => "full",
            ScanMode::Deep => "deep",
            ScanMode::Privacy => "privacy",
        }
    }
}

/// What to scan.
#[derive(Debug, Clone, Default)]
pub struct ScanRequest {
    pub mode: ScanMode,
    /// Restrict to these agents (empty = all).
    pub agents: Vec<Agent>,
    /// Explicit area ids (empty = default areas for the mode).
    pub areas: Vec<String>,
    /// Include opt-in areas (config, backups).
    pub include_optional: bool,
    /// Files / directories selected by the user (scanned instead of agent roots when non-empty
    /// and `agents` is empty).
    pub custom_paths: Vec<PathBuf>,
    pub allow_other_profiles: bool,
    /// Only findings whose project (cwd) or path contains this text (case-insensitive).
    pub project: Option<String>,
    pub categories: Vec<String>,
    pub disabled_rules: Vec<String>,
    pub min_severity: Option<Severity>,
    /// Worker threads (0 = number of CPUs, capped at 8).
    pub threads: usize,
    pub limits: Limits,
    /// Override agent roots (tests, custom config dirs). `None` = from environment.
    pub roots: Option<Vec<AgentRoot>>,
    /// For Quick Scan: known file states (path → (size, mtime secs)); unchanged files are skipped.
    pub known_files: Option<HashMap<String, (u64, i64)>>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Progress {
    pub files_done: u64,
    pub files_total: u64,
    pub bytes_done: u64,
    pub bytes_total: u64,
    pub findings: u64,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Summary {
    pub total: usize,
    pub unique_fingerprints: usize,
    pub by_severity: BTreeMap<String, usize>,
    pub by_category: BTreeMap<String, usize>,
    pub by_agent: BTreeMap<String, usize>,
    pub by_origin: BTreeMap<String, usize>,
    pub by_project: BTreeMap<String, usize>,
    pub files_with_findings: usize,
    pub sessions_with_findings: usize,
    pub privacy_findings: usize,
    /// 0-100, see `risk::posture`.
    pub posture_score: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanReport {
    pub tool: String,
    pub version: String,
    pub rules_version: String,
    pub rules_enabled: usize,
    pub mode: ScanMode,
    pub started_at: String,
    pub finished_at: String,
    pub duration_ms: u64,
    pub cancelled: bool,
    pub roots: Vec<String>,
    pub areas: Vec<String>,
    pub files_planned: u64,
    pub files_scanned: u64,
    pub files_unchanged: u64,
    pub bytes_scanned: u64,
    pub records: u64,
    pub skipped_blobs: u64,
    pub findings: Vec<Finding>,
    pub issues: Vec<ScanIssue>,
    pub summary: Summary,
    /// Paths of every file that was scanned in this run (used by incremental storage).
    #[serde(default)]
    pub scanned_files: Vec<ScannedFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScannedFile {
    pub path: String,
    pub agent: Agent,
    pub area: String,
    pub size: u64,
    pub mtime: i64,
}

fn mtime_secs(t: Option<SystemTime>) -> i64 {
    t.and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Resolve which areas to scan for the request.
fn selected_areas(req: &ScanRequest) -> Vec<&'static sources::Area> {
    sources::AREAS
        .iter()
        .filter(|a| req.agents.is_empty() || req.agents.contains(&a.agent))
        .filter(|a| {
            // Deep-only areas (e.g. SQLite state) never run outside Deep Scan, even when selected.
            if a.deep_only && req.mode != ScanMode::Deep {
                return false;
            }
            if !req.areas.is_empty() {
                return req.areas.iter().any(|x| x == a.id);
            }
            a.default_enabled || req.include_optional || (req.mode == ScanMode::Deep && a.deep_only)
        })
        .collect()
}

/// Build the list of files to scan.
pub fn plan(req: &ScanRequest) -> (Vec<FileJob>, Vec<ScanIssue>, Vec<String>, Vec<String>) {
    let mut walk = Walk {
        jobs: Vec::new(),
        issues: Vec::new(),
        skipped_links: 0,
    };
    let mut roots_used = Vec::new();
    let mut areas_used = Vec::new();
    let use_agents = req.custom_paths.is_empty() || !req.agents.is_empty();
    if use_agents {
        let roots = req.roots.clone().unwrap_or_else(sources::agent_roots);
        let areas = selected_areas(req);
        for root in roots
            .iter()
            .filter(|r| req.agents.is_empty() || req.agents.contains(&r.agent))
        {
            if !root.path.is_dir() {
                continue;
            }
            roots_used.push(root.path.display().to_string());
            for a in areas.iter().filter(|a| a.agent == root.agent) {
                areas_used.push(a.id.to_string());
                sources::walk_area(root.agent, a.id, &root.path.join(a.rel), &mut walk);
            }
        }
    }
    for p in &req.custom_paths {
        match sources::check_custom_path(p, req.allow_other_profiles) {
            Ok(canon) => {
                roots_used.push(canon.display().to_string());
                areas_used.push("custom".into());
                sources::walk_custom(&canon, &mut walk);
            }
            Err(message) => walk.issues.push(ScanIssue {
                path: p.display().to_string(),
                line: None,
                kind: IssueKind::Skipped,
                message,
            }),
        }
    }
    // De-duplicate (the same file could be selected twice) and filter by project path early.
    let mut seen = HashSet::new();
    walk.jobs.retain(|j| seen.insert(j.path.clone()));
    areas_used.sort();
    areas_used.dedup();
    (walk.jobs, walk.issues, roots_used, areas_used)
}

/// Run a scan. `progress` is called from worker threads (throttled); `cancel` stops it early.
pub fn run(
    req: &ScanRequest,
    rules: Arc<RuleSet>,
    key: &FingerprintKey,
    statuses: &HashMap<String, RemediationStatus>,
    progress: &(dyn Fn(&Progress) + Sync),
    cancel: &AtomicBool,
) -> ScanReport {
    let started = SystemTime::now();
    let t0 = Instant::now();
    let opts = DetectOptions {
        deep: req.mode == ScanMode::Deep,
        privacy_only: req.mode == ScanMode::Privacy,
        no_privacy: false,
        categories: req.categories.clone(),
        disabled_rules: req.disabled_rules.clone(),
        min_severity: req.min_severity,
    };
    let det = Detector::new(rules, &opts);
    let (mut jobs, mut issues, roots, areas) = plan(req);
    let files_planned = jobs.len() as u64;
    let mut files_unchanged = 0;
    if let (ScanMode::Quick, Some(known)) = (req.mode, &req.known_files) {
        jobs.retain(|j| {
            let k = j.path.display().to_string();
            let same = known
                .get(&k)
                .is_some_and(|&(size, m)| size == j.size && m == mtime_secs(j.modified));
            if same {
                files_unchanged += 1;
            }
            !same
        });
    }
    // Large files first for better load balancing.
    jobs.sort_by_key(|j| std::cmp::Reverse(j.size));
    let bytes_total: u64 = jobs.iter().map(|j| j.size).sum();
    let files_total = jobs.len() as u64;
    let files_done = AtomicU64::new(0);
    let bytes_done = AtomicU64::new(0);
    let found = AtomicU64::new(0);
    let last_report = Mutex::new(Instant::now() - Duration::from_secs(1));
    let threads = if req.threads == 0 {
        std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4)
            .min(8)
    } else {
        req.threads.min(64)
    };
    let report_progress = |force: bool| {
        let now = Instant::now();
        let mut last = match last_report.lock() {
            Ok(l) => l,
            Err(p) => p.into_inner(),
        };
        if force || now.duration_since(*last) >= Duration::from_millis(100) {
            *last = now;
            progress(&Progress {
                files_done: files_done.load(Ordering::Relaxed),
                files_total,
                bytes_done: bytes_done.load(Ordering::Relaxed),
                bytes_total,
                findings: found.load(Ordering::Relaxed),
                elapsed_ms: t0.elapsed().as_millis() as u64,
            });
        }
    };
    report_progress(true);
    let scan_one = |job: &FileJob| -> Option<(FileJob, FileResult)> {
        if cancel.load(Ordering::Relaxed) {
            return None;
        }
        let r = scanfile::scan_file(job, &det, key, &req.limits, cancel);
        files_done.fetch_add(1, Ordering::Relaxed);
        bytes_done.fetch_add(job.size, Ordering::Relaxed);
        found.fetch_add(r.findings.len() as u64, Ordering::Relaxed);
        report_progress(false);
        Some((job.clone(), r))
    };
    let results: Vec<(FileJob, FileResult)> = match rayon::ThreadPoolBuilder::new()
        .num_threads(threads)
        .thread_name(|i| format!("spd-scan-{i}"))
        .build()
    {
        Ok(pool) => pool.install(|| jobs.par_iter().filter_map(scan_one).collect()),
        Err(_) => jobs.iter().filter_map(scan_one).collect(),
    };
    report_progress(true);
    let cancelled = cancel.load(Ordering::Relaxed);
    let mut findings = Vec::new();
    let mut records = 0;
    let mut bytes = 0;
    let mut skipped_blobs = 0;
    let mut scanned_files = Vec::new();
    for (job, r) in results {
        records += r.records;
        bytes += r.bytes;
        skipped_blobs += r.skipped_blobs;
        findings.extend(r.findings);
        issues.extend(r.issues);
        scanned_files.push(ScannedFile {
            path: job.path.display().to_string(),
            agent: job.agent,
            area: job.area.clone(),
            size: job.size,
            mtime: mtime_secs(job.modified),
        });
    }
    if let Some(p) = &req.project {
        let needle = p.to_lowercase();
        findings.retain(|f| {
            f.project
                .as_deref()
                .is_some_and(|x| x.to_lowercase().contains(&needle))
                || f.location.path.to_lowercase().contains(&needle)
        });
    }
    finalize(&mut findings, statuses);
    let summary = summarize(&findings, statuses);
    ScanReport {
        tool: "SecurityPassDetector".into(),
        version: env!("CARGO_PKG_VERSION").into(),
        rules_version: RULES_VERSION.into(),
        rules_enabled: det.enabled_count(),
        mode: req.mode,
        started_at: crate::time::iso_from_system(started),
        finished_at: crate::time::now_iso(),
        duration_ms: t0.elapsed().as_millis() as u64,
        cancelled,
        roots,
        areas,
        files_planned,
        files_scanned: scanned_files.len() as u64,
        files_unchanged,
        bytes_scanned: bytes,
        records,
        skipped_blobs,
        findings,
        issues,
        summary,
        scanned_files,
    }
}

/// Sort, correlate by fingerprint and compute risk for every finding.
pub fn finalize(findings: &mut [Finding], statuses: &HashMap<String, RemediationStatus>) {
    findings.sort_by(|a, b| {
        a.location
            .path
            .cmp(&b.location.path)
            .then(a.location.line.cmp(&b.location.line))
            .then(a.location.column.cmp(&b.location.column))
    });
    struct G {
        n: usize,
        sessions: HashSet<String>,
        agents: HashSet<Agent>,
    }
    let mut groups: HashMap<String, G> = HashMap::new();
    for f in findings.iter() {
        let g = groups.entry(f.fingerprint.clone()).or_insert_with(|| G {
            n: 0,
            sessions: HashSet::new(),
            agents: HashSet::new(),
        });
        g.n += 1;
        if let Some(s) = &f.session_id {
            g.sessions.insert(s.clone());
        }
        g.agents.insert(f.agent);
    }
    let secs = mtime_secs(Some(SystemTime::now()));
    let recent_cutoff = crate::time::iso_from_unix(secs - 7 * 86_400);
    let old_cutoff = crate::time::iso_from_unix(secs - 90 * 86_400);
    for f in findings.iter_mut() {
        let g = &groups[&f.fingerprint];
        let ctx = risk::Context {
            occurrences: g.n,
            sessions: g.sessions.len(),
            agents: g.agents.len(),
            status: statuses.get(&f.fingerprint).copied(),
            recent_cutoff: recent_cutoff.clone(),
            old_cutoff: old_cutoff.clone(),
        };
        f.risk = risk::assess(f, &ctx);
    }
}

pub fn summarize(findings: &[Finding], statuses: &HashMap<String, RemediationStatus>) -> Summary {
    let mut s = Summary {
        total: findings.len(),
        ..Default::default()
    };
    let mut fps: HashMap<&str, Severity> = HashMap::new();
    let mut files = HashSet::new();
    let mut sessions = HashSet::new();
    for f in findings {
        *s.by_severity.entry(f.severity.as_str().into()).or_default() += 1;
        *s.by_category.entry(f.category.clone()).or_default() += 1;
        *s.by_agent.entry(f.agent.as_str().into()).or_default() += 1;
        *s.by_origin.entry(f.origin.as_str().into()).or_default() += 1;
        if let Some(p) = &f.project {
            *s.by_project.entry(p.clone()).or_default() += 1;
        }
        if f.privacy {
            s.privacy_findings += 1;
        }
        files.insert(f.location.path.as_str());
        if let Some(x) = &f.session_id {
            sessions.insert(x.as_str());
        }
        let e = fps.entry(f.fingerprint.as_str()).or_insert(f.risk.level);
        if f.risk.level > *e {
            *e = f.risk.level;
        }
    }
    s.unique_fingerprints = fps.len();
    s.files_with_findings = files.len();
    s.sessions_with_findings = sessions.len();
    let open: Vec<Severity> = fps
        .iter()
        .filter(|(fp, _)| !statuses.get(**fp).is_some_and(|st| st.is_closed()))
        .map(|(_, l)| *l)
        .collect();
    s.posture_score = risk::posture(&open);
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testdata;

    fn roots(dir: &std::path::Path) -> Vec<AgentRoot> {
        vec![
            AgentRoot {
                agent: Agent::ClaudeCode,
                path: dir.join("claude"),
                origin: "test".into(),
            },
            AgentRoot {
                agent: Agent::Codex,
                path: dir.join("codex"),
                origin: "test".into(),
            },
        ]
    }

    fn home() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        testdata::write_claude_home(&dir.path().join("claude")).unwrap();
        testdata::write_codex_home(&dir.path().join("codex")).unwrap();
        testdata::write_compressed_rollout(&dir.path().join("codex")).unwrap();
        dir
    }

    fn scan(req: &ScanRequest) -> ScanReport {
        run(
            req,
            Arc::new(RuleSet::builtin().unwrap()),
            &FingerprintKey::from_bytes([3; 32]),
            &HashMap::new(),
            &|_| {},
            &AtomicBool::new(false),
        )
    }

    #[test]
    fn full_scan_of_synthetic_homes() {
        let dir = home();
        let r = scan(&ScanRequest {
            roots: Some(roots(dir.path())),
            ..Default::default()
        });
        let ids: HashSet<&str> = r.findings.iter().map(|f| f.rule_id.as_str()).collect();
        for expected in [
            "github-token",
            "aws-access-key-id",
            "aws-secret-access-key",
            "pem-private-key",
            "anthropic-api-key",
            "openai-api-key",
            "stripe-secret-key",
            "db-uri-password",
            "jwt",
            "mysql-cli-password",
            "laravel-db-password",
        ] {
            assert!(ids.contains(expected), "missing {expected}: {ids:?}");
        }
        // Credential stores were never read.
        assert!(
            !r.findings
                .iter()
                .any(|f| f.location.path.contains(".credentials.json")
                    || f.location.path.ends_with("auth.json"))
        );
        // The clean project produced nothing.
        assert!(
            !r.findings
                .iter()
                .any(|f| f.location.path.contains("clean-project"))
        );
        // Both agents and the compressed rollout were covered.
        assert!(
            r.findings
                .iter()
                .any(|f| f.agent == Agent::Codex && f.location.compressed)
        );
        assert!(r.findings.iter().any(|f| f.agent == Agent::ClaudeCode));
        // The same password in many places correlates into one fingerprint.
        let pw_fp: HashSet<_> = r
            .findings
            .iter()
            .filter(|f| f.rule_id == "db-password-env" || f.rule_id == "mysql-cli-password")
            .map(|f| f.fingerprint.clone())
            .collect();
        assert_eq!(pw_fp.len(), 1);
        assert!(
            r.findings
                .iter()
                .any(|f| f.risk.factors.iter().any(|x| x.label.contains("sessions")))
        );
        assert!(r.summary.posture_score < 50);
        assert!(r.issues.iter().any(|i| i.kind == IssueKind::PartialRecord));
        // Origins are labelled.
        let tool = r
            .findings
            .iter()
            .find(|f| f.rule_id == "aws-access-key-id")
            .unwrap();
        assert_eq!(tool.origin, Origin::ToolResult);
        assert_eq!(tool.project.as_deref(), Some("C:\\Work\\demo-shop"));
        assert!(tool.session_id.is_some());
    }

    #[test]
    fn filters_and_modes() {
        let dir = home();
        let codex_only = scan(&ScanRequest {
            roots: Some(roots(dir.path())),
            agents: vec![Agent::Codex],
            ..Default::default()
        });
        assert!(codex_only.findings.iter().all(|f| f.agent == Agent::Codex));
        let project = scan(&ScanRequest {
            roots: Some(roots(dir.path())),
            project: Some("payments".into()),
            ..Default::default()
        });
        assert!(!project.findings.is_empty());
        assert!(
            project.findings.iter().all(|f| f
                .project
                .as_deref()
                .unwrap_or("")
                .contains("payments"))
        );
        let privacy = scan(&ScanRequest {
            roots: Some(roots(dir.path())),
            mode: ScanMode::Privacy,
            ..Default::default()
        });
        assert!(privacy.findings.iter().all(|f| f.privacy));
    }

    #[test]
    fn quick_scan_skips_unchanged_files() {
        let dir = home();
        let full = scan(&ScanRequest {
            roots: Some(roots(dir.path())),
            ..Default::default()
        });
        let known: HashMap<String, (u64, i64)> = full
            .scanned_files
            .iter()
            .map(|f| (f.path.clone(), (f.size, f.mtime)))
            .collect();
        let quick = scan(&ScanRequest {
            roots: Some(roots(dir.path())),
            mode: ScanMode::Quick,
            known_files: Some(known),
            ..Default::default()
        });
        assert_eq!(quick.files_scanned, 0);
        assert_eq!(quick.files_unchanged, full.files_scanned);
    }

    #[test]
    fn cancellation_stops_early() {
        let dir = home();
        let cancel = AtomicBool::new(true);
        let r = run(
            &ScanRequest {
                roots: Some(roots(dir.path())),
                ..Default::default()
            },
            Arc::new(RuleSet::builtin().unwrap()),
            &FingerprintKey::from_bytes([3; 32]),
            &HashMap::new(),
            &|_| {},
            &cancel,
        );
        assert!(r.cancelled);
        assert_eq!(r.files_scanned, 0);
    }
}
