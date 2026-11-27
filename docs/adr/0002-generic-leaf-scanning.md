# ADR 0002 — Generic JSON leaf scanning instead of strict transcript schemas

**Status:** accepted · 2026-11-27

**Context.** Claude Code documents its transcript format as internal; Codex rollouts gain new item types
regularly and older rollouts are zstd-compressed (see docs/RESEARCH.md).

**Decision.** Every JSONL record is tokenized generically and **every string leaf** is scanned. Agent
knowledge is used only to *label the origin* (user / assistant / tool call / tool result / system). Unknown
record types are scanned with origin "unknown"; invalid records fall back to text scanning.

**Consequences.** Format changes reduce label quality at worst, never coverage. Costs a little more CPU than
reading only known fields; measured throughput remains ~300-400 MB/s (docs/BENCHMARKS.md).
