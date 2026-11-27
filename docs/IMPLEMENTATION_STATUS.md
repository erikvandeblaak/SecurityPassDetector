# Implementation status

Last updated: 2026-11-27. "Done" means implemented, compiled, tested and documented. Verified items name the
evidence.

## Done

| Feature | Evidence |
|---|---|
| Source discovery (Claude Code, Codex; env overrides; areas; metadata only) | `sources` tests, desktop QA |
| Streaming parser (JSONL, JSON, text, zstd, binary), exact line:column, nested JSON, partial/malformed/oversized records | `scanfile` / `jsonscan` tests |
| Detection engine, 98 rules, validators, FP heuristics, overlap resolution; passwords in a sentence also with a short phrase before "is" ("the password for the test server is ...") | `detect`, `validate`, `quality` tests (178-case corpus) |
| Masking, keyed HMAC fingerprints | property tests, selftest |
| Risk model, posture score | `risk` tests, docs/RISK_MODEL.md |
| SQLite store, Quick Scan, statuses, exceptions (with expiry), purge | `store` tests, CLI e2e |
| Reports JSON / SARIF / CSV / HTML | `report` tests, CLI e2e (no canary leaks) |
| Safe redaction (copy only, verification pass) | `redact` tests, CLI e2e |
| CLI `spd` (all commands of the brief + demo, selftest, purge) | 8 e2e tests, docs/CLI_REFERENCE.md |
| Self-audit with canaries (`spd selftest`) | CI job |
| Desktop app: onboarding, overview, findings explorer + detail drawer, exposure map, projects & sessions, privacy center, remediation center, sources, live monitor, rules (+ custom rules, exceptions), reports (+ redaction), diagnostics, settings, about, command palette, demo mode, EN/NL, dark/light | 174 frontend tests; release build run and walked through with screenshots |
| Live monitor (notify watcher, debounce, bounded queue), tray, notifications without sensitive data | Code + manual check of start/stop UI |
| Security hardening: junctions, other profiles, decompression bomb, CSP, minimal capabilities | tests + config |
| VS Code workspace, environment check, CI, benchmarks, packaging scripts | files in .vscode, scripts, .github |
| Windows NSIS installer (per user, no admin) + checksums, CycloneDX SBOM, third-party licenses, release notes | 2026-11-27: built with `scripts/package-windows.ps1`; silent install from a non-elevated shell, installed app launched and scanned synthetic data, reinstall kept data, uninstall removed program / shortcut / registry entry and kept data; no services, tasks or autostart |

## Partially done / not yet verified

| Item | State |
|---|---|
| MSI | Built, not install-tested (per-machine, needs admin) |
| Linux Mint packages | `.deb`, AppImage and CLI `tar.gz` built with `scripts/package-linux.sh` on Ubuntu 24.04 (WSL); install / start / scan / remove tested there and in a clean Ubuntu 24.04 root filesystem; not validated on a Linux Mint desktop |
| Live monitor end-to-end | UI and backend implemented; automatic rescan after a file change not yet exercised in an automated test |
| "Open in VS Code" | Command implemented with a fixed executable path; not clicked during QA (it would launch an editor) |
| Scheduled scans | Not implemented (planned; only while the app runs) |
| Engine-generated texts in Dutch | Risk-factor explanations and rule descriptions are English in the Dutch UI |

## Not started

- Agent hooks (Audit / Warning / Protection modes) — Phase 8
- Additional adapters (Cursor, Gemini CLI, Copilot, Windsurf, Cline, Roo Code, Aider, OpenCode)
- Coverage-guided fuzzing, OS key storage, code signing, macOS

## Next actions

1. Code signing: pipeline ready (`.github/workflows/release.yml`, `scripts/release-windows.ps1`, `packaging/signpath/`, CODE_SIGNING_POLICY.md; verified locally unsigned); waiting for SignPath Foundation approval and configuration.
2. Automated test for the live monitor (write to a temp agent dir, expect a `monitor://scan` event).
3. Localize risk-factor labels (structured keys instead of English strings).
4. First run of the `linux` release job on GitHub and a validation on a Linux Mint desktop.
