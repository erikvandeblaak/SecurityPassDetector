//! SecurityPassDetector desktop backend.
//!
//! The frontend has no filesystem, shell or network access. Everything goes through the typed,
//! validated commands below, and every payload that leaves Rust contains masked values only
//! (findings never carry raw secrets — see `spd_core::model::Finding`).

mod monitor;

use serde::{Deserialize, Serialize};
use spd_core::detect::{DetectOptions, Detector};
use spd_core::fingerprint::FingerprintKey;
use spd_core::model::*;
use spd_core::report::{self, Format};
use spd_core::rules::{RULES_VERSION, RuleInfo, RuleSet};
use spd_core::scan::{self, ScanMode, ScanRequest};
use spd_core::scanfile::Limits;
use spd_core::sources::{self, AgentRoot, SourceSummary};
use spd_core::store::{Exception, RunInfo, Snapshot, StatusEntry, Store};
use spd_core::{paths, redact, remediation, testdata};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

pub struct AppState {
    demo: AtomicBool,
    scanning: Arc<AtomicBool>,
    cancel: Arc<AtomicBool>,
    monitor: Mutex<Option<monitor::Monitor>>,
    close_to_tray: AtomicBool,
}

type CmdResult<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

impl AppState {
    fn data_dir(&self) -> PathBuf {
        if self.demo.load(Ordering::Relaxed) {
            paths::data_dir().join("demo")
        } else {
            paths::data_dir()
        }
    }
    fn store(&self) -> CmdResult<Store> {
        Store::open(&self.data_dir().join("spd.db")).map_err(err)
    }
    fn key(&self) -> CmdResult<FingerprintKey> {
        FingerprintKey::load_or_create(&paths::fingerprint_key()).map_err(err)
    }
    fn roots(&self) -> Vec<AgentRoot> {
        if self.demo.load(Ordering::Relaxed) {
            let home = self.data_dir().join("home");
            vec![
                AgentRoot {
                    agent: Agent::ClaudeCode,
                    path: home.join("claude"),
                    origin: "demo".into(),
                },
                AgentRoot {
                    agent: Agent::Codex,
                    path: home.join("codex"),
                    origin: "demo".into(),
                },
            ]
        } else {
            sources::agent_roots()
        }
    }
}

fn rules() -> CmdResult<Arc<RuleSet>> {
    let files = paths::user_rule_files();
    let refs: Vec<&Path> = files.iter().map(PathBuf::as_path).collect();
    RuleSet::load(&refs).map(Arc::new).map_err(|e| {
        e.iter()
            .map(|x| x.to_string())
            .collect::<Vec<_>>()
            .join("\n")
    })
}

#[derive(Serialize)]
struct AppInfo {
    version: &'static str,
    rules_version: &'static str,
    rules: usize,
    data_dir: String,
    demo: bool,
    platform: &'static str,
    developer: &'static str,
    website: &'static str,
    user_rule_files: Vec<String>,
}

#[tauri::command]
async fn app_info(state: State<'_, AppState>) -> CmdResult<AppInfo> {
    Ok(AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        rules_version: RULES_VERSION,
        rules: rules().map(|r| r.len()).unwrap_or(0),
        data_dir: state.data_dir().display().to_string(),
        demo: state.demo.load(Ordering::Relaxed),
        platform: std::env::consts::OS,
        developer: "Erik van de Blaak",
        website: "https://www.vandeblaak.com",
        user_rule_files: paths::user_rule_files()
            .iter()
            .map(|p| p.display().to_string())
            .collect(),
    })
}

/// Switch between real data and the clearly marked demo mode (synthetic data, separate database).
#[tauri::command]
async fn set_demo(state: State<'_, AppState>, enabled: bool) -> CmdResult<bool> {
    if state.scanning.load(Ordering::Relaxed) {
        return Err("a scan is running".into());
    }
    if let Some(m) = state.monitor.lock().map_err(err)?.take() {
        m.stop();
    }
    state.demo.store(enabled, Ordering::Relaxed);
    if enabled {
        let home = state.data_dir().join("home");
        if !home.join("claude").exists() {
            testdata::write_claude_home(&home.join("claude")).map_err(err)?;
            testdata::write_codex_home(&home.join("codex")).map_err(err)?;
            testdata::write_compressed_rollout(&home.join("codex")).map_err(err)?;
        }
    }
    Ok(enabled)
}

