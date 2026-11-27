//! Application data locations. `SPD_HOME` overrides everything (tests, portable use).

use std::path::PathBuf;

/// Application identifier; also the Tauri bundle identifier.
pub const APP_ID: &str = "com.vandeblaak.securitypassdetector";

/// `<local data dir>/com.vandeblaak.securitypassdetector`:
/// `%LOCALAPPDATA%\com.vandeblaak.securitypassdetector` (Windows),
/// `~/.local/share/com.vandeblaak.securitypassdetector` (Linux),
/// `~/Library/Application Support/com.vandeblaak.securitypassdetector` (macOS).
///
/// Deliberately separate from the per-user install folder (`%LOCALAPPDATA%\SecurityPassDetector`):
/// uninstalling keeps the data by default, and the uninstaller's "delete application data" option
/// removes exactly this folder.
pub fn data_dir() -> PathBuf {
    if let Some(h) = std::env::var_os("SPD_HOME").filter(|v| !v.is_empty()) {
        return PathBuf::from(h);
    }
    dirs::data_local_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join(APP_ID)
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
