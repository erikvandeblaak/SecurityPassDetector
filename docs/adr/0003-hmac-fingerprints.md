# ADR 0003 — Keyed HMAC fingerprints, never stored secrets

**Status:** accepted · 2026-11-27

**Decision.** Findings store a masked form plus `HMAC-SHA-256(installation key, "spd-fingerprint-v1\0" ||
value)` truncated to 64 bits. The 32-byte key is generated locally on first use, stored in the data
directory with user-only permissions, and never exported. A plain hash would allow offline dictionary
attacks on weak passwords; the key prevents that as long as it stays secret.

**Consequences.** The same secret is correlated across files, sessions, projects and agents (exposure
timeline, repeated exposure) without being stored. Fingerprints are not comparable between installations
(by design). If the key leaks together with the database, weak passwords could be brute-forced: the key is
excluded from exports and reports. OS-protected key storage (DPAPI / Secret Service) is on the roadmap.
