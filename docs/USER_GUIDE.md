# User guide

## 1. First run

The onboarding wizard walks you through seven steps: what SecurityPassDetector does, the privacy promise,
discovering AI sources (metadata only), choosing what may be scanned, scan preferences, the first scan and the
results. Choose **Explore with demo data** if you want to look around first: demo mode uses synthetic data in a
separate database and never reads your real history. A **DEMO** badge is shown while it is active.

## 2. Scanning

| Mode | Use it for |
|---|---|
| **Quick** | Daily check: only files that changed since the last scan; the full stored picture is shown. |
| **Full** | All selected sources with all standard rules (recommended baseline). |
| **Deep** | Full + high-entropy strings and Codex state databases. Slower, more false positives. |
| **Privacy** | Personal data and confidential information only. |

Start a scan from the top bar, **AI Sources** (choose agents and areas, or scan a folder/file) or the command
palette (**Ctrl K**). Scans can be cancelled; the window stays responsive.

## 3. Reading the results

- **Overview** — posture score, totals, top risks, charts. Click any chart segment to open the matching
  findings.
- **Findings** — every finding or one row per unique secret; filter, sort, search metadata, save views, select
  several and change their status. Use ↑/↓, Enter (details) and Space (select).
- **Finding details** — what was found (masked), why (rule), how sure, the risk calculation step by step, every
  location as `path:line:column` with **Open in VS Code** / **Show in folder**, and what to do.
- **Exposure Map** — how one credential spreads across agents, projects and sessions.
- **Projects & Sessions** — findings per project and per session.
- **Privacy Center** — possible personal and financial data with GDPR guidance.

**Origin and exposure:** *user message* means you typed or pasted it; *tool output* means a tool (e.g. reading a
`.env` file) put it into the conversation; *assistant output / tool call* means the model wrote it. Anything in a
transcript was very likely sent to the AI provider.

## 4. Handling a finding

1. **Rotate or revoke** the credential at its provider first. Editing or deleting a transcript does **not**
   revoke anything.
2. Record what you did: set the status (Investigating → Confirmed → Rotation required → Rotated / Revoked /
   Resolved, or False positive / Accepted risk) in the detail panel or the **Remediation Center**. The status
   applies to every occurrence of that secret.
3. Optionally clean up locally: close the agent session, make a backup, open the location in VS Code and remove
   the value — or create a **redacted copy** (Reports → Safe redaction) to share. Lower Claude Code's
   `cleanupPeriodDays` to keep less history.
4. Use **Exceptions** (Rules → Exceptions) for known test values: by fingerprint, rule or path, optionally with an
   expiry date.

## 5. Reports

Reports → export HTML (print-ready; use the browser's *Save as PDF*), JSON, CSV or SARIF. Exports contain masked
values and metadata only — but file paths and project names can be confidential too.

## 6. Live monitoring

Live Monitor watches the agent folders and runs a Quick Scan a few seconds after files change. You get a system
notification for new high-risk findings (without any details). This is detection after the fact, not prevention.
With **Settings → Stay active in the system tray**, closing the window keeps monitoring running.

## 7. Custom rules

Rules → Custom rules: add your own patterns (internal project names, customer names, internal URLs). Validate
before saving; rules are stored in `%LOCALAPPDATA%\SecurityPassDetector\rules\custom.toml`.

## 8. Your data

Settings shows where SecurityPassDetector keeps its metadata. "Delete all data" removes findings, statuses,
exceptions and scan history (not your source files). See [PRIVACY.md](../PRIVACY.md).

## CLI

Everything above is also available in the `spd` command line tool — see [CLI_REFERENCE.md](CLI_REFERENCE.md).
