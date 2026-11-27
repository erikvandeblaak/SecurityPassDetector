# Roadmap

| Phase | Scope | State |
|---|---|---|
| 0 — Research & environment | Transcript formats, threat model, architecture, VS Code, environment check | Done |
| 1 — Secure core | Discovery, streaming parser, detection engine, masking, fingerprints, CLI, tests | Done |
| 2 — Storage & scan management | SQLite, Quick Scan, dedup/correlation, cancellation, statuses, exceptions | Done |
| 3 — Desktop application | Tauri + React, design system, dashboard, findings explorer, sources, onboarding | In progress |
| 4 — Advanced intelligence | Exposure map, timeline, privacy center, custom rules, remediation, reports, redaction | In progress |
| 5 — Live monitoring | File watcher, tray, notifications | Implemented (watcher, tray, notifications); scheduled scans pending |
| 6 — Hardening | Threat model review, property tests, cargo-deny, self-audit, benchmarks | Mostly done; coverage-guided fuzzing pending |
| 7 — Release | Windows installer, SBOM, checksums, Linux Mint packages | Pending |
| 8 — Future protection | Agent hooks (`spd hook`): Audit / Warning / Protection (off by default), more adapters | Planned |

## Next candidates

- Coverage-guided fuzzing (`cargo fuzz`) for the tokenizer, detector, rule loader and redaction.
- DPAPI / Secret Service / Keychain for the fingerprint key.
- Scheduled scans while the app runs; optional autostart (opt-in).
- Adapters: Cursor, Gemini CLI, GitHub Copilot, Windsurf, Cline, Roo Code, Aider, OpenCode (after research of
  their on-disk formats).
- Bounded recursive decoding of base64 / URL-encoded blobs in Deep Scan.
- Representative, consented real-world evaluation set for precision/recall.
- Code signing once a certificate is available.
