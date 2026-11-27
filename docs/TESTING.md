# Testing

All tests use synthetic data only (`crates/spd-core/src/testdata.rs`: canary credentials are generated at
runtime from parts, so no credential-shaped literal exists in the repository). Real transcripts are never
used as fixtures.

## Commands

```
cargo test --workspace                                   # unit + property + CLI end-to-end
cargo clippy --workspace --all-targets -- -D warnings
cargo fmt --all -- --check
cargo deny check                                         # advisories, licenses, sources
target/debug/spd selftest --quality                      # canary self-audit + detection quality
cd apps/desktop/src-tauri && cargo test && cargo clippy --all-targets -- -D warnings
cd apps/desktop && npm run typecheck && npm run lint && npx vitest run
pwsh scripts/bench.ps1 -SizesMB 100                      # performance
```

## What is covered

| Area | Tests |
|---|---|
| Detection rules & false positives | provider tokens (29 formats), passwords in 19 syntaxes, placeholders / code references / natural-language negatives, passwords in a sentence with a phrase before "is" (8 positives, 14 negatives), overlap resolution, privacy validators, deep-only entropy, property tests (never panics, token found regardless of surroundings) |
| Validators | Luhn, IBAN (+ country lengths), BSN, JWT, Basic auth, complexity, entropy (+ property test) |
| JSON tokenizer | paths, escapes, surrogate pairs, invalid input, depth limit, property tests for decode/offset round trips |
| File scanning | exact line:column through escapes and nested JSON, malformed/partial records, oversized records, chunk overlap for multi-line keys, images/signatures skipped, zstd, corrupt zstd, decompression bomb, binary extraction, no secret in findings |
| Sources & safety | classification, credential stores never listed, Windows junctions and Unix symlinks not followed, other-profile protection, discovery metadata |
| Masking & fingerprints | never reveals more than half (property test), PEM labels, keyed / stable fingerprints, key persistence, Debug does not leak |
| Risk | ordering, explainability (factors sum to the score), closed statuses, posture |
| Storage | save / quick scan / statuses / exceptions (incl. expiry) / purge, **no canary in the database file** |
| Reports | CSV formula injection, HTML escaping, file URIs; e2e: no canary in JSON/SARIF/CSV/HTML |
| Redaction | JSONL structure preserved, nested JSON, verification pass, original untouched, refuses overwrite |
| CLI end-to-end | version/help/usage codes, all formats, `--fail-on`, filters, findings workflow, exceptions, Quick Scan, redaction, rule validation, selftest |
| Desktop backend | custom-rule validation (incl. duplicate built-in ids), fingerprint validation |
| Frontend | i18n parity (EN = NL keys, placeholders), page helpers and components (see `apps/desktop/src/**/*.test.ts(x)`) |
| Detection quality | 178-case labelled corpus with per-category precision/recall/F1 and a CI floor |

## Self-audit (`spd selftest`)

Builds synthetic Claude Code and Codex homes in a temporary directory, scans them with an isolated data
directory and checks: all canary types detected; credential stores skipped; no canary in serialized
findings (IPC/JSON), SARIF, CSV, HTML, the SQLite database, its journal, the key file or redacted copies;
source files unchanged; masking never reveals more than half of a secret. Runs in CI.

## Detection quality (synthetic corpus)

Latest result (`spd selftest --quality`, 2026-11-27): 178 cases, 122 positives, 56 negatives /
false-positive challenges — precision 1.000, recall 1.000, false-positive rate 0.000 on negatives.
The corpus was written together with the rules and is therefore optimistic; it guards against regressions
and is **not** a claim about real-world accuracy. See docs/QUALITY_REPORT.md.

## Fuzzing

The parsers are covered by property tests (proptest). Coverage-guided fuzzing (`cargo fuzz` targets for
`jsonscan::tokenize`, `Detector::scan`, the rule loader and redaction) is planned; it needs a nightly
toolchain and is not part of CI yet.
