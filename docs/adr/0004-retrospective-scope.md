# ADR 0004 — Retrospective scanning; prevention stays with hooks

**Status:** accepted · 2026-11-27

**Context.** Erik's AgentShield already integrates with Claude Code hooks (PreToolUse / UserPromptSubmit /
PostToolUse) for observation and enforcement. A file watcher sees data only *after* it was written.

**Decision.** SPD 1.0 is a read-only, retrospective scanner with optional live monitoring (file watcher)
that is explicitly presented as detection, not prevention. Audit / Warning / Protection modes via official
agent hooks are Phase 8 and will reuse the same detection engine (`spd hook`), off by default.

**Consequences.** No claim that data is checked before it is sent. Clear separation of concerns with AgentShield.
