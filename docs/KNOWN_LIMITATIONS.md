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
- `$`-prefixed values are treated as variable references, so a password that literally starts with `$`
  is missed in key/value syntax.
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
- Primary platform Windows 11. Linux builds are prepared but not yet validated on a Linux Mint desktop;
  macOS is a separate future phase.
- Release binaries are **not code-signed** (no certificate available yet); Windows SmartScreen may warn.
- No PDF engine: the HTML report is print-optimized ("Print → Save as PDF").
- Scheduled scans run only while the app is running (no background service or autostart by default).

## User interface
- Risk-factor explanations, rule names/descriptions and scan notes come from the engine in English, also when
  the interface is set to Dutch.
- Projects and Remediation lists are paged (not virtualized); the Findings table is virtualized.
