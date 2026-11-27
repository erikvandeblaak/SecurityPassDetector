# Changelog

## Unreleased

- **CLI**: `spd demo` prints a bash/zsh `export` line on Linux and macOS (it printed the PowerShell line
  everywhere); crates inherit `homepage`/`repository` from the workspace (no Cargo warning since 1.100).
- **Detection**: rule `password-natural-language` ("Password in a sentence") now also finds a password when a
  short phrase stands between the password word and "is": "the password for the test server is ..." /
  "het wachtwoord van de testserver is ...". Allowed: one preposition plus at most four words on one line, no
  full stop in between; "luidt" is accepted next to is / was / wordt. Rule count unchanged (98). The quality
  corpus grew from 160 to 178 cases (5 positives, 13 negatives such as "the password reset link is valid for
  24 hours"), still 0 false positives and 0 misses. Known limitations now describe `$`-prefixed values,
  base64-encoded passwords and the limits of sentence detection.
- **Desktop**: a checklist tick made right after opening a finding could be overwritten by the state of the
  first render (the drawer persisted a stale snapshot). The drawer now reconciles against the stored value at
  the time it saves (`persistReconciled`); regression tests added, and the drawer test no longer flakes.
- **Build**: Linux clippy with Rust 1.100 (`needless_bool` in `is_link_like`); `SHA256SUMS.txt` is written with
  LF line endings so `sha256sum -c` works on Linux and macOS.
- **Linux**: `scripts/package-linux.sh` now writes `SecurityPassDetector_<version>_amd64.deb`,
  `SecurityPassDetector_<version>_amd64.AppImage` and the CLI as `spd-<version>-linux-x64.tar.gz` (keeps the
  executable bit), with `SHA256SUMS.txt` and one `.sha256` per file, and works in WSL. The release workflow has a
  `linux` job (ubuntu-24.04) that uploads these files as a workflow artifact. Tested on Ubuntu 24.04; not yet on a
  Linux Mint desktop.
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
