<p align="center"><img src="assets/brand/app-icon.svg" alt="SecurityPassDetector" width="120"></p>

<h1 align="center">SecurityPassDetector</h1>
<p align="center"><b>AI Session Security &amp; Privacy Intelligence</b><br>
<i>Your AI writes code. We watch the secrets.</i></p>

AI coding agents such as **Claude Code** and **OpenAI Codex** keep a full history of every session on your
disk: your prompts, pasted text, the model's answers, every tool call and every tool output — including the
`.env` file the agent just read. Passwords, API keys, private keys and personal data end up there without
anyone noticing.

**SecurityPassDetector finds them, tells you exactly where they are (`file:line:column`), explains the risk and
helps you clean up — completely locally and read-only.** It never stores, logs or displays a full secret, never
modifies your files and never connects to the internet.

![Overview](docs/screenshots/overview-dark.png)

## What it does

| | |
|---|---|
| **Discover** | Finds Claude Code (`~/.claude`, `CLAUDE_CONFIG_DIR`) and Codex (`~/.codex`, `CODEX_HOME`) history — transcripts, subagents, prompt history, paste cache, file snapshots, zstd-compressed rollouts — reading only metadata until you scan. |
| **Detect** | 98 rules in 9 categories (AI and cloud keys, tokens, passwords in 19 syntaxes, database URIs, private keys, personal data such as BSN / IBAN / cards) with validators, entropy and false-positive heuristics. |
| **Locate** | Exact `path:line:column` even inside escaped or nested JSON — one click opens the spot in VS Code. |
| **Explain** | Severity, confidence and exposure (did *you* paste it, did a *tool* read it, did the *model* write it?) combined into an explainable risk score. |
| **Correlate** | Keyed fingerprints recognise the same credential across files, sessions, projects and agents (Exposure Map) — without storing it. |
| **Respond** | Remediation Center with status workflow and per-type checklists (EN/NL), safe redacted copies, HTML / JSON / CSV / SARIF reports. |
| **Monitor** | Optional live monitor (file watcher + quick scans) with notifications that never contain sensitive data. |

<table>
<tr><td><img src="docs/screenshots/findings.png" alt="Findings explorer"></td><td><img src="docs/screenshots/finding-locations.png" alt="Exact locations with Open in VS Code"></td></tr>
<tr><td><img src="docs/screenshots/exposure-map.png" alt="Exposure map (light theme)"></td><td><img src="docs/screenshots/privacy-center.png" alt="Privacy center"></td></tr>
</table>

Screenshots show the built-in **demo mode** (synthetic data only).

## Privacy by design

- Runs locally. No account, no cloud, no telemetry, no update checks, no online credential validation.
- Source files are opened **read-only**; redaction always writes a separate copy.
- Findings contain a **masked value** (`AKIA************WXYZ`) and a **keyed HMAC fingerprint** — never the secret.
- The agents' own credential stores (`.credentials.json`, `auth.json`) are never read.
- Symlinks and junctions are not followed; other users' profiles are refused; every input is bounded.
- `spd selftest` proves it with canary credentials: nothing leaks into the database, journal, reports,
  JSON payloads or redacted copies.

Detection is heuristic: SecurityPassDetector cannot guarantee that every secret is found, and a finding does not
prove that a credential is still valid. **Deleting a transcript does not revoke a leaked credential — rotate it.**

## Download

Windows installer, MSI and CLI: **[latest release](https://github.com/erikvandeblaak/SecurityPassDetector/releases/latest)**
(verify with `SHA256SUMS.txt`). Code signing is being set up with free code signing provided by
[SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org);
release 0.1.0 is unsigned. See the [Code signing policy](CODE_SIGNING_POLICY.md).

Linux Mint 22 / Ubuntu 24.04 (x86_64), same release page: `SecurityPassDetector_<version>_amd64.deb` and
`SecurityPassDetector_<version>_amd64.AppImage` contain the desktop app, `spd-<version>-linux-x64.tar.gz` the
`spd` CLI (the `.deb` does not install the CLI).

```bash
sudo apt install ./SecurityPassDetector_0.1.0_amd64.deb     # desktop app; apt fetches WebKitGTK 4.1 and GTK 3
tar -xzf spd-0.1.0-linux-x64.tar.gz                         # CLI: spd-0.1.0-linux-x64/spd
```

The Linux files are not signed. They were built and tested on Ubuntu 24.04 (the base of Linux Mint 22) in WSL
and in a clean Ubuntu 24.04 root filesystem, not yet on a Linux Mint desktop.

## Quick start

```powershell
# CLI (Windows; from source)
cargo build --release -p spd
target\release\spd.exe sources list      # what is on this machine (metadata only)
target\release\spd.exe scan              # read-only scan of Claude Code + Codex history
target\release\spd.exe findings show <id>
target\release\spd.exe report --format html -o report.html

# Try it safely on synthetic data first
target\release\spd.exe demo C:\temp\spd-demo     # prints the env vars to use

# Desktop app
cd apps\desktop; npm ci; npm run tauri dev
```

See the [user guide](docs/USER_GUIDE.md) and the [CLI reference](docs/CLI_REFERENCE.md).

## Measured

- **Throughput:** 370-410 MB/s on 1-10 GB of synthetic transcripts, peak memory under 90 MB
  (i9-13980HX, NVMe; [benchmarks](docs/BENCHMARKS.md)).
- **Detection quality:** precision and recall 1.000 on a 178-case labelled synthetic corpus (56 negatives and false-positive
  challenges). The corpus was written alongside the rules, so this is a regression guard, not a real-world
  accuracy claim ([testing](docs/TESTING.md)).
- 252 automated tests (Rust unit, property and end-to-end; frontend), `cargo deny` and a canary self-audit in CI.

## Documentation

[Architecture](docs/ARCHITECTURE.md) · [Threat model](docs/THREAT_MODEL.md) ·
[Security requirements](docs/SECURITY_REQUIREMENTS.md) · [Research](docs/RESEARCH.md) ·
[Detection rules](docs/DETECTION_RULES.md) · [Risk model](docs/RISK_MODEL.md) ·
[Competitive analysis](docs/COMPETITIVE_ANALYSIS.md) · [Known limitations](docs/KNOWN_LIMITATIONS.md) ·
[Roadmap](docs/ROADMAP.md) · [Implementation status](docs/IMPLEMENTATION_STATUS.md) ·
[Build guide](docs/BUILD_GUIDE.md) · [Developer guide](docs/DEVELOPER_GUIDE.md) · [Security](SECURITY.md) · [Privacy](PRIVACY.md)

Complements [Erik's AgentShield](https://github.com/erikvandeblaak/AgentShield), which observes and enforces
agent actions live via hooks; SecurityPassDetector covers what is already on disk.

## License

Apache-2.0. Designed and developed by **Erik van de Blaak** — [vandeblaak.com](https://www.vandeblaak.com).
Powered by Rust. Built with privacy in mind.
