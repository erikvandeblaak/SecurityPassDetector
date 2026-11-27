//! Application data locations. `SPD_HOME` overrides everything (tests, portable use).

use std::path::PathBuf;

/// `%LOCALAPPDATA%\SecurityPassDetector` (Windows), `~/.local/share/securitypassdetector` (Linux),
/// `~/Library/Application Support/SecurityPassDetector` (macOS).
pub fn data_dir() -> PathBuf {
    if let Some(h) = std::env::var_os("SPD_HOME").filter(|v| !v.is_empty()) {
        return PathBuf::from(h);
    }
    let base = dirs::data_local_dir().unwrap_or_else(std::env::temp_dir);
    if cfg!(target_os = "linux") {
        base.join("securitypassdetector")
    } else {
        base.join("SecurityPassDetector")
    }
}

pub fn database() -> PathBuf {
    data_dir().join("spd.db")
}

pub fn fingerprint_key() -> PathBuf {
    data_dir().join("fingerprint.spd-key")
}

pub fn user_rules_dir() -> PathBuf {
    data_dir().join("rules")
}

/// User rule files (`<data dir>/rules/*.toml`), sorted.
pub fn user_rule_files() -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(user_rules_dir())
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("toml"))
        })
        .collect();
    v.sort();
    v
}
