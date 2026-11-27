//! Source discovery: where AI agents keep session history, and safe enumeration of files.
//!
//! Discovery only reads directory metadata (names, sizes, modification times), never file contents.
//! Enumeration never follows symlinks, Windows junctions or other reparse points, stays below the
//! source root, and never touches the agents' own credential stores.

use crate::model::{Agent, FileKind, IssueKind, ScanIssue};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// Files that are never scanned: they hold the agent's own login, not history.
pub const NEVER_SCAN: &[&str] = &[".credentials.json", "auth.json"];

/// Extensions treated as binary media and skipped.
const MEDIA_EXT: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svg", "pdf", "mp3", "mp4", "wav", "mov",
    "zip", "gz", "7z", "exe", "dll", "so", "dylib", "woff", "woff2", "ttf", "otf",
];

const MAX_DEPTH: usize = 16;

/// A named part of an agent's data directory.
#[derive(Debug, Clone, Serialize)]
pub struct Area {
    /// Stable id, e.g. `claude.projects`.
    pub id: &'static str,
    pub agent: Agent,
    pub label: &'static str,
    /// Path relative to the agent root (a directory or a single file).
    pub rel: &'static str,
    /// Scanned by default (opt-in areas hold configuration rather than conversation history).
    pub default_enabled: bool,
    /// Only meaningful in Deep Scan.
    pub deep_only: bool,
    pub description: &'static str,
}

pub const AREAS: &[Area] = &[
    Area {
        id: "claude.projects",
        agent: Agent::ClaudeCode,
        label: "Session transcripts",
        rel: "projects",
        default_enabled: true,
        deep_only: false,
        description: "Conversation transcripts (JSONL) incl. subagents, spilled tool results and auto memory.",
    },
    Area {
        id: "claude.history",
        agent: Agent::ClaudeCode,
        label: "Prompt history",
        rel: "history.jsonl",
        default_enabled: true,
        deep_only: false,
        description: "Every prompt you typed, including pasted content. Not removed by cleanupPeriodDays.",
    },
    Area {
        id: "claude.paste-cache",
        agent: Agent::ClaudeCode,
        label: "Paste cache",
        rel: "paste-cache",
        default_enabled: true,
        deep_only: false,
        description: "Contents of large pastes.",
    },
    Area {
        id: "claude.file-history",
        agent: Agent::ClaudeCode,
        label: "File history",
        rel: "file-history",
        default_enabled: true,
        deep_only: false,
        description: "Snapshots of files before Claude edited them (may include .env copies).",
    },
    Area {
        id: "claude.shell",
        agent: Agent::ClaudeCode,
        label: "Shell snapshots",
        rel: "shell-snapshots",
        default_enabled: true,
        deep_only: false,
        description: "Captured shell functions, aliases and exports.",
    },
    Area {
        id: "claude.session-env",
        agent: Agent::ClaudeCode,
        label: "Session environment",
        rel: "session-env",
        default_enabled: true,
        deep_only: false,
        description: "Per-session environment metadata.",
    },
    Area {
        id: "claude.plans",
        agent: Agent::ClaudeCode,
        label: "Plans",
        rel: "plans",
        default_enabled: true,
        deep_only: false,
        description: "Plan-mode documents.",
    },
    Area {
        id: "claude.tasks",
        agent: Agent::ClaudeCode,
        label: "Tasks & todos",
        rel: "tasks",
        default_enabled: true,
        deep_only: false,
        description: "Task lists.",
    },
    Area {
        id: "claude.todos",
        agent: Agent::ClaudeCode,
        label: "Todos (legacy)",
        rel: "todos",
        default_enabled: true,
        deep_only: false,
        description: "Legacy todo lists.",
    },
    Area {
        id: "claude.debug",
        agent: Agent::ClaudeCode,
        label: "Debug logs",
        rel: "debug",
        default_enabled: true,
        deep_only: false,
        description: "Debug logs, which can contain request and tool data.",
    },
    Area {
        id: "claude.backups",
        agent: Agent::ClaudeCode,
        label: "Config backups",
        rel: "backups",
        default_enabled: false,
        deep_only: false,
        description: "Old copies of .claude.json (account info, MCP server config incl. env values). Opt-in.",
    },
    Area {
        id: "claude.settings",
        agent: Agent::ClaudeCode,
        label: "Settings",
        rel: "settings.json",
        default_enabled: false,
        deep_only: false,
        description: "User settings; may contain tokens in env entries. Opt-in.",
    },
    Area {
        id: "codex.sessions",
        agent: Agent::Codex,
        label: "Session rollouts",
        rel: "sessions",
        default_enabled: true,
        deep_only: false,
        description: "Rollout files (JSONL, older ones zstd-compressed).",
    },
    Area {
        id: "codex.archived",
        agent: Agent::Codex,
        label: "Archived sessions",
        rel: "archived_sessions",
        default_enabled: true,
        deep_only: false,
        description: "Archived rollouts.",
    },
    Area {
        id: "codex.history",
        agent: Agent::Codex,
        label: "Prompt history",
        rel: "history.jsonl",
        default_enabled: true,
        deep_only: false,
        description: "Every prompt you typed.",
    },
    Area {
        id: "codex.logs",
        agent: Agent::Codex,
        label: "Logs",
        rel: "log",
        default_enabled: true,
        deep_only: false,
        description: "TUI / CLI logs.",
    },
    Area {
        id: "codex.config",
        agent: Agent::Codex,
        label: "Configuration",
        rel: "config.toml",
        default_enabled: false,
        deep_only: false,
        description: "config.toml; MCP server env values can hold tokens. Opt-in.",
    },
    Area {
        id: "codex.sqlite",
        agent: Agent::Codex,
        label: "State databases",
        rel: ".",
        default_enabled: false,
        deep_only: true,
        description: "SQLite state/log databases, scanned as extracted text in Deep Scan. Opt-in.",
    },
];

