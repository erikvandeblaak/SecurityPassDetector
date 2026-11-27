# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately via GitHub's "Report a vulnerability" (Security Advisories) on
this repository, or via the contact details on https://www.vandeblaak.com. Do **not** include real
credentials or real AI transcripts in a report — reproduce with synthetic data (`spd demo <dir>`).

You can expect an acknowledgement within 7 days. Fixes are released as soon as possible and credited
unless you prefer otherwise.

## Security properties

- Runs locally; no network access, telemetry, update checks or online credential validation.
- Source files are opened read-only and never modified; redaction writes a separate copy.
- Full secrets are never stored, logged, exported or sent to the UI: masked values and keyed
  HMAC-SHA-256 fingerprints only.
- Agent credential stores (`.credentials.json`, `auth.json`) are never read.
- Symlinks and Windows junctions are not followed; inputs are bounded (record size, string size,
  decompression ratio, findings per file).
- `spd selftest` verifies with canary credentials that nothing leaks into the database, journal,
  reports, JSON payloads or redacted copies.

See [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) and [docs/SECURITY_REQUIREMENTS.md](docs/SECURITY_REQUIREMENTS.md).

## Supported versions

Only the latest release receives security fixes.
