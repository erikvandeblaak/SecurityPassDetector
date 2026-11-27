# Developer guide

Read [CLAUDE.md](../CLAUDE.md) first: the security rules there are absolute.

## Layout

```
crates/spd-core      engine (library) — see docs/ARCHITECTURE.md
apps/cli             spd binary (clap) + end-to-end tests (tests/cli.rs)
apps/desktop         Tauri 2 app: src/ (React/TS), src-tauri/ (Rust backend, own workspace)
rules/               built-in detection rules (TOML, compiled in)
docs/                documentation, ADRs
scripts/             environment check, benchmark, packaging
```

## Safe local workflow

```powershell
$env:SPD_HOME = "$PWD\target\dev\spd-data"
$env:CLAUDE_CONFIG_DIR = "$PWD\target\dev\demo\claude"
$env:CODEX_HOME = "$PWD\target\dev\demo\codex"
cargo run -p spd -- demo target\dev\demo      # synthetic data
cargo run -p spd -- scan
```

The VS Code tasks and launch configurations set these variables for you.

## Adding a detection rule

1. Add a `[[rule]]` to the right file in `rules/` (schema in rules/README.md). Prefer specific token formats
   (`secret_group = 0`, `token` implied) and add `keywords` for the prefilter.
2. For a token format, add a generator to `canary::provider_tokens()` in `testdata.rs` (build the prefix from
   parts — never write a contiguous token literal).
3. Add positive and false-positive cases to `detect.rs` tests and to the corpus in `quality.rs`.
4. Run `cargo test -p spd-core`, `spd rules validate`, `spd selftest --quality`.

## Adding an agent adapter

1. Research the on-disk format from public docs/source only; record it in docs/RESEARCH.md.
2. Add `Agent`, roots (env var + default) and `Area`s in `sources.rs`, a `FileKind` and an origin classifier
   in `scanfile.rs`. Generic leaf scanning already covers content; the adapter only labels origins.
3. Add synthetic homes to `testdata.rs` and scan tests.

## Desktop development

- Commands live in `apps/desktop/src-tauri/src/lib.rs`; validate every argument and never return raw content.
- Frontend calls go through `src/lib/api.ts`; payload types in `src/lib/types.ts`.
- UI text goes through `src/i18n/{en,nl}/<namespace>.ts` (a test enforces key parity).
- Render untrusted strings only as text; ESLint forbids raw-HTML APIs.
- Charts: `components/Chart.tsx` (colors from CSS variables, clicks set Findings filters via `goFindings`).

## Quality gate

VS Code task **Quality Gate** = fmt, clippy (both workspaces), all Rust tests, frontend typecheck/lint/tests,
`spd selftest --quality`, `cargo deny check`.
