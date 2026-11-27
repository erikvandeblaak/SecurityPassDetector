//! Local metadata store (SQLite). Holds only masked findings, fingerprints and file metadata —
//! never raw secrets or conversation text. `secure_delete` is on so deleted rows are overwritten in
//! the database file (this does not cover SSD wear levelling, backups or OS caches).

use crate::model::*;
use crate::scan::{ScanReport, Summary, finalize, summarize};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("database: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("data: {0}")]
    Json(#[from] serde_json::Error),
    #[error("database schema version {0} is newer than this build supports")]
    TooNew(i64),
}

const SCHEMA_VERSION: i64 = 1;

const MIGRATION_1: &str = "
CREATE TABLE scan_runs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL, finished_at TEXT NOT NULL, mode TEXT NOT NULL,
  files_scanned INTEGER NOT NULL, files_unchanged INTEGER NOT NULL, bytes INTEGER NOT NULL,
  findings INTEGER NOT NULL, duration_ms INTEGER NOT NULL, cancelled INTEGER NOT NULL,
  rules_version TEXT NOT NULL, summary TEXT NOT NULL, issues TEXT NOT NULL,
  roots TEXT NOT NULL DEFAULT '[]', areas TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE files(
  path TEXT PRIMARY KEY, agent TEXT NOT NULL, area TEXT NOT NULL,
  size INTEGER NOT NULL, mtime INTEGER NOT NULL, scan_id INTEGER NOT NULL
);
CREATE TABLE findings(
  id TEXT PRIMARY KEY, path TEXT NOT NULL, fingerprint TEXT NOT NULL, rule_id TEXT NOT NULL,
  severity TEXT NOT NULL, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, data TEXT NOT NULL
);
CREATE INDEX findings_path ON findings(path);
CREATE INDEX findings_fp ON findings(fingerprint);
CREATE TABLE statuses(
  fingerprint TEXT PRIMARY KEY, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
);
CREATE TABLE exceptions(
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, value TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '', expires_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
";

/// A user-defined exception (allowlist entry). Stores a fingerprint, rule id or path — never a secret.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Exception {
    pub id: i64,
    /// `fingerprint`, `rule` or `path`.
    pub kind: String,
    pub value: String,
    pub reason: String,
    pub expires_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StatusEntry {
    pub fingerprint: String,
    pub status: RemediationStatus,
    pub note: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunInfo {
    pub id: i64,
    pub started_at: String,
    pub finished_at: String,
    pub mode: String,
    pub files_scanned: u64,
    pub files_unchanged: u64,
    pub bytes: u64,
    pub findings: u64,
    pub duration_ms: u64,
    pub cancelled: bool,
    pub rules_version: String,
    pub summary: Summary,
}

/// Findings currently known, with exceptions applied.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Snapshot {
    pub findings: Vec<Finding>,
    pub suppressed: usize,
    pub summary: Summary,
    pub last_run: Option<RunInfo>,
    pub issues: Vec<ScanIssue>,
}

pub struct Store {
    conn: Connection,
}

impl Store {
    pub fn open(path: &Path) -> Result<Self, StoreError> {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let conn = Connection::open(path)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
        }
        Self::init(conn)
    }

    pub fn open_in_memory() -> Result<Self, StoreError> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> Result<Self, StoreError> {
        conn.execute_batch(
            "PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;",
        )?;
        let v: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if v > SCHEMA_VERSION {
            return Err(StoreError::TooNew(v));
        }
        if v < 1 {
            conn.execute_batch(&format!(
                "BEGIN; {MIGRATION_1} PRAGMA user_version=1; COMMIT;"
            ))?;
        }
        Ok(Store { conn })
    }

    /// Known file states for Quick Scan.
    pub fn file_states(&self) -> Result<HashMap<String, (u64, i64)>, StoreError> {
        let mut st = self.conn.prepare("SELECT path, size, mtime FROM files")?;
        let rows = st.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                (r.get::<_, i64>(1)? as u64, r.get::<_, i64>(2)?),
            ))
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Persist a scan. Full / Deep / Privacy scans replace findings of the scanned files;
    /// files that no longer exist are dropped.
    pub fn save(&mut self, report: &ScanReport) -> Result<i64, StoreError> {
        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT INTO scan_runs(started_at, finished_at, mode, files_scanned, files_unchanged, bytes, findings, duration_ms, cancelled, rules_version, summary, issues, roots, areas)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
            params![
                report.started_at,
                report.finished_at,
                report.mode.as_str(),
                report.files_scanned as i64,
                report.files_unchanged as i64,
                report.bytes_scanned as i64,
                report.findings.len() as i64,
                report.duration_ms as i64,
                report.cancelled,
                report.rules_version,
                serde_json::to_string(&report.summary)?,
                serde_json::to_string(&report.issues.iter().take(1000).collect::<Vec<_>>())?,
                serde_json::to_string(&report.roots)?,
                serde_json::to_string(&report.areas)?,
            ],
        )?;
        let scan_id = tx.last_insert_rowid();
        // Previous first_seen per occurrence id.
        let mut first_seen: HashMap<String, String> = HashMap::new();
        {
            let mut st = tx.prepare("SELECT id, first_seen FROM findings")?;
            let rows =
                st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
            for row in rows {
                let (id, fs) = row?;
                first_seen.insert(id, fs);
            }
        }
        if !report.cancelled {
            for f in &report.scanned_files {
                tx.execute("DELETE FROM findings WHERE path = ?1", params![f.path])?;
                tx.execute(
                    "INSERT INTO files(path, agent, area, size, mtime, scan_id) VALUES (?1,?2,?3,?4,?5,?6)
                     ON CONFLICT(path) DO UPDATE SET agent=excluded.agent, area=excluded.area, size=excluded.size, mtime=excluded.mtime, scan_id=excluded.scan_id",
                    params![f.path, f.agent.as_str(), f.area, f.size as i64, f.mtime, scan_id],
                )?;
            }
            {
                let mut ins = tx.prepare(
                    "INSERT OR REPLACE INTO findings(id, path, fingerprint, rule_id, severity, first_seen, last_seen, data) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
                )?;
                for f in &report.findings {
                    let fs = first_seen
                        .get(&f.id)
                        .cloned()
                        .unwrap_or_else(|| report.finished_at.clone());
                    ins.execute(params![
                        f.id,
                        f.location.path,
                        f.fingerprint,
                        f.rule_id,
                        f.severity.as_str(),
                        fs,
                        report.finished_at,
                        serde_json::to_string(f)?,
                    ])?;
                }
            }
            // Drop files (and their findings) that disappeared from disk.
            let paths: Vec<String> = {
                let mut st = tx.prepare("SELECT path FROM files")?;
                let r = st.query_map([], |r| r.get::<_, String>(0))?;
                r.collect::<Result<_, _>>()?
            };
            for p in paths {
                if !Path::new(&p).exists() {
                    tx.execute("DELETE FROM files WHERE path = ?1", params![p])?;
                    tx.execute("DELETE FROM findings WHERE path = ?1", params![p])?;
                }
            }
        }
        tx.commit()?;
        Ok(scan_id)
    }

    pub fn statuses(&self) -> Result<HashMap<String, RemediationStatus>, StoreError> {
        Ok(self
            .status_entries()?
            .into_iter()
            .map(|e| (e.fingerprint, e.status))
            .collect())
    }

    pub fn status_entries(&self) -> Result<Vec<StatusEntry>, StoreError> {
        let mut st = self
            .conn
            .prepare("SELECT fingerprint, status, note, updated_at FROM statuses")?;
        let rows = st.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (fingerprint, s, note, updated_at) = row?;
            if let Some(status) = RemediationStatus::parse(&s) {
                out.push(StatusEntry {
                    fingerprint,
                    status,
                    note,
                    updated_at,
                });
            }
        }
        Ok(out)
    }

    /// Set the remediation status of a secret (by fingerprint). Applies to all its occurrences.
    pub fn set_status(
        &self,
        fingerprint: &str,
        status: RemediationStatus,
        note: &str,
    ) -> Result<(), StoreError> {
        let note: String = note.chars().take(2000).collect();
        self.conn.execute(
            "INSERT INTO statuses(fingerprint, status, note, updated_at) VALUES (?1,?2,?3,?4)
             ON CONFLICT(fingerprint) DO UPDATE SET status=excluded.status, note=excluded.note, updated_at=excluded.updated_at",
            params![fingerprint, status.as_str(), note, crate::time::now_iso()],
        )?;
        Ok(())
    }

    pub fn add_exception(
        &self,
        kind: &str,
        value: &str,
        reason: &str,
        expires_at: Option<&str>,
    ) -> Result<i64, StoreError> {
        self.conn.execute(
            "INSERT INTO exceptions(kind, value, reason, expires_at, created_at) VALUES (?1,?2,?3,?4,?5)",
            params![kind, value, reason.chars().take(500).collect::<String>(), expires_at, crate::time::now_iso()],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn remove_exception(&self, id: i64) -> Result<bool, StoreError> {
        Ok(self
            .conn
            .execute("DELETE FROM exceptions WHERE id = ?1", params![id])?
            > 0)
    }

    pub fn exceptions(&self) -> Result<Vec<Exception>, StoreError> {
        let mut st = self.conn.prepare(
            "SELECT id, kind, value, reason, expires_at, created_at FROM exceptions ORDER BY id",
        )?;
        let rows = st.query_map([], |r| {
            Ok(Exception {
                id: r.get(0)?,
                kind: r.get(1)?,
                value: r.get(2)?,
                reason: r.get(3)?,
                expires_at: r.get(4)?,
                created_at: r.get(5)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    fn is_excepted(f: &Finding, ex: &[Exception], now: &str) -> bool {
        ex.iter().any(|e| {
            if e.expires_at.as_deref().is_some_and(|x| x < now) {
                return false;
            }
            match e.kind.as_str() {
                "fingerprint" => e.value == f.fingerprint,
                "rule" => e.value == f.rule_id,
                "path" => f
                    .location
                    .path
                    .to_lowercase()
                    .contains(&e.value.to_lowercase()),
                _ => false,
            }
        })
    }

    pub fn last_run(&self) -> Result<Option<RunInfo>, StoreError> {
        Ok(self.runs(1)?.into_iter().next())
    }

    pub fn runs(&self, limit: usize) -> Result<Vec<RunInfo>, StoreError> {
        let mut st = self.conn.prepare(
            "SELECT id, started_at, finished_at, mode, files_scanned, files_unchanged, bytes, findings, duration_ms, cancelled, rules_version, summary
             FROM scan_runs ORDER BY id DESC LIMIT ?1",
        )?;
        let rows = st.query_map(params![limit as i64], |r| {
            Ok((
                RunInfo {
                    id: r.get(0)?,
                    started_at: r.get(1)?,
                    finished_at: r.get(2)?,
                    mode: r.get(3)?,
                    files_scanned: r.get::<_, i64>(4)? as u64,
                    files_unchanged: r.get::<_, i64>(5)? as u64,
                    bytes: r.get::<_, i64>(6)? as u64,
                    findings: r.get::<_, i64>(7)? as u64,
                    duration_ms: r.get::<_, i64>(8)? as u64,
                    cancelled: r.get(9)?,
                    rules_version: r.get(10)?,
                    summary: Summary::default(),
                },
                r.get::<_, String>(11)?,
            ))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (mut info, summary) = row?;
            info.summary = serde_json::from_str(&summary).unwrap_or_default();
            out.push(info);
        }
        Ok(out)
    }

    fn last_issues(&self) -> Result<Vec<ScanIssue>, StoreError> {
        let s: Option<String> = self
            .conn
            .query_row(
                "SELECT issues FROM scan_runs ORDER BY id DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .optional()?;
        Ok(s.and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default())
    }

    /// All current findings, with exceptions applied and risk recomputed from current statuses.
    pub fn snapshot(&self) -> Result<Snapshot, StoreError> {
        let mut st = self
            .conn
            .prepare("SELECT data, first_seen, last_seen FROM findings")?;
        let rows = st.query_map([], |r| r.get::<_, String>(0))?;
        let mut findings = Vec::new();
        for row in rows {
            if let Ok(f) = serde_json::from_str::<Finding>(&row?) {
                findings.push(f);
            }
        }
        let ex = self.exceptions()?;
        let now = crate::time::now_iso();
        let before = findings.len();
        findings.retain(|f| !Self::is_excepted(f, &ex, &now));
        let suppressed = before - findings.len();
        let statuses = self.statuses()?;
        finalize(&mut findings, &statuses);
        let summary = summarize(&findings, &statuses);
        Ok(Snapshot {
            findings,
            suppressed,
            summary,
            last_run: self.last_run()?,
            issues: self.last_issues()?,
        })
    }

    /// First / last seen per fingerprint (exposure timeline).
    pub fn seen_by_fingerprint(&self) -> Result<HashMap<String, (String, String)>, StoreError> {
        let mut st = self.conn.prepare("SELECT fingerprint, MIN(first_seen), MAX(last_seen) FROM findings GROUP BY fingerprint")?;
        let rows = st.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                (r.get::<_, String>(1)?, r.get::<_, String>(2)?),
            ))
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn setting(&self, key: &str) -> Result<Option<String>, StoreError> {
        Ok(self
            .conn
            .query_row(
                "SELECT value FROM settings WHERE key = ?1",
                params![key],
                |r| r.get(0),
            )
            .optional()?)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<(), StoreError> {
        self.conn.execute(
            "INSERT INTO settings(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    /// Delete all application metadata (findings, runs, statuses, exceptions).
    pub fn purge(&self) -> Result<(), StoreError> {
        self.conn.execute_batch(
            "BEGIN; DELETE FROM findings; DELETE FROM files; DELETE FROM scan_runs; DELETE FROM statuses; DELETE FROM exceptions; COMMIT; VACUUM;",
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fingerprint::FingerprintKey;
    use crate::rules::RuleSet;
    use crate::scan::{ScanRequest, run};
    use crate::sources::AgentRoot;
    use std::sync::Arc;
    use std::sync::atomic::AtomicBool;

    fn scan(dir: &Path, store: &Store, mode: crate::scan::ScanMode) -> ScanReport {
        run(
            &ScanRequest {
                mode,
                roots: Some(vec![AgentRoot {
                    agent: Agent::ClaudeCode,
                    path: dir.to_path_buf(),
                    origin: "test".into(),
                }]),
                known_files: Some(store.file_states().unwrap()),
                ..Default::default()
            },
            Arc::new(RuleSet::builtin().unwrap()),
            &FingerprintKey::from_bytes([5; 32]),
            &store.statuses().unwrap(),
            &|_| {},
            &AtomicBool::new(false),
        )
    }

    #[test]
    fn save_snapshot_status_exceptions() {
        let dir = tempfile::tempdir().unwrap();
        crate::testdata::write_claude_home(dir.path()).unwrap();
        let mut store = Store::open(&dir.path().join("spd.db")).unwrap();
        let r = scan(dir.path(), &store, crate::scan::ScanMode::Full);
        store.save(&r).unwrap();
        let snap = store.snapshot().unwrap();
        assert_eq!(snap.findings.len(), r.findings.len());
        // Quick scan: nothing changed, findings are kept.
        let q = scan(dir.path(), &store, crate::scan::ScanMode::Quick);
        assert_eq!(q.files_scanned, 0);
        store.save(&q).unwrap();
        assert_eq!(store.snapshot().unwrap().findings.len(), r.findings.len());
        // Status lowers risk for all occurrences of that secret.
        let f = &snap
            .findings
            .iter()
            .max_by_key(|f| f.risk.score)
            .unwrap()
            .clone();
        store
            .set_status(
                &f.fingerprint,
                RemediationStatus::Rotated,
                "rotated in vault",
            )
            .unwrap();
        let after = store.snapshot().unwrap();
        let g = after.findings.iter().find(|x| x.id == f.id).unwrap();
        assert!(g.risk.score < f.risk.score);
        // Exceptions suppress.
        store
            .add_exception("rule", "laravel-db-password", "fixture", None)
            .unwrap();
        store
            .add_exception(
                "rule",
                "github-token",
                "expired",
                Some("2000-01-01T00:00:00Z"),
            )
            .unwrap();
        let s = store.snapshot().unwrap();
        assert!(s.suppressed >= 1);
        assert!(
            !s.findings
                .iter()
                .any(|f| f.rule_id == "laravel-db-password")
        );
        assert!(
            s.findings.iter().any(|f| f.rule_id == "github-token"),
            "expired exception ignored"
        );
        // No secret material in the database file.
        drop(s);
        store.purge().unwrap();
        assert!(store.snapshot().unwrap().findings.is_empty());
    }

    #[test]
    fn database_contains_no_canaries() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("h");
        crate::testdata::write_claude_home(&home).unwrap();
        let db = dir.path().join("spd.db");
        {
            let mut store = Store::open(&db).unwrap();
            let r = scan(&home, &store, crate::scan::ScanMode::Full);
            assert!(!r.findings.is_empty());
            store.save(&r).unwrap();
        }
        let bytes = std::fs::read(&db).unwrap();
        let text = String::from_utf8_lossy(&bytes);
        for n in crate::testdata::canary::leak_needles() {
            assert!(!text.contains(&n), "canary {n} found in database");
        }
    }
}
