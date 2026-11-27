# Implementation plan

Phased plan derived from the master brief, adjusted after research (docs/RESEARCH.md). Progress is tracked in
[IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

1. **Research & environment** — public-source research of transcript formats; threat model; architecture and
   ADRs; VS Code workspace; environment check script. Never read real history (CLAUDE.md).
2. **Secure core** — Cargo workspace (`spd-core`, `spd`); source discovery; position-aware JSON tokenizer;
   streaming bounded scanner; rule engine + rules; masking; HMAC fingerprints; synthetic canaries; CLI; unit and
   property tests.
3. **Storage & scan management** — SQLite metadata; Quick Scan; correlation; statuses; exceptions;
   cancellation; reports; redaction; self-audit; quality corpus; benchmarks.
4. **Desktop** — Tauri 2 backend with validated commands and minimal capabilities; React design system; pages
   built in parallel on a shared foundation; integration and visual QA in the real app with synthetic data.
5. **Live monitoring** — notify-based watcher with debounce and bounded queue, tray, notifications.
6. **Hardening** — `cargo deny`, dogfooding, threat-model review, fuzzing (pending).
7. **Release** — installers, checksums, SBOM, release notes, Linux packages.
8. **Protection** — agent hooks (Audit / Warning / Protection), more adapters.

Deviations from the brief (with reasons): the 11 suggested crates are modules of one crate for now (ADR 0001);
no Radix UI / Motion dependencies (own accessible primitives and CSS animations keep the bundle small); PDF export
is a print-ready HTML report (no PDF engine dependency).
