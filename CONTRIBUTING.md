# Contributing

Thanks for helping make AI-assisted development safer.

1. **Never use real data.** No real transcripts, credentials or personal data in issues, pull requests,
   tests or screenshots. Use `spd demo <dir>` and the canaries in `crates/spd-core/src/testdata.rs`.
   Never commit a contiguous real-looking token; build test values at runtime from parts.
2. **Isolate local runs:** set `SPD_HOME`, `CLAUDE_CONFIG_DIR` and `CODEX_HOME` to a scratch directory
   (the VS Code tasks do this).
3. **Quality gate** (VS Code task "Quality Gate"):
   `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, `spd selftest --quality`, `cargo deny check`, and in `apps/desktop`:
   `npm run typecheck`, `npm run lint`, `npx vitest run`.
4. **New detection rule:** add it to `rules/*.toml`, add a canary to `testdata.rs` for token formats, a
   positive and a false-positive test, and corpus cases in `quality.rs`. Run `spd rules validate`.
5. **Security first:** no network code, no logging of values, no raw-HTML rendering in the UI, no `unsafe`.
   Update docs/THREAT_MODEL.md when you add an attack surface.
6. Keep dependencies minimal and explain additions in an ADR.

Report vulnerabilities privately (see SECURITY.md).
