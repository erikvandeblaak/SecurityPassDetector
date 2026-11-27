# Benchmarks

All numbers below were produced on 2026-11-27 with `pwsh scripts/bench.ps1` (release build) on
synthetic data only. They describe this machine and this data shape; treat them as indicative.

**Machine:** Intel Core i9-13980HX (24 cores / 32 threads), 16 GB RAM, NVMe SSD, Windows 11.
**Data:** Claude Code-shaped JSONL (user prompts, assistant text, thinking blocks, tool calls and large
tool outputs, 1-24 KB per record, one planted secret per ~400 KB), 4 MB per file.
**Scan:** Full Scan, default rules, auto threads (max 8). Peak memory is the process working set
including test-data generation.

| Dataset | Files | Records | Scan time | Throughput | Planted / found | Peak memory |
|---:|---:|---:|---:|---:|---:|---:|
| 10 MB | 2 | 1,747 | 0.11 s | 89.6 MB/s* | 25 / 25 | 29 MB |
| 100 MB | 25 | 17,500 | 0.32 s | 319 MB/s | 257 / 257 | 42 MB |
| 1 GB | 256 | 179,200 | 2.77 s | 372 MB/s | 2,634 / 2,634 | 45 MB |
| 10 GB | 2,525 | 1,767,500 | 24.8 s | 409 MB/s | 25,984 / 25,984 | 84 MB |

\* Small datasets are dominated by start-up (rule compilation, thread pool) and parallelism is
limited by the number of files.

Observations:
- Memory stays flat with dataset size: files are streamed, records bounded, findings small.
- Every planted secret was found at every size.
- A 5 GB dataset (the target in the brief) sits between the 1 GB and 10 GB measurements; it was not
  measured separately.

Not yet measured: CPU percentage while idle in the desktop app, UI responsiveness during scans,
Linux / macOS, slow HDDs, and Quick Scan latency on large real-world histories.

Reproduce:

```powershell
pwsh scripts/bench.ps1 -SizesMB 10
pwsh scripts/bench.ps1 -SizesMB 100
pwsh scripts/bench.ps1 -SizesMB 1024
```
