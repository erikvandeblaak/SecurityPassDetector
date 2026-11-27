# Quality report — 0.1.0 (2026-11-27)

Assessment based on measurements and checks that were actually run. No self-scores without evidence.

| Area | Evidence | Assessment | Next actions |
|---|---|---|---|
| Security | STRIDE model (28 threats, each with a mitigation and mostly a test); canary self-audit passes; `cargo deny` clean after fixing a real ruzstd decompression-bomb advisory; junction / other-profile tests | Strong for the local threat model | Coverage-guided fuzzing; DPAPI for the key; external review |
| Privacy | No secret in DB, journal, exports, IPC or redacted copies (selftest + e2e); no network code; notifications generic | Strong | Optional encryption of path metadata |
| Detection accuracy | Synthetic corpus: 178 cases, P = R = 1.000; dogfooding on this repo found 3 FP patterns (fixed, now regression cases) | Good on known formats; real-world precision unknown | Consented real-world evaluation; more provider formats; encoded-secret decoding |
| False-positive reduction | 56 negative challenges at 0 FP; placeholder / code / slug / digit-run heuristics; overlap resolution across all rules | Good | Context-aware scoring (test/docs paths), user feedback loop from "false positive" statuses |
| Architecture | One engine, two front-ends; generic leaf scanning resilient to format changes; 5 ADRs | Clean, small | Split crates when the code grows |
| Code quality | `unsafe` denied; clippy `-D warnings` on both workspaces; fmt; typed TS (strict, no `any`) | Good | — |
| Performance | 370-410 MB/s on 1-10 GB, < 90 MB peak, every planted secret found | Exceeds targets on this machine | Measure idle CPU / memory of the desktop app; Linux numbers |
| User experience | Real app walked through (onboarding → scan → all pages) with screenshots; EN/NL; dark/light | Professional | Translate engine-generated risk explanations; drag-and-drop on the board |
| Accessibility | Keyboard navigation (palette, table, wizard), labels, focus handling, reduced motion, severity never color-only | Good, not formally audited | WCAG 2.2 AA audit with a screen reader |
| Test coverage | 252 automated tests (76 core/CLI, 2 desktop backend, 174 frontend) | Broad | Coverage measurement; visual regression tests |
| Documentation | 20+ documents incl. threat model, rules reference, CLI reference, guides | Complete for 0.1 | Keep IMPLEMENTATION_STATUS current |
| Cross-platform | Windows 11 built and run; Linux code paths compile in principle, CI job prepared | Windows: verified; Linux: unverified | Run CI on ubuntu; validate on Linux Mint |

## Issues found during this release and how they were handled

1. `cargo deny`: decompression bomb in ruzstd 0.8 → upgraded to 0.9.1 + own output bound + test.
2. Custom path equal to the profiles directory (`C:\Users`) was allowed → refused + test.
3. Dogfooding: OpenVPN rule matched its own regex; slugs as generic secrets; digit runs as phone numbers → fixed.
4. Privacy Scan re-labelled a DB password in a URI as an e-mail address → overlap resolution across all rules.
5. Internal hostnames were dropped by the code heuristic → hostname/IP/e-mail treated as format rules.
6. UI: toggle rendered "on" while off; heading focus ring; i18n namespace collision (`exposure`) → fixed.
7. Tauri dialog plugin version mismatch between npm and Rust → pinned.