#[tauri::command]
async fn discover(state: State<'_, AppState>) -> CmdResult<Vec<SourceSummary>> {
    Ok(sources::discover(&state.roots()))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScanOptions {
    mode: String,
    #[serde(default)]
    agents: Vec<String>,
    #[serde(default)]
    areas: Vec<String>,
    #[serde(default)]
    include_optional: bool,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    categories: Vec<String>,
    #[serde(default)]
    custom_paths: Vec<String>,
    #[serde(default)]
    threads: usize,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScanFinished {
    cancelled: bool,
    files_scanned: u64,
    files_unchanged: u64,
    bytes_scanned: u64,
    duration_ms: u64,
    findings: usize,
    new_high_risk: usize,
    issues: usize,
}

fn parse_mode(s: &str) -> CmdResult<ScanMode> {
    Ok(match s {
        "quick" => ScanMode::Quick,
        "full" => ScanMode::Full,
        "deep" => ScanMode::Deep,
        "privacy" => ScanMode::Privacy,
        other => return Err(format!("unknown scan mode '{other}'")),
    })
}

fn build_request(state: &AppState, o: &ScanOptions, store: &Store) -> CmdResult<ScanRequest> {
    let mode = parse_mode(&o.mode)?;
    let mut agents = Vec::new();
    for a in &o.agents {
        agents.push(Agent::parse(a).ok_or_else(|| format!("unknown agent '{a}'"))?);
    }
    for a in &o.areas {
        if sources::area(a).is_none() {
            return Err(format!("unknown area '{a}'"));
        }
    }
    if o.custom_paths.len() > 64 || o.categories.len() > 64 || o.areas.len() > 64 {
        return Err("too many items".into());
    }
    let custom_paths: Vec<PathBuf> = o
        .custom_paths
        .iter()
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .collect();
    Ok(ScanRequest {
        mode,
        agents,
        areas: o.areas.clone(),
        include_optional: o.include_optional,
        custom_paths,
        allow_other_profiles: false,
        project: o
            .project
            .clone()
            .filter(|p| !p.trim().is_empty())
            .map(|p| p.chars().take(256).collect()),
        categories: o.categories.clone(),
        disabled_rules: Vec::new(),
        min_severity: None,
        threads: o.threads.min(32),
        limits: Limits::default(),
        roots: Some(state.roots()),
        known_files: if mode == ScanMode::Quick {
            Some(store.file_states().map_err(err)?)
        } else {
            None
        },
    })
}

/// Run a scan (and persist it). Used by the UI and by the live monitor.
pub(crate) fn run_scan_blocking(
    app: &AppHandle,
    opts: &ScanOptions,
    notify_new: bool,
) -> CmdResult<ScanFinished> {
    let state = app.state::<AppState>();
    if state.scanning.swap(true, Ordering::SeqCst) {
        return Err("a scan is already running".into());
    }
    let result = (|| {
        state.cancel.store(false, Ordering::SeqCst);
        let mut store = state.store()?;
        let statuses = store.statuses().map_err(err)?;
        let before: std::collections::HashSet<String> = store
            .snapshot()
            .map_err(err)?
            .findings
            .into_iter()
            .map(|f| f.fingerprint)
            .collect();
        let req = build_request(&state, opts, &store)?;
        let key = state.key()?;
        let handle = app.clone();
        let progress = move |p: &scan::Progress| {
            let _ = handle.emit("scan://progress", p);
        };
        let r = scan::run(&req, rules()?, &key, &statuses, &progress, &state.cancel);
        store.save(&r).map_err(err)?;
        let snap = store.snapshot().map_err(err)?;
        let new_high_risk = snap
            .findings
            .iter()
            .filter(|f| f.risk.level >= Severity::High && !before.contains(&f.fingerprint))
            .map(|f| f.fingerprint.clone())
            .collect::<std::collections::HashSet<_>>()
            .len();
        Ok(ScanFinished {
            cancelled: r.cancelled,
            files_scanned: r.files_scanned,
            files_unchanged: r.files_unchanged,
            bytes_scanned: r.bytes_scanned,
            duration_ms: r.duration_ms,
            findings: snap.findings.len(),
            new_high_risk,
            issues: r.issues.len(),
        })
    })();
    state.scanning.store(false, Ordering::SeqCst);
    if let Ok(done) = &result {
        let _ = app.emit("scan://finished", done);
        if notify_new && done.new_high_risk > 0 {
            notify(app, done.new_high_risk);
        }
    }
    result
}

/// Native notification. Never contains secret values, paths or project names.
fn notify(app: &AppHandle, n: usize) {
    use tauri_plugin_notification::NotificationExt;
    let body = if n == 1 {
        "SecurityPassDetector detected a new high-risk finding.".to_string()
    } else {
        format!("SecurityPassDetector detected {n} new high-risk findings.")
    };
    let _ = app
        .notification()
        .builder()
        .title("SecurityPassDetector")
        .body(body)
        .show();
}

#[tauri::command]
async fn start_scan(
    app: AppHandle,
    state: State<'_, AppState>,
    options: ScanOptions,
) -> CmdResult<()> {
    if state.scanning.load(Ordering::Relaxed) {
        return Err("a scan is already running".into());
    }
    parse_mode(&options.mode)?;
    std::thread::Builder::new()
        .name("spd-scan".into())
        .spawn(move || {
            if let Err(e) = run_scan_blocking(&app, &options, false) {
                let _ = app.emit("scan://error", e);
            }
        })
        .map_err(err)?;
    Ok(())
}

#[tauri::command]
fn cancel_scan(state: State<'_, AppState>) {
    state.cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn scan_running(state: State<'_, AppState>) -> bool {
    state.scanning.load(Ordering::Relaxed)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SnapshotDto {
    #[serde(flatten)]
    snapshot: Snapshot,
    statuses: Vec<StatusEntry>,
    seen: HashMap<String, (String, String)>,
    runs: Vec<RunInfo>,
    demo: bool,
}

#[tauri::command]
async fn snapshot(state: State<'_, AppState>) -> CmdResult<SnapshotDto> {
    let store = state.store()?;
    Ok(SnapshotDto {
        snapshot: store.snapshot().map_err(err)?,
        statuses: store.status_entries().map_err(err)?,
        seen: store.seen_by_fingerprint().map_err(err)?,
        runs: store.runs(50).map_err(err)?,
        demo: state.demo.load(Ordering::Relaxed),
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FindingDetail {
    occurrences: Vec<Finding>,
    rule: Option<RuleInfo>,
    advice: &'static remediation::Advice,
    always_en: &'static [&'static str],
    always_nl: &'static [&'static str],
    status: Option<StatusEntry>,
    first_seen: Option<String>,
    last_seen: Option<String>,
}

#[tauri::command]
async fn finding_detail(state: State<'_, AppState>, id: String) -> CmdResult<FindingDetail> {
    let store = state.store()?;
    let snap = store.snapshot().map_err(err)?;
    let sel = snap
        .findings
        .iter()
        .find(|f| f.id == id || f.fingerprint == id)
        .cloned()
        .ok_or("finding not found")?;
    let mut occ: Vec<Finding> = snap
        .findings
        .into_iter()
        .filter(|f| f.fingerprint == sel.fingerprint)
        .collect();
    occ.sort_by_key(|f| f.id != sel.id);
    let rs = rules()?;
    let seen = store.seen_by_fingerprint().map_err(err)?;
    let s = seen.get(&sel.fingerprint);
    Ok(FindingDetail {
        rule: rs.by_id(&sel.rule_id).map(|r| r.info()),
        advice: remediation::advice(&sel.remediation),
        always_en: remediation::ALWAYS_EN,
        always_nl: remediation::ALWAYS_NL,
        status: store
            .status_entries()
            .map_err(err)?
            .into_iter()
            .find(|e| e.fingerprint == sel.fingerprint),
        first_seen: s.map(|x| x.0.clone()),
        last_seen: s.map(|x| x.1.clone()),
        occurrences: occ,
    })
}

fn valid_fp(fp: &str) -> bool {
    fp.len() == 16 && fp.chars().all(|c| c.is_ascii_hexdigit())
}

#[tauri::command]
async fn set_status(
    state: State<'_, AppState>,
    fingerprints: Vec<String>,
    status: String,
    note: String,
) -> CmdResult<usize> {
    let st = RemediationStatus::parse(&status).ok_or("unknown status")?;
    if fingerprints.len() > 10_000 || fingerprints.iter().any(|f| !valid_fp(f)) {
        return Err("invalid fingerprint".into());
    }
    let store = state.store()?;
    for fp in &fingerprints {
        store.set_status(fp, st, &note).map_err(err)?;
    }
    Ok(fingerprints.len())
}

#[tauri::command]
async fn exceptions(state: State<'_, AppState>) -> CmdResult<Vec<Exception>> {
    state.store()?.exceptions().map_err(err)
}

#[tauri::command]
async fn add_exception(
    state: State<'_, AppState>,
    kind: String,
    value: String,
    reason: String,
    expires_at: Option<String>,
) -> CmdResult<i64> {
    match kind.as_str() {
        "fingerprint" if valid_fp(&value) => {}
        "rule"
            if value.len() <= 64
                && value
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') => {}
        "path" if !value.trim().is_empty() && value.len() <= 1024 => {}
        _ => return Err("invalid exception".into()),
    }
    let expires = expires_at.filter(|e| {
        spd_core::time::sanitize_iso(&format!("{e}T00:00:00Z")).is_some()
            || spd_core::time::sanitize_iso(e).is_some()
    });
    state
        .store()?
        .add_exception(&kind, &value, &reason, expires.as_deref())
        .map_err(err)
}

#[tauri::command]
async fn remove_exception(state: State<'_, AppState>, id: i64) -> CmdResult<bool> {
    state.store()?.remove_exception(id).map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RulesDto {
    rules: Vec<RuleInfo>,
    version: &'static str,
    custom_path: String,
    custom_text: String,
    error: Option<String>,
}

#[tauri::command]
async fn list_rules() -> CmdResult<RulesDto> {
    let custom_path = paths::user_rules_dir().join("custom.toml");
    let custom_text = std::fs::read_to_string(&custom_path).unwrap_or_default();
    let (rules, error) = match rules() {
        Ok(r) => (r.rules().iter().map(|r| r.info()).collect(), None),
        Err(e) => (
            RuleSet::builtin()
                .map(|r| r.rules().iter().map(|r| r.info()).collect())
                .unwrap_or_default(),
            Some(e),
        ),
    };
    Ok(RulesDto {
        rules,
        version: RULES_VERSION,
        custom_path: custom_path.display().to_string(),
        custom_text,
        error,
    })
}

#[derive(Serialize)]
struct ValidationResult {
    valid: bool,
    rules: usize,
    errors: Vec<String>,
}

fn validate_text(text: &str) -> ValidationResult {
    let (rs, errs) = spd_core::rules::parse_rule_file(text, "custom.toml");
    let mut errors: Vec<String> = errs.iter().map(|e| e.to_string()).collect();
    if errors.is_empty() {
        let mut all: Vec<_> = RuleSet::builtin()
            .map(|b| b.rules().to_vec())
            .unwrap_or_default();
        let n = rs.len();
        all.extend(rs);
        if let Err(e) = RuleSet::from_rules(all) {
            errors.extend(e.iter().map(|x| x.to_string()));
        }
        return ValidationResult {
            valid: errors.is_empty(),
            rules: n,
            errors,
        };
    }
    ValidationResult {
        valid: false,
        rules: 0,
        errors,
    }
}

#[tauri::command]
async fn validate_custom_rules(text: String) -> CmdResult<ValidationResult> {
    if text.len() > 1024 * 1024 {
        return Err("rule file too large".into());
    }
    Ok(validate_text(&text))
}

#[tauri::command]
async fn save_custom_rules(text: String) -> CmdResult<ValidationResult> {
    if text.len() > 1024 * 1024 {
        return Err("rule file too large".into());
    }
    let v = validate_text(&text);
    if v.valid {
        let dir = paths::user_rules_dir();
        std::fs::create_dir_all(&dir).map_err(err)?;
        std::fs::write(dir.join("custom.toml"), text).map_err(err)?;
    }
    Ok(v)
}

/// Export the current findings. `path` comes from the native save dialog.
#[tauri::command]
async fn export_report(
    state: State<'_, AppState>,
    format: String,
    path: String,
) -> CmdResult<String> {
    let fmt = Format::parse(&format).ok_or("unknown format")?;
    let p = PathBuf::from(&path);
    if !p.is_absolute() || p.parent().is_none_or(|d| !d.is_dir()) {
        return Err("choose a valid location".into());
    }
    let store = state.store()?;
    let snap = store.snapshot().map_err(err)?;
    let lr = snap.last_run.clone();
    let rep = scan::ScanReport {
        tool: "SecurityPassDetector".into(),
        version: env!("CARGO_PKG_VERSION").into(),
        rules_version: lr
            .as_ref()
            .map(|r| r.rules_version.clone())
            .unwrap_or_else(|| RULES_VERSION.into()),
        rules_enabled: rules().map(|r| r.len()).unwrap_or(0),
        mode: lr
            .as_ref()
            .and_then(|r| parse_mode(&r.mode).ok())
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
        roots: state
            .roots()
            .iter()
            .map(|r| r.path.display().to_string())
            .collect(),
        areas: Vec::new(),
        files_planned: lr
            .as_ref()
            .map(|r| r.files_scanned + r.files_unchanged)
            .unwrap_or(0),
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
    };
    std::fs::write(&p, report::render(&rep, fmt)).map_err(err)?;
    Ok(p.display().to_string())
}

#[tauri::command]
async fn redact_copy(source: String, output: String) -> CmdResult<redact::RedactionSummary> {
    let src = PathBuf::from(&source);
    let out = PathBuf::from(&output);
    if !src.is_absolute() || !out.is_absolute() {
        return Err("absolute paths required".into());
    }
    let det = Detector::new(rules()?, &DetectOptions::default());
    let key = FingerprintKey::load_or_create(&paths::fingerprint_key()).map_err(err)?;
    redact::redact_file(&src, &out, &det, &key, &Limits::default()).map_err(err)
}

/// Location of a stored finding (only paths known from scans can be opened).
fn finding_location(state: &AppState, id: &str) -> CmdResult<Location> {
    let snap = state.store()?.snapshot().map_err(err)?;
    let f = snap
        .findings
        .into_iter()
        .find(|f| f.id == id)
        .ok_or("finding not found")?;
    if !Path::new(&f.location.path).is_file() {
        return Err("the file no longer exists".into());
    }
    Ok(f.location)
}

fn vscode_exe() -> Option<PathBuf> {
    let mut c = Vec::new();
    if let Some(l) = std::env::var_os("LOCALAPPDATA") {
        c.push(
            PathBuf::from(l)
                .join("Programs")
                .join("Microsoft VS Code")
                .join("Code.exe"),
        );
    }
    if let Some(p) = std::env::var_os("ProgramFiles") {
        c.push(PathBuf::from(p).join("Microsoft VS Code").join("Code.exe"));
    }
    c.push(PathBuf::from("/usr/bin/code"));
    c.push(PathBuf::from("/usr/share/code/bin/code"));
    c.push(PathBuf::from("/snap/bin/code"));
    c.push(PathBuf::from(
        "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
    ));
    c.into_iter().find(|p| p.is_file())
}

/// Open the exact line/column in VS Code (no shell involved; arguments are passed directly).
#[tauri::command]
async fn open_in_editor(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    let loc = finding_location(&state, &id)?;
    if loc.compressed || loc.line == 0 {
        return Err("this file is compressed or binary; use Reveal instead".into());
    }
    let exe = vscode_exe().ok_or("Visual Studio Code was not found")?;
    std::process::Command::new(exe)
        .arg("--goto")
        .arg(format!("{}:{}:{}", loc.path, loc.line, loc.column))
        .spawn()
        .map_err(err)?;
    Ok(())
}

/// Show the file in the system file manager.
#[tauri::command]
async fn reveal_in_folder(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    let loc = finding_location(&state, &id)?;
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(format!("/select,{}", loc.path))
            .spawn()
            .map_err(err)?;
    }
    #[cfg(not(windows))]
    {
        let dir = Path::new(&loc.path)
            .parent()
            .ok_or("no folder")?
            .to_path_buf();
        let opener = if cfg!(target_os = "macos") {
            "open"
        } else {
            "xdg-open"
        };
        std::process::Command::new(opener)
            .arg(dir)
            .spawn()
            .map_err(err)?;
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Diagnostics {
    data_dir: String,
    database_bytes: u64,
    key_present: bool,
    rules: usize,
    rule_error: Option<String>,
    runs: Vec<RunInfo>,
    issues: Vec<ScanIssue>,
    threads: usize,
    os: &'static str,
    arch: &'static str,
    monitor_running: bool,
}

#[tauri::command]
async fn diagnostics(state: State<'_, AppState>) -> CmdResult<Diagnostics> {
    let store = state.store()?;
    let db = state.data_dir().join("spd.db");
    let r = rules();
    Ok(Diagnostics {
        data_dir: state.data_dir().display().to_string(),
        database_bytes: std::fs::metadata(&db).map(|m| m.len()).unwrap_or(0),
        key_present: paths::fingerprint_key().is_file(),
        rules: r.as_ref().map(|r| r.len()).unwrap_or(0),
        rule_error: r.err(),
        runs: store.runs(100).map_err(err)?,
        issues: store.snapshot().map_err(err)?.issues,
        threads: std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1),
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        monitor_running: state.monitor.lock().map(|m| m.is_some()).unwrap_or(false),
    })
}

#[tauri::command]
async fn purge_data(state: State<'_, AppState>) -> CmdResult<()> {
    state.store()?.purge().map_err(err)
}

#[tauri::command]
async fn get_setting(state: State<'_, AppState>, key: String) -> CmdResult<Option<String>> {
    if key.len() > 64 {
        return Err("invalid key".into());
    }
    state.store()?.setting(&key).map_err(err)
}

#[tauri::command]
async fn set_setting(state: State<'_, AppState>, key: String, value: String) -> CmdResult<()> {
    if key.len() > 64 || value.len() > 16 * 1024 {
        return Err("invalid setting".into());
    }
    if key == "closeToTray" {
        state
            .close_to_tray
            .store(value == "true", Ordering::Relaxed);
    }
    state.store()?.set_setting(&key, &value).map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MonitorStatus {
    running: bool,
    watched: Vec<String>,
    events: u64,
    scans: u64,
    last_scan: Option<String>,
    last_error: Option<String>,
}

#[tauri::command]
async fn monitor_start(
    app: AppHandle,
    state: State<'_, AppState>,
    debounce_ms: Option<u64>,
) -> CmdResult<MonitorStatus> {
    let mut guard = state.monitor.lock().map_err(err)?;
    if guard.is_none() {
        let dirs: Vec<PathBuf> = state
            .roots()
            .into_iter()
            .map(|r| r.path)
            .filter(|p| p.is_dir())
            .collect();
        if dirs.is_empty() {
            return Err("no AI agent data directories found to watch".into());
        }
        *guard = Some(
            monitor::Monitor::start(
                app.clone(),
                dirs,
                debounce_ms.unwrap_or(3000).clamp(500, 60_000),
            )
            .map_err(err)?,
        );
    }
    Ok(status_of(guard.as_ref()))
}

#[tauri::command]
async fn monitor_stop(state: State<'_, AppState>) -> CmdResult<MonitorStatus> {
    if let Some(m) = state.monitor.lock().map_err(err)?.take() {
        m.stop();
    }
    Ok(status_of(None))
}

#[tauri::command]
async fn monitor_status(state: State<'_, AppState>) -> CmdResult<MonitorStatus> {
    let guard = state.monitor.lock().map_err(err)?;
    Ok(status_of(guard.as_ref()))
}

fn status_of(m: Option<&monitor::Monitor>) -> MonitorStatus {
    match m {
        Some(m) => {
            let s = m.stats();
            MonitorStatus {
                running: true,
                watched: m
                    .watched()
                    .iter()
                    .map(|p| p.display().to_string())
                    .collect(),
                events: s.events,
                scans: s.scans,
                last_scan: s.last_scan,
                last_error: s.last_error,
            }
        }
        None => MonitorStatus {
            running: false,
            watched: vec![],
            events: 0,
            scans: 0,
            last_scan: None,
            last_error: None,
        },
    }
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::TrayIconBuilder;
    let show = MenuItem::with_id(app, "show", "Open SecurityPassDetector", true, None::<&str>)?;
    let quick = MenuItem::with_id(app, "quick", "Quick Scan", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quick, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("SecurityPassDetector")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "quick" => {
                let a = app.clone();
                std::thread::spawn(move || {
                    let opts = ScanOptions {
                        mode: "quick".into(),
                        agents: vec![],
                        areas: vec![],
                        include_optional: false,
                        project: None,
                        categories: vec![],
                        custom_paths: vec![],
                        threads: 0,
                    };
                    let _ = run_scan_blocking(&a, &opts, true);
                });
            }
            "quit" => app.exit(0),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let close_to_tray = Store::open(&paths::database())
        .ok()
        .and_then(|s| s.setting("closeToTray").ok().flatten())
        .is_some_and(|v| v == "true");
    let state = AppState {
        demo: AtomicBool::new(false),
        scanning: Arc::new(AtomicBool::new(false)),
        cancel: Arc::new(AtomicBool::new(false)),
        monitor: Mutex::new(None),
        close_to_tray: AtomicBool::new(close_to_tray),
    };
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(state)
        .setup(|app| {
            setup_tray(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                if state.close_to_tray.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            set_demo,
            discover,
            start_scan,
            cancel_scan,
            scan_running,
            snapshot,
            finding_detail,
            set_status,
            exceptions,
            add_exception,
            remove_exception,
            list_rules,
            validate_custom_rules,
            save_custom_rules,
            export_report,
            redact_copy,
            open_in_editor,
            reveal_in_folder,
            diagnostics,
            purge_data,
            get_setting,
            set_setting,
            monitor_start,
            monitor_stop,
            monitor_status,
        ])
        .run(tauri::generate_context!());
    if let Err(e) = result {
        eprintln!("SecurityPassDetector failed to start: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn custom_rule_validation() {
        let ok = "[[rule]]\nid='acme-codename'\nname='Codename'\ncategory='confidential'\nseverity='medium'\nregex='(?i)project-phoenix'\n";
        assert!(validate_text(ok).valid);
        let dup =
            "[[rule]]\nid='github-token'\nname='x'\ncategory='x'\nseverity='low'\nregex='a'\n";
        assert!(
            !validate_text(dup).valid,
            "duplicate of built-in id must be rejected"
        );
        assert!(!validate_text("[[rule]]\nid='x'").valid);
    }

    #[test]
    fn fingerprint_validation() {
        assert!(valid_fp("0123456789abcdef"));
        assert!(!valid_fp("0123456789abcdeg"));
        assert!(!valid_fp("short"));
    }
}
