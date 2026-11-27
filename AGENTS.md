# AGENTS.md — instructions for AI coding agents (Codex and others)

The full project instructions are in [CLAUDE.md](CLAUDE.md); they apply to every agent. The short form:

1. **Never read real AI session history** (`~/.claude`, `~/.codex`, …), `.env` files outside this
   repository, SSH keys or credential stores while working on this project.
2. Run `spd` only with `SPD_HOME`, `CLAUDE_CONFIG_DIR` and `CODEX_HOME` pointing to a scratch directory
   filled by `spd demo <dir>`.
3. Use only the synthetic credentials from `crates/spd-core/src/testdata.rs`. Never commit a real-looking
   token literal.
4. Never print, log, store or export a full secret value. Never modify source transcripts.
5. No network access, telemetry or online credential validation.
6. Quality gate: `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace`, `spd selftest`, and the frontend checks in `apps/desktop`.
7. Do not report results you did not actually produce.
