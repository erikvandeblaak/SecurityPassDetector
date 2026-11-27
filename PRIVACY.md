# Privacy

SecurityPassDetector is designed so that it can never become the cause of a new data leak.

**What it reads.** Only the sources you select: by default the session history of Claude Code
(`~/.claude` or `CLAUDE_CONFIG_DIR`) and OpenAI Codex (`~/.codex` or `CODEX_HOME`), or files and
folders you choose. Discovery reads file names, sizes and dates only. Credential stores
(`.credentials.json`, `auth.json`) are never read. Other users' profiles are refused unless you
explicitly allow it.

**What it stores** (in `%LOCALAPPDATA%\com.vandeblaak.securitypassdetector`,
`~/.local/share/com.vandeblaak.securitypassdetector` or
`~/Library/Application Support/com.vandeblaak.securitypassdetector`; `SPD_HOME` overrides it):
- masked values (e.g. `AKIA************WXYZ`) and keyed fingerprints, never full secrets;
- file paths, line/column, project paths, session ids and timestamps of findings;
- your remediation statuses, notes and exceptions; scan history;
- a random fingerprint key (never exported).

It never stores conversation text. File paths and project names can themselves be confidential —
keep that in mind when you share exports.

**What it sends.** Nothing. There is no network code, telemetry or crash reporting. Notifications
contain a generic sentence only. The only network access during installation: if the Microsoft Edge
WebView2 runtime is missing (it is part of Windows 11), the setup.exe and the MSI download Microsoft's
WebView2 bootstrapper from `go.microsoft.com` to install it; the installer sends no data about you.

**Deleting data.** `spd purge --yes` or Settings → "Delete all data" removes all stored metadata.
Secure deletion cannot be guaranteed on SSDs, in backups or in OS caches.

**Limits.** Detection is heuristic. SecurityPassDetector cannot guarantee that every secret or every
piece of personal data is found, and a finding does not prove that a value is real or still valid.
