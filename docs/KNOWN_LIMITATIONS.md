# Known limitations

Honest list of what SecurityPassDetector does **not** do (yet).

## Detection
- Detection is heuristic. Secrets without a recognizable format or context are missed; some findings are
  false positives. SPD never guarantees that all sensitive data is found.
- The detection-quality numbers come from a synthetic corpus written alongside the rules (optimistic by
  construction); there is no representative real-world benchmark.
- Credentials are never validated online, so SPD cannot tell whether a secret is still active.
- Values split across records, base64 / hex-encoded secrets and URL-encoded values are only found when a
  rule matches the encoded form; generic recursive decoding is limited to nested JSON (depth 2).
- A value that starts with `$` is treated as a reference to a variable, not as a secret. `DB_PASSWORD=$DB_PASS`
  is therefore skipped on purpose, and a real password that happens to start with `$`
  (`DB_PASSWORD=$ecretKaas4821`) is missed in key/value syntax.
- A password that is stored encoded is not decoded. `REMOTE_PASSWORD_B64=V2ludGVy...` (base64 of a password)
  is not found, also not in Deep Scan: the variable name does not end in a password word, and the encoded
  text (24 characters) is shorter than the 32 characters the Deep Scan entropy rule needs. A longer encoded
  value can show up in Deep Scan as a "high-entropy string", never as a decoded password. Base64 is decoded
  only to check HTTP Basic / Docker `auth` values and JWT headers.
- Passwords in a sentence (`password-natural-language`, English and Dutch only) are found in these forms:
  "the password is X" and "the password for the test server is X". Between the password word and
  is / was / wordt / luidt there may be one preposition (for, of, to, on, at, in, van, voor, op, bij, tot,
  naar) followed by at most four words on the same line, none of them ending in a full stop. Longer or
  differently built sentences ("the password that you need is X", "the password policy is X", a phrase of
  five or more words) are missed. After the abbreviations `pwd` and `pw` no phrase is allowed. The value must
  look like a password (6-64 characters, at least three kinds of characters, or two kinds and 12 or more
  characters), so a password that is an ordinary word ("welkom") is missed, and a technical term in the same
  place ("the password for the API is OAuth2-based") can be reported by mistake.
- No local ML model (by design for 1.0).

## Sources
- Supported agents: Claude Code and OpenAI Codex. Cursor, Gemini CLI, GitHub Copilot, Windsurf, Cline,
  Roo Code, Aider and OpenCode can be scanned only as custom folders (generic parsing, no origin labels).
- Both transcript formats are internal to their vendors and may change; SPD scans every string generically
  so coverage remains, but origin labels may degrade.
- Codex SQLite state databases are only scanned as extracted text in Deep Scan (opt-in).
- Locations in `.zst` files refer to the decompressed content (they cannot be opened at line:column directly).

## Prevention
- SPD is retrospective. Live monitoring is a file watcher: it sees data after it was written and cannot
  block anything. Agent-hook integration (Audit / Warning / Protection modes) is planned (Phase 8).

## Storage and deletion
- The fingerprint key is a file with user-only permissions, not yet in DPAPI / Secret Service / Keychain.
- File paths and project names are stored in clear text (needed to show locations); they can be confidential.
- "Delete all data" cannot guarantee secure deletion on SSDs, in backups, snapshots or OS caches.
- Memory: secret values live briefly in process memory during scanning; complete erasure from all memory
  layers (OS paging, crash dumps) cannot be guaranteed.

## Platform and packaging
- Primary platform Windows 11. The Linux files (`.deb`, AppImage, CLI) are built on Ubuntu 24.04 and were tested
  there in WSL and in a clean Ubuntu 24.04 root filesystem (install, start, scan of the demo data, removal).
  Not yet validated on a Linux Mint desktop: tray icon, notifications, file dialogs and the menu entry were not
  checked on Cinnamon. macOS is a separate future phase.
- The Linux `.deb` and AppImage contain the desktop app only; the `spd` CLI is a separate `tar.gz`. The `.deb`
  has no copyright file, changelog or manual page (`lintian` reports the first two as errors); this does not affect
  installing or removing it. The AppImage mounts itself through FUSE; where FUSE is not available (WSL,
  containers) start it with `APPIMAGE_EXTRACT_AND_RUN=1` in the environment.
- `spd demo` prints the PowerShell form of the environment variables on Linux as well; in a Linux shell use
  `export CLAUDE_CONFIG_DIR=... CODEX_HOME=... SPD_HOME=...`.
- Release binaries are **not code-signed** (no certificate available yet); Windows SmartScreen may warn.
- No PDF engine: the HTML report is print-optimized ("Print → Save as PDF").
- Scheduled scans run only while the app is running (no background service or autostart by default).

## User interface
- Risk-factor explanations, rule names/descriptions and scan notes come from the engine in English, also when
  the interface is set to Dutch.
- Projects and Remediation lists are paged (not virtualized); the Findings table is virtualized.
