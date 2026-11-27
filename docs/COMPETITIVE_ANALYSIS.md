# Competitive analysis

Date: 2026-11-27. Based on public documentation of the tools; no benchmarks of competitors were run.

| | Gitleaks | TruffleHog | detect-secrets | GitHub secret scanning | Erik's AgentShield | **SecurityPassDetector** |
|---|---|---|---|---|---|---|
| Primary target | Git repos, files | Git, S3, many sources | Repos (baseline workflow) | GitHub repos | Live Claude Code actions | **AI agent session history** |
| Understands transcript structure (user / assistant / tool output) | No | No | No | No | Hook payloads (live) | **Yes (Claude Code, Codex)** |
| Exact line:column through escaped / nested JSON | Raw text only | Raw text only | Raw text only | n/a | n/a | **Yes** |
| zstd-compressed Codex rollouts | No | No | No | n/a | n/a | **Yes (bounded)** |
| Online credential verification | No | Yes (sends secrets to providers) | Optional plugins | Partner program | No | **Never (by design)** |
| Stores secrets | Report contains secret by default (`--redact` optional) | Prints secrets | Hashes in baseline | Provider side | Redacted | **Never: masked + keyed HMAC** |
| Correlation of the same secret across sessions / projects / agents | No | No | No | No | Fingerprints | **Yes (exposure map, timeline)** |
| Remediation workflow (statuses, checklists) | No | No | Audit mode | Alerts UI | Approvals | **Yes, local** |
| Personal data (BSN, IBAN, cards, e-mail) | Custom rules | Some detectors | Plugins | No | No | **Yes, privacy center** |
| Desktop UI | No | No (enterprise web) | No | Web | Yes | **Yes** |
| Prevention | pre-commit | pre-commit | pre-commit | Push protection | **Hooks (enforce)** | Planned via hooks (Phase 8) |

## Positioning

General secret scanners can be pointed at `~/.claude`, but they treat transcripts as flat text: escaped
JSON shifts columns, multi-line keys inside JSON strings are split by `\n` escapes, and there is no notion of
*who* produced a value (the user, the model, or a tool that read a `.env` file). They also typically print
the secret itself. SecurityPassDetector is purpose-built for this data: it maps findings to exact editor
locations, labels origin and exposure, correlates one credential across sessions and agents, keeps nothing
but masked values, and turns findings into a remediation workflow.

It complements rather than replaces:
- **Gitleaks / TruffleHog** for source repositories and CI;
- **Erik's AgentShield** for live observation and enforcement of agent actions (hooks). SPD covers what is
  already on disk.

## Techniques adopted (ideas, not code)

- Keyword prefiltering before regexes (Gitleaks `keywords`).
- Entropy as a supporting signal, never sole evidence (detect-secrets).
- Allowlists and baselines → SPD exceptions by fingerprint / rule / path with expiry.
- Provider token formats are public vendor specifications; no rule files were copied.
