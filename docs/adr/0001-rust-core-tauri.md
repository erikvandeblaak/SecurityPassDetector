# ADR 0001 — Rust core with Tauri 2 desktop and a CLI

**Status:** accepted · 2026-11-27

**Context.** The scanner processes untrusted input (transcripts written by tools and models) that can be
gigabytes large, must run on Windows 11 first and Linux/macOS later, and must never leak what it finds.

**Decision.** One engine crate (`spd-core`) in safe Rust (`unsafe_code = "deny"`), used by a CLI (`spd`)
and a Tauri 2 desktop app. The UI is React/TypeScript in the system WebView with a strict CSP and no
filesystem/shell/network capabilities; all work happens in validated Rust commands.

**Consequences.** Memory safety and linear-time regexes for hostile input; small binaries; the same engine
in CLI, CI and GUI. The prompt's suggested 11-crate split was merged into modules of one crate while the
code base is small (less build overhead, same separation); modules can be split out later without API changes.