pub fn area(id: &str) -> Option<&'static Area> {
    AREAS.iter().find(|a| a.id == id)
}

/// Where an agent root came from.
#[derive(Debug, Clone, Serialize)]
pub struct AgentRoot {
    pub agent: Agent,
    pub path: PathBuf,
    /// `CLAUDE_CONFIG_DIR` / `CODEX_HOME` or `default`.
    pub origin: String,
}

/// Normalize a path for display and editor links: native separators, and on Windows without the
/// verbatim prefix (`\\?\`) that `canonicalize` adds.
pub fn native_path(p: &Path) -> PathBuf {
    let s = p.to_string_lossy();
    let stripped = s
        .strip_prefix(r"\\?\")
        .filter(|r| r.len() >= 2 && r.as_bytes()[1] == b':');
    let base = match stripped {
        Some(r) => PathBuf::from(r),
        None => p.to_path_buf(),
    };
    base.components().collect()
}

/// Resolve agent roots from the environment (CLAUDE_CONFIG_DIR, CODEX_HOME) or the defaults.
pub fn agent_roots() -> Vec<AgentRoot> {
    let home = dirs::home_dir();
    let mut out = Vec::new();
    match std::env::var_os("CLAUDE_CONFIG_DIR").filter(|v| !v.is_empty()) {
        Some(v) => out.push(AgentRoot {
            agent: Agent::ClaudeCode,
            path: native_path(Path::new(&v)),
            origin: "CLAUDE_CONFIG_DIR".into(),
        }),
        None => {
            if let Some(h) = &home {
                out.push(AgentRoot {
                    agent: Agent::ClaudeCode,
                    path: h.join(".claude"),
                    origin: "default".into(),
                });
            }
        }
    }
    match std::env::var_os("CODEX_HOME").filter(|v| !v.is_empty()) {
        Some(v) => out.push(AgentRoot {
            agent: Agent::Codex,
            path: native_path(Path::new(&v)),
            origin: "CODEX_HOME".into(),
        }),
        None => {
            if let Some(h) = &home {
                out.push(AgentRoot {
                    agent: Agent::Codex,
                    path: h.join(".codex"),
                    origin: "default".into(),
                });
            }
        }
    }
    out
}

/// Summary of one area, from metadata only.
#[derive(Debug, Clone, Serialize)]
pub struct AreaSummary {
    pub id: String,
    pub agent: Agent,
    pub label: String,
    pub path: String,
    pub exists: bool,
    pub readable: bool,
    pub files: u64,
    pub bytes: u64,
    /// JSONL session files (transcripts / rollouts).
    pub sessions: u64,
    pub compressed_files: u64,
    pub last_modified: Option<String>,
    pub default_enabled: bool,
    pub deep_only: bool,
    pub description: String,
    pub skipped_links: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct SourceSummary {
    pub agent: Agent,
    pub root: String,
    pub root_origin: String,
    pub exists: bool,
    /// `supported`, `not_found` or `unreadable`.
    pub status: String,
    pub areas: Vec<AreaSummary>,
    pub files: u64,
    pub bytes: u64,
    pub sessions: u64,
    pub last_modified: Option<String>,
    /// Format observed from file names (e.g. `jsonl`, `jsonl+zstd`). Content is not read.
    pub format_hint: String,
}

/// One file to scan.
#[derive(Debug, Clone, Serialize)]
pub struct FileJob {
    pub path: PathBuf,
    pub agent: Agent,
    pub area: String,
    pub kind: FileKind,
    pub size: u64,
    pub modified: Option<SystemTime>,
}

/// True when `meta` (from `symlink_metadata`) is a symlink, junction or other reparse point.
pub fn is_link_like(meta: &std::fs::Metadata) -> bool {
    meta.file_type().is_symlink() || is_reparse_point(meta)
}

#[cfg(windows)]
fn is_reparse_point(meta: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

#[cfg(not(windows))]
fn is_reparse_point(_meta: &std::fs::Metadata) -> bool {
    false
}

fn ext_lower(p: &Path) -> String {
    p.extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

fn file_name(p: &Path) -> &str {
    p.file_name().and_then(|n| n.to_str()).unwrap_or("")
}

/// Is this a compressed JSONL file (`.jsonl.zst`)?
pub fn is_zst(p: &Path) -> bool {
    file_name(p).to_ascii_lowercase().ends_with(".zst")
}

fn is_jsonl_name(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    n.ends_with(".jsonl")
        || n.ends_with(".jsonl.zst")
        || n.contains(".jsonl.superseded")
        || n.ends_with(".ndjson")
}

/// Decide how to parse a file in an area; `None` = skip.
pub fn classify_file(area_id: &str, path: &Path) -> Option<FileKind> {
    let name = file_name(path);
    if NEVER_SCAN.iter().any(|n| name.eq_ignore_ascii_case(n)) {
        return None;
    }
    let ext = ext_lower(path);
    if MEDIA_EXT.contains(&ext.as_str()) {
        return None;
    }
    let is_sqlite = matches!(ext.as_str(), "sqlite" | "db" | "sqlite3")
        || name.ends_with(".sqlite-wal")
        || name.ends_with(".sqlite-shm");
    match area_id {
        "claude.projects" => Some(if is_jsonl_name(name) {
            FileKind::ClaudeTranscript
        } else if ext == "json" {
            FileKind::Json
        } else {
            FileKind::PlainText
        }),
        "claude.history" => Some(FileKind::ClaudePromptHistory),
        "codex.sessions" | "codex.archived" => Some(if is_jsonl_name(name) {
            FileKind::CodexRollout
        } else if ext == "json" {
            FileKind::Json
        } else {
            FileKind::PlainText
        }),
        "codex.history" => Some(FileKind::CodexPromptHistory),
        "codex.sqlite" => is_sqlite.then_some(FileKind::Binary),
        _ => {
            if is_sqlite {
                None
            } else if is_jsonl_name(name) {
                Some(FileKind::GenericJsonl)
            } else if ext == "json" {
                Some(FileKind::Json)
            } else {
                Some(FileKind::PlainText)
            }
        }
    }
}

/// Collector for a safe directory walk.
pub struct Walk {
    pub jobs: Vec<FileJob>,
    pub issues: Vec<ScanIssue>,
    pub skipped_links: u64,
}

/// Enumerate files of an area below `root`, safely. `path` may be a file or a directory.
pub fn walk_area(agent: Agent, area_id: &str, path: &Path, walk: &mut Walk) {
    let meta = match std::fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(_) => return, // does not exist
    };
    if is_link_like(&meta) {
        walk.skipped_links += 1;
        walk.issues.push(ScanIssue {
            path: path.display().to_string(),
            line: None,
            kind: IssueKind::Skipped,
            message: "symlink / junction not followed".into(),
        });
        return;
    }
    if meta.is_file() {
        if let Some(kind) = classify_file(area_id, path) {
            walk.jobs.push(FileJob {
                path: path.to_path_buf(),
                agent,
                area: area_id.to_string(),
                kind,
                size: meta.len(),
                modified: meta.modified().ok(),
            });
        }
        return;
    }
    let sqlite_only = area_id == "codex.sqlite";
    let mut it = walkdir::WalkDir::new(path)
        .follow_links(false)
        .max_depth(if sqlite_only { 1 } else { MAX_DEPTH })
        .into_iter();
    while let Some(entry) = it.next() {
        let entry = match entry {
            Ok(e) => e,
            Err(e) => {
                walk.issues.push(ScanIssue {
                    path: e
                        .path()
                        .map(|p| p.display().to_string())
                        .unwrap_or_else(|| path.display().to_string()),
                    line: None,
                    kind: IssueKind::Unreadable,
                    message: "cannot read directory entry".into(),
                });
                continue;
            }
        };
        if entry.depth() == 0 {
            continue;
        }
        let Ok(m) = std::fs::symlink_metadata(entry.path()) else {
            continue;
        };
        if is_link_like(&m) {
            walk.skipped_links += 1;
            walk.issues.push(ScanIssue {
                path: entry.path().display().to_string(),
                line: None,
                kind: IssueKind::Skipped,
                message: "symlink / junction not followed".into(),
            });
            if m.is_dir() {
                it.skip_current_dir();
            }
            continue;
        }
        if !m.is_file() {
            continue;
        }
        if let Some(kind) = classify_file(area_id, entry.path()) {
            walk.jobs.push(FileJob {
                path: entry.path().to_path_buf(),
                agent,
                area: area_id.to_string(),
                kind,
                size: m.len(),
                modified: m.modified().ok(),
            });
        }
    }
}

/// Discover what exists, using metadata only.
pub fn discover(roots: &[AgentRoot]) -> Vec<SourceSummary> {
    roots.iter().map(discover_root).collect()
}

fn discover_root(root: &AgentRoot) -> SourceSummary {
    let exists = root.path.is_dir();
    let readable = exists && std::fs::read_dir(&root.path).is_ok();
    let mut areas = Vec::new();
    if readable {
        for a in AREAS.iter().filter(|a| a.agent == root.agent) {
            let p = root.path.join(a.rel);
            let mut w = Walk {
                jobs: Vec::new(),
                issues: Vec::new(),
                skipped_links: 0,
            };
            let area_exists = if a.id == "codex.sqlite" {
                walk_area(root.agent, a.id, &p, &mut w);
                !w.jobs.is_empty()
            } else {
                let e = std::fs::symlink_metadata(&p).is_ok();
                if e {
                    walk_area(root.agent, a.id, &p, &mut w);
                }
                e
            };
            let last = w.jobs.iter().filter_map(|j| j.modified).max();
            areas.push(AreaSummary {
                id: a.id.to_string(),
                agent: a.agent,
                label: a.label.to_string(),
                path: p.display().to_string(),
                exists: area_exists,
                readable: area_exists && !w.issues.iter().any(|i| i.kind == IssueKind::Unreadable),
                files: w.jobs.len() as u64,
                bytes: w.jobs.iter().map(|j| j.size).sum(),
                sessions: w
                    .jobs
                    .iter()
                    .filter(|j| {
                        matches!(j.kind, FileKind::ClaudeTranscript | FileKind::CodexRollout)
                    })
                    .count() as u64,
                compressed_files: w.jobs.iter().filter(|j| is_zst(&j.path)).count() as u64,
                last_modified: last.map(crate::time::iso_from_system),
                default_enabled: a.default_enabled,
                deep_only: a.deep_only,
                description: a.description.to_string(),
                skipped_links: w.skipped_links,
            });
        }
    }
    let files = areas.iter().map(|a| a.files).sum();
    let bytes = areas.iter().map(|a| a.bytes).sum();
    let sessions = areas.iter().map(|a| a.sessions).sum();
    let last_modified = areas.iter().filter_map(|a| a.last_modified.clone()).max();
    let compressed: u64 = areas.iter().map(|a| a.compressed_files).sum();
    SourceSummary {
        agent: root.agent,
        root: root.path.display().to_string(),
        root_origin: root.origin.clone(),
        exists,
        status: if !exists {
            "not_found"
        } else if !readable {
            "unreadable"
        } else {
            "supported"
        }
        .into(),
        areas,
        files,
        bytes,
        sessions,
        last_modified,
        format_hint: if compressed > 0 {
            "jsonl+zstd".into()
        } else if exists {
            "jsonl".into()
        } else {
            String::new()
        },
    }
}

/// Refuse custom scan paths inside another user's profile unless explicitly allowed.
pub fn check_custom_path(path: &Path, allow_other_profiles: bool) -> Result<PathBuf, String> {
    let canon =
        native_path(&std::fs::canonicalize(path).map_err(|e| format!("{}: {e}", path.display()))?);
    if allow_other_profiles {
        return Ok(canon);
    }
    let Some(home) = dirs::home_dir()
        .and_then(|h| std::fs::canonicalize(h).ok())
        .map(|h| native_path(&h))
    else {
        return Ok(canon);
    };
    if touches_other_profiles(&canon, &home) {
        return Err(format!(
            "{} is (or contains) another user's profile; pass --allow-other-profiles if you have permission",
            path.display()
        ));
    }
    Ok(canon)
}

/// True when scanning `canon` would read another user's profile: a path inside a sibling of
/// `home`, the profiles directory itself, or any ancestor of it (e.g. `C:\`).
pub fn touches_other_profiles(canon: &Path, home: &Path) -> bool {
    let Some(profiles) = home.parent() else {
        return false;
    };
    !canon.starts_with(home) && (canon.starts_with(profiles) || profiles.starts_with(canon))
}

/// Build the job list for a custom file or directory (generic parsing, agent auto-detected).
pub fn walk_custom(path: &Path, walk: &mut Walk) {
    walk_area(Agent::Custom, "custom", path, walk);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn other_profiles_are_protected() {
        let home = Path::new("/users/alice");
        assert!(!touches_other_profiles(
            Path::new("/users/alice/work"),
            home
        ));
        assert!(!touches_other_profiles(Path::new("/users/alice"), home));
        assert!(!touches_other_profiles(Path::new("/srv/transcripts"), home));
        assert!(touches_other_profiles(
            Path::new("/users/bob/.claude"),
            home
        ));
        assert!(
            touches_other_profiles(Path::new("/users"), home),
            "profiles root contains bob"
        );
        assert!(
            touches_other_profiles(Path::new("/"), home),
            "an ancestor contains bob"
        );
    }

    #[test]
    fn classification() {
        assert_eq!(
            classify_file("claude.projects", Path::new("a/b.jsonl")),
            Some(FileKind::ClaudeTranscript)
        );
        assert_eq!(
            classify_file("claude.projects", Path::new("a/b.jsonl.superseded-1")),
            Some(FileKind::ClaudeTranscript)
        );
        assert_eq!(
            classify_file("claude.projects", Path::new("a/.credentials.json")),
            None
        );
        assert_eq!(
            classify_file("codex.sessions", Path::new("r.jsonl.zst")),
            Some(FileKind::CodexRollout)
        );
        assert_eq!(
            classify_file("codex.sessions", Path::new("auth.json")),
            None
        );
        assert_eq!(classify_file("custom", Path::new("x.png")), None);
        assert_eq!(
            classify_file("codex.sqlite", Path::new("state_5.sqlite")),
            Some(FileKind::Binary)
        );
        assert_eq!(
            classify_file("codex.sqlite", Path::new("config.toml")),
            None
        );
    }

    #[test]
    fn discovery_reads_metadata() {
        let dir = tempfile::tempdir().unwrap();
        let claude = dir.path().join("claude");
        crate::testdata::write_claude_home(&claude).unwrap();
        let roots = vec![AgentRoot {
            agent: Agent::ClaudeCode,
            path: claude.clone(),
            origin: "test".into(),
        }];
        let s = discover(&roots);
        assert_eq!(s[0].status, "supported");
        let proj = s[0]
            .areas
            .iter()
            .find(|a| a.id == "claude.projects")
            .unwrap();
        assert_eq!(proj.sessions, 3);
        assert!(proj.bytes > 0);
        let missing = discover(&[AgentRoot {
            agent: Agent::Codex,
            path: dir.path().join("nope"),
            origin: "test".into(),
        }]);
        assert_eq!(missing[0].status, "not_found");
    }

    /// Windows junctions (reparse points, creatable without admin rights) must not be followed.
    #[cfg(windows)]
    #[test]
    fn junctions_not_followed() {
        let dir = tempfile::tempdir().unwrap();
        let outside = dir.path().join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("secret.txt"), "TOKEN=x").unwrap();
        let root = dir.path().join("root");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("ok.txt"), "x").unwrap();
        let link = root.join("link");
        let status = std::process::Command::new("cmd")
            .args(["/d", "/c", "mklink", "/J"])
            .arg(&link)
            .arg(&outside)
            .output()
            .unwrap();
        assert!(status.status.success(), "mklink failed: {status:?}");
        let mut w = Walk {
            jobs: vec![],
            issues: vec![],
            skipped_links: 0,
        };
        walk_area(Agent::Custom, "custom", &root, &mut w);
        assert_eq!(w.jobs.len(), 1, "{:?}", w.jobs);
        assert!(w.jobs[0].path.ends_with("ok.txt"));
        assert_eq!(w.skipped_links, 1);
        // A junction given directly as the area path is not entered either.
        let mut w2 = Walk {
            jobs: vec![],
            issues: vec![],
            skipped_links: 0,
        };
        walk_area(Agent::Custom, "custom", &link, &mut w2);
        assert!(w2.jobs.is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_not_followed() {
        let dir = tempfile::tempdir().unwrap();
        let outside = dir.path().join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("secret.txt"), "x").unwrap();
        let root = dir.path().join("root");
        std::fs::create_dir_all(&root).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("link")).unwrap();
        let mut w = Walk {
            jobs: vec![],
            issues: vec![],
            skipped_links: 0,
        };
        walk_area(Agent::Custom, "custom", &root, &mut w);
        assert!(w.jobs.is_empty());
        assert_eq!(w.skipped_links, 1);
    }
}
