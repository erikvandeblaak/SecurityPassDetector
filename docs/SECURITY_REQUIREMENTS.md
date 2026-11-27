# Security requirements

Each requirement lists how it is enforced and verified. "Test" refers to automated tests in this repository.

| ID | Requirement | Enforcement | Verification |
|---|---|---|---|
| SR-01 | All processing is local; no network communication | No HTTP client in any crate; CSP `connect-src ipc:`; no update checker or telemetry | `cargo tree` review, CSP in tauri.conf.json |
| SR-02 | Never send history to an AI provider or other service | No network code | SR-01 |
| SR-03 | Never store, log or export full secrets | Values exist only inside `scanfile::State::record`; findings carry masked + HMAC | `spd selftest`, `database_contains_no_canaries`, CLI e2e leak checks |
| SR-04 | Never store raw conversation text | Store schema holds masked findings only | Store tests, selftest |
| SR-05 | Source files read-only; never modified or deleted | Files opened with `File::open`; redaction uses `create_new` on a different path | `redacts_jsonl_and_keeps_structure`, selftest |
| SR-06 | Never execute commands found in transcripts | Content is only matched by regexes | Design |
| SR-07 | Treat content as untrusted; resist injection | Text-only rendering, escaping in reports, CSV neutralization, bounded parser | `html_escapes`, `csv_neutralizes_formulas`, property tests |
| SR-08 | Never validate credentials externally | No network code | SR-01 |
| SR-09 | No admin rights required | Per-user data dir, per-user NSIS installer | Installer config |
| SR-10 | Do not scan other users' profiles without permission | `touches_other_profiles` check, `--allow-other-profiles` | `other_profiles_are_protected` |
| SR-11 | Do not follow symlinks, junctions, reparse points | `follow_links(false)` + reparse attribute check | `junctions_not_followed`, `symlinks_not_followed` |
| SR-12 | Bounded resource use on hostile input | Record / string / file / findings / decompression limits, linear regex, depth limits | `oversized_record_is_chunked_not_skipped`, `decompression_bomb_is_bounded` |
| SR-13 | Never read the agents' credential stores | `NEVER_SCAN` list | `full_scan_of_synthetic_homes`, selftest |
| SR-14 | Masks reveal at most half of a secret | `mask` rules | `never_reveals_majority` (property test) |
| SR-15 | Fingerprints resist offline dictionary attacks | Keyed HMAC-SHA-256, local random key, never exported | ADR 0003 |
| SR-16 | UI has no generic filesystem / shell / network access | Tauri capabilities: events + dialogs only; validated commands | capabilities/default.json |
| SR-17 | Notifications contain no sensitive data | Fixed generic text | Code review |
| SR-18 | No "reveal secret" or "copy secret" in v1.0 | Not implemented; values never reach the UI | Design + selftest |
| SR-19 | Supply-chain hygiene | Lockfiles, `cargo deny` (advisories, licenses, sources), minimal deps | CI |
| SR-20 | No `unsafe` code | Workspace lint `unsafe_code = "deny"` | Compiler |
| SR-21 | Honest claims | Docs state that detection is heuristic and not guaranteed | Docs review |
| SR-22 | Development never touches real AI history | CLAUDE.md, AGENTS.md, isolated env in tasks / tests / CI | Review |
