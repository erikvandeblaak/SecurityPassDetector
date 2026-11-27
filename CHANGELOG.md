# Changelog

## Unreleased

- **Desktop**: a checklist tick made right after opening a finding could be overwritten by the state of the
  first render (the drawer persisted a stale snapshot). The drawer now reconciles against the stored value at
  the time it saves (`persistReconciled`); regression tests added, and the drawer test no longer flakes.
- **Build**: Linux clippy with Rust 1.100 (`needless_bool` in `is_link_like`); `SHA256SUMS.txt` is written with
  LF line endings so `sha256sum -c` works on Linux and macOS.
- **Docs**: code signing policy names the SignPath roles as in the terms, states that `uninstall.exe` is not
  signed and that the installer downloads Microsoft's WebView2 bootstrapper when the runtime is missing (also in
  `PRIVACY.md`); README links the "Code signing policy"; build guide describes signed releases.

## 0.1.0 — 2026-11-27

First version.

- **Engine (`spd-core`)**: metadata-only discovery of Claude Code and OpenAI Codex history (incl.
  `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, subagents, prompt history, paste cache, file history, zstd rollouts);
  streaming, bounded scanning with exact `line:column` through escaped and nested JSON; 98 detection rules in
  9 categories with validators (Luhn, IBAN, BSN, JWT, Basic auth) and false-positive heuristics; masking and
  keyed HMAC fingerprints (secrets are never stored); explainable risk model and posture score; SQLite
  metadata store with Quick Scan, statuses and exceptions; JSON / SARIF / CSV / HTML reports; safe redaction
  to a copy; remediation advice in English and Dutch.
- **CLI (`spd`)**: sources, scan (quick / full / deep / privacy), findings, exceptions, rules, report,
  redact, doctor, demo, selftest (+ detection quality), purge; documented exit codes.
- **Desktop app**: Tauri 2 + React with dashboard, findings explorer, exposure map, privacy center,
  remediation center, sources, live monitor, rules, reports, diagnostics, settings, onboarding, demo mode,
  English and Dutch, dark and light theme, tray and notifications without sensitive content.
- **Security**: canary self-audit, decompression-bomb guard, junction/symlink and other-profile protection,
  strict CSP and minimal Tauri capabilities, cargo-deny in CI.
