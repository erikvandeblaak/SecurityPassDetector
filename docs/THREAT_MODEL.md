# Threat model

Method: STRIDE per component, plus explicit out-of-scope threats. Date: 2026-11-27.
Likelihood/impact: L = low, M = medium, H = high. "Test" names the automated test or check that covers it.

## Assets

1. Secrets found in transcripts (the scanner must never become a second copy of them).
2. Scan metadata: file paths, project names, session ids, masked values, fingerprints.
3. The fingerprint key (with the database, it would allow brute-forcing weak passwords).
4. The user's source files (must never be modified).
5. Integrity of results (a user acts on them: rotation, incident response).

## Trust boundaries

Transcript files (untrusted, partly attacker-influenced via tool output, web pages, repositories)
→ scan engine → SQLite metadata → desktop UI (WebView) / CLI output / exports → the user and anyone
they share reports with.

## Threats

| # | Threat (STRIDE) | Attack surface | Impact | Likelihood | Mitigation | Residual risk | Test |
|---|---|---|---|---|---|---|---|
| 1 | Malicious transcript crashes or hangs the scanner (D) | JSONL parser | M | M | Hand-written bounded tokenizer, depth limit 256, no recursion limits exceeded, fallback to text, property tests | Low | `jsonscan::never_panics`, `rejects_invalid` |
| 2 | Regex DoS (catastrophic backtracking) (D) | Rule engine | M | L | Rust `regex` (linear time), compile size limits, rule validation | Low | `rules::rejects_bad_rules` |
| 3 | Unbounded input / huge records (D) | Line reader | M | M | Max record size → chunked scanning, max string size, max findings per file, optional max file size | Low | `oversized_record_is_chunked_not_skipped` |
| 4 | Decompression bomb in `.jsonl.zst` (D) | zstd decoder | H | L | ruzstd ≥ 0.9.1 (advisory fixed), own output bound (200× ratio, 8 GiB cap) | Low | `decompression_bomb_is_bounded`, `cargo deny` |
| 5 | Prompt injection in transcripts (T) | Content | L | H | Content is never interpreted, executed or sent to a model; only regex matching | None | Design |
| 6 | HTML injection / XSS in UI or HTML report (T/E) | UI, report | H | M | React text nodes only; ESLint bans raw-HTML APIs; report escapes everything + CSP `default-src 'none'` | Low | `report::html_escapes`, ESLint rule |
| 7 | CSV / spreadsheet formula injection (T) | CSV export | M | M | Cells starting with `= + - @ \t \r \| %` are prefixed with `'`, all cells quoted | Low | `csv_neutralizes_formulas` |
| 8 | Path traversal / symlink / junction to escape the selected area (I) | Directory walk | H | M | `follow_links(false)`, reparse-point check on Windows, links reported as skipped | Low | `junctions_not_followed`, `symlinks_not_followed` |
| 9 | Scanning another user's profile (I) | Custom paths | H | L | Paths inside, equal to or containing another profile are refused without `--allow-other-profiles` | Low | `other_profiles_are_protected` |
| 10 | TOCTOU between listing and reading (T) | Walk → open | L | L | Files are opened read-only once; a swapped file only changes what is scanned, never writes | Low | Design |
| 11 | Secrets leak via logs / console (I) | CLI, backend | H | L | No logging of values; output uses masked values only | Low | CLI e2e canary checks, `spd selftest` |
| 12 | Secrets leak via database / WAL / journal (I) | SQLite | H | L | Only masked values stored; `secure_delete=ON`, `journal_mode=DELETE` | Low | `database_contains_no_canaries`, selftest |
| 13 | Secrets leak via exports (I) | Reports | H | L | Exports built from masked findings only | Low | e2e + selftest for JSON/SARIF/CSV/HTML |
| 14 | Secrets leak via IPC to the WebView (I) | Tauri commands | H | L | Findings carry no secret; no command returns raw content; no "reveal" button in v1.0 | Low | selftest JSON payload check |
| 15 | Masked value reveals too much (I) | Masking | M | L | At most half of a secret visible (usually 4+4 of 40), short secrets fully hidden, PEM shows header only | Low | `mask::never_reveals_majority` |
| 16 | Offline brute force of fingerprints (I) | DB + key | M | L | Keyed HMAC, key never exported; 64-bit truncation | Medium if both DB and key are stolen | ADR 0003 |
| 17 | Malicious custom rule file (D/T) | Rule loader | M | L | Strict TOML schema (`deny_unknown_fields`), size limits, a broken file fails loading (fail closed) | Low | e2e `rules_validate_and_custom_rules` |
| 18 | Compromised frontend issues arbitrary commands (E) | IPC | H | L | Minimal capabilities (events + dialogs), argument validation, editor/reveal only for paths of stored findings, no shell, no HTTP | Low | Design review |
| 19 | Arbitrary process launch via "Open in VS Code" (E) | open_in_editor | M | L | Fixed executable path, arguments passed without a shell, only stored finding paths | Low | Design |
| 20 | Notification leaks secrets on lock screen (I) | Notifications | M | M | Fixed generic text without values, paths or project names | Low | Code review |
| 21 | Clipboard exposure (I) | UI | M | L | Only locations and fingerprints can be copied, never values | Low | Design |
| 22 | Supply-chain attack (T/E) | Dependencies | H | L | Few deps, lockfiles, `cargo deny` (advisories, licenses, sources), npm lockfile | Medium | CI |
| 23 | Crash dumps contain secrets (I) | OS | M | L | Secrets live briefly in memory; `zeroize` for key material; no crash reporter | Medium (OS-level) | — |
| 24 | Reading the agents' credential stores (I) | Discovery | H | L | `.credentials.json` / `auth.json` never listed | Low | `full_scan_of_synthetic_homes`, selftest |
| 25 | Modifying originals (T) | Redaction | H | L | Redaction writes a new file (`create_new`), refuses same path / existing output | Low | `redacts_jsonl_and_keeps_structure` |
| 26 | Database tampering (T) | SQLite | L | L | Local-user threat only; findings are recomputed on the next scan | Low | — |
| 27 | Metadata leakage (paths, project names) in shared reports (I) | Exports | M | M | Documented in reports and UI; user decides what to share | Medium | Docs |
| 28 | Network exfiltration by the app itself (I) | App | H | L | No HTTP client in any crate; CSP `connect-src ipc:` only | Low | `cargo tree`, CSP |

## Out of scope

- An attacker with the same OS user rights (they can read the transcripts directly).
- Malware on the machine, a compromised OS, kernel or WebView.
- Secrets that are not recognizable as such (custom formats without rules, obfuscated values).
- Copies at the AI provider: SPD cannot see or delete what was already sent.
- Secure deletion on SSDs, file-system snapshots, backups and OS caches.
- Validating whether a credential is still active (deliberately never done online).
