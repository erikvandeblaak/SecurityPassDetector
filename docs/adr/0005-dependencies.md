# ADR 0005 — Few, audited dependencies

**Status:** accepted · 2026-11-27

**Decision.** Core runtime dependencies are limited to well-maintained crates: serde/serde_json, toml,
regex + aho-corasick, rayon, walkdir, rusqlite (bundled SQLite), ruzstd (pure-Rust zstd decoder),
hmac/sha2/hex, base64, getrandom, zeroize, dirs, thiserror. No date-time crate (a 30-line civil-date
function suffices), no async runtime in the core, no HTTP client anywhere. `cargo deny` (advisories,
licenses, sources, bans) runs in CI.

**Consequences.** `cargo deny` caught a decompression-bomb advisory in ruzstd 0.8 during development
(RUSTSEC, fixed in 0.9.1); the dependency was upgraded and an independent output bound was added.
The desktop app adds Tauri 2, tauri-plugin-dialog, tauri-plugin-notification and notify.
