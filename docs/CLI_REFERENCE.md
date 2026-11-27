# CLI reference — `spd`

```
spd [--json] [--quiet] [--no-color] <command>
```

Global flags: `--json` machine-readable output (errors as `{"error": "..."}`), `--quiet` only results
and errors, `--no-color` (also `NO_COLOR`). Output never contains full secrets.

## Commands

| Command | Purpose |
|---|---|
| `spd version` | Version, rules version, developer |
| `spd sources list` | Discover Claude Code / Codex data (metadata only) and its areas |
| `spd scan [mode] [options]` | Scan read-only and store masked results |
| `spd findings list [--severity S] [--agent claude\|codex] [--category C] [--project P] [--status S] [--group] [--limit N]` | Stored findings, highest risk first |
| `spd findings summary` | Counts by severity, category, agent, origin, project |
| `spd findings show <id\|fingerprint>` | What / why / confidence / risk factors / occurrences / what to do |
| `spd findings status <id\|fingerprint> <status> [--note TEXT]` | Set remediation status for all occurrences of a secret |
| `spd exceptions list \| add <fingerprint\|rule\|path> <value> [--reason R] [--expires DATE] \| remove <id>` | Allowlist |
| `spd rules list [--category C]` | Rules |
| `spd rules validate [FILE…]` | Validate built-in rules plus the given files |
| `spd report --format html\|json\|csv\|sarif [-o FILE]` | Export stored findings |
| `spd redact <FILE> [-o OUT]` | Write a redacted copy (original untouched; OUT must not exist) |
| `spd doctor` | Data dir, database, key, rules, agent locations |
| `spd demo <DIR>` | Create synthetic Claude Code + Codex data to try SPD safely |
| `spd selftest [--quality]` | Canary self-audit; `--quality` adds precision/recall on the labelled corpus |
| `spd purge --yes` | Delete all stored metadata (not the source files) |

### `spd scan`

| Option | Meaning |
|---|---|
| `--quick` | Only files changed since the previous scan (size + mtime); the full stored picture is shown |
| `--full` | All default areas (default) |
| `--deep` | Full + high-entropy rule + Codex SQLite state (opt-in area) |
| `--privacy` | Personal data and confidential information only |
| `--source claude\|codex` | Limit to an agent (repeatable) |
| `--project TEXT` | Only findings whose project path or file path contains TEXT |
| `--path P` | Scan a file/folder (instead of, or with `--source` in addition to, agent data) |
| `--area ID` | Explicit areas (see `spd sources list`), e.g. `claude.history` |
| `--include-optional` | Include opt-in areas (settings, config backups, Codex config) |
| `--rules FILE` | Extra rule file(s); invalid rules abort the scan |
| `--category C` | Only these categories |
| `--min-severity S` | Minimum severity |
| `--threads N` | Worker threads (default: CPUs, max 8) |
| `--max-file-mb N` | Skip files larger than N MB (reported) |
| `--format text\|json\|sarif\|csv\|html` / `-o FILE` | Output format / file |
| `--no-store` | Do not save results |
| `--fail-on S` | Exit code 3 when a finding ≥ S exists (CI) |
| `--allow-other-profiles` | Permit `--path` inside / containing another user's profile |
| `--show N` | Findings printed in text mode (default 40) |

Ctrl+C cancels a scan (exit 130, results marked incomplete).

## Exit codes

| Code | Meaning |
|---:|---|
| 0 | Success |
| 1 | Error (I/O, invalid rules, …) |
| 2 | Usage error |
| 3 | Findings at or above `--fail-on` |
| 4 | Self-test failed |
| 130 | Cancelled |

## Environment

| Variable | Effect |
|---|---|
| `SPD_HOME` | Data directory (database, key, user rules) |
| `CLAUDE_CONFIG_DIR` | Claude Code data root (default `~/.claude`) |
| `CODEX_HOME` | Codex data root (default `~/.codex`) |
| `NO_COLOR` | Disable colors |

User rules: `<data dir>/rules/*.toml` are loaded automatically.

## Examples

```powershell
spd sources list
spd scan                                   # full scan of Claude Code + Codex
spd scan --quick                           # only what changed
spd scan --source codex --format sarif -o codex.sarif
spd scan --path D:\exports\chat.jsonl --no-store
spd findings list --severity high --group
spd findings show 3f2a9c01d4
spd findings status 94874a9b5111d691 rotated --note "rotated in vault"
spd report --format html -o report.html
spd redact C:\Users\me\.claude\projects\X\abc.jsonl -o C:\safe\abc.redacted.jsonl
spd scan --fail-on high --quiet            # CI gate
```
