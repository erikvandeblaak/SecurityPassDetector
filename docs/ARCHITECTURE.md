# Architecture

SecurityPassDetector (SPD) is a local, read-only scanner for the session history of AI coding agents.
It consists of one engine crate and two front-ends.

```
┌───────────────────────────── apps/desktop (Tauri 2) ─────────────────────────────┐
│ React + TypeScript UI ── typed invoke() ──► src-tauri commands (validated input)   │
│   no fs / shell / http access       ◄── events (scan://progress, monitor://scan) │
└──────────────────────────────────────┬──────────────────────────────────────────┘
                                       │                     apps/cli (`spd`)
                                       ▼                            │
┌────────────────────────────────── crates/spd-core ─────────────────▼──────────────┐
│ sources ─► scan (rayon pool) ─► scanfile ─► jsonscan ─► detect ─► mask/fingerprint │
│   │            │                   │  zstd (bounded)    ▲ rules (TOML, compiled)  │
│   │            ▼                   ▼                    │ validate (Luhn/IBAN/BSN/ │
│   │         risk / summary      FileResult             │ JWT/entropy/complexity)  │
│   ▼            ▼                                                                   │
│ discovery    store (SQLite: masked findings, statuses, exceptions, runs)          │
│ (metadata)   report (JSON/SARIF/CSV/HTML) · redact (copy only) · remediation       │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## Data flow of a scan

1. **Plan** (`sources`, `scan::plan`). Agent roots come from `CLAUDE_CONFIG_DIR` / `CODEX_HOME` or
   the defaults. Each root is split into *areas* (`claude.projects`, `codex.sessions`, …), some of
   which are opt-in. A safe walk lists files without following symlinks, junctions or other reparse
   points; credential stores (`.credentials.json`, `auth.json`) and media are never listed.
   Quick Scan drops files whose size and mtime did not change since the last run.
2. **Scan** (`scan::run`). Files are processed by a bounded rayon pool (default: CPUs, max 8),
   largest first. Cancellation is cooperative (an `AtomicBool` checked per record/chunk).
3. **Parse** (`scanfile`). JSONL is read line by line with a bounded line reader. Every record is
   tokenized by `jsonscan`, a position-aware tokenizer that keeps the raw byte span of every string,
   so a match in a decoded (unescaped) string maps back to the **exact** `line:column` in the file.
   Strings that contain JSON (Codex `arguments`, tool output) are decoded recursively (depth 2).
   Invalid or partially written records, oversized records and plain-text files fall back to bounded
   chunked text scanning with overlap. `.zst` files are decompressed in a stream with an output bound.
4. **Classify origin.** Agent-specific knowledge only labels *where* a string came from
   (user input, assistant output, tool call, tool result, system, file snapshot). Unknown record
   types are still scanned. Images, thinking signatures and encrypted reasoning are skipped.
5. **Detect** (`detect`). Aho-Corasick keyword prefilter → precompiled linear-time regexes → secret
   group extraction → placeholder / code-reference / example heuristics → validators and entropy →
   overlap resolution (specific token formats win over generic key/value rules).
6. **Protect.** The matched value exists only inside `State::record`: it is masked (`mask`) and
   fingerprinted (`fingerprint`, HMAC-SHA-256 with a per-installation key) and then dropped. The
   `Finding` that leaves the function carries no secret.
7. **Correlate & score** (`scan::finalize`, `risk`). Findings are grouped by fingerprint across
   files, sessions and agents; the explainable risk model adds per-factor deltas.
8. **Persist** (`store`). SQLite with `secure_delete=ON` and `journal_mode=DELETE` stores masked
   findings, file states (for Quick Scan), statuses, exceptions and run history.

## Crates and modules

| Module | Responsibility |
|---|---|
| `sources` | Agent roots, areas, metadata-only discovery, safe walk, other-profile protection |
| `scanfile` | Streaming readers, limits, JSONL / JSON / text / binary scanning, origin classification |
| `jsonscan` | Position-aware JSON tokenizer, lazy decoding, decoded→raw offset mapping |
| `rules` | TOML rule loading, validation (size limits, unique ids), keyword prefilter |
| `detect` | Detection pipeline and false-positive heuristics |
| `validate` | Entropy, Luhn, IBAN, BSN, JWT, Basic-auth, password complexity |
| `mask`, `fingerprint` | Safe masked representation, keyed fingerprints |
| `risk`, `scan` | Explainable risk, posture score, orchestration, summaries |
| `store` | SQLite metadata, statuses, exceptions, migrations |
| `report`, `redact`, `remediation` | Exports, redacted copies, local advice catalog (EN/NL) |
| `quality`, `testdata` | Labelled synthetic corpus, canary generator, synthetic agent homes |

The desktop backend (`apps/desktop/src-tauri`) is a separate Cargo workspace so the core builds and
tests do not pull in WebView dependencies. It exposes a small set of typed commands, runs scans on a
background thread, streams progress as events and hosts the live monitor (notify-based file watcher,
debounced, coalesced, Quick Scan only, never concurrent with another scan).

## Architecture decision records

- [ADR 0001 — Rust core with Tauri 2 desktop and a CLI](adr/0001-rust-core-tauri.md)
- [ADR 0002 — Generic JSON leaf scanning instead of strict transcript schemas](adr/0002-generic-leaf-scanning.md)
- [ADR 0003 — Keyed HMAC fingerprints, never stored secrets](adr/0003-hmac-fingerprints.md)
- [ADR 0004 — Retrospective scanning; prevention stays with hooks (AgentShield)](adr/0004-retrospective-scope.md)
- [ADR 0005 — Few, audited dependencies](adr/0005-dependencies.md)
