//! Reproducible scan benchmark on synthetic Claude Code / Codex-shaped data.
//!
//!   cargo run --release -p spd-core --example bench -- <total MB> [files] [threads]
//!
//! Generates `files` JSONL transcripts totalling ~<total MB> in a temp directory (deterministic
//! content: user prompts, assistant text, tool calls, large tool outputs, ~1 secret per 400 KB),
//! runs a full scan, prints throughput, and deletes the data. Only synthetic data is used.

#![allow(clippy::unwrap_used)]

use spd_core::fingerprint::FingerprintKey;
use spd_core::model::Agent;
use spd_core::rules::RuleSet;
use spd_core::scan::{self, ScanRequest};
use spd_core::sources::AgentRoot;
use spd_core::testdata::canary;
use std::io::{BufWriter, Write};
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::time::Instant;

const WORDS: &[&str] = &[
    "refactor",
    "the",
    "function",
    "returns",
    "a",
    "result",
    "when",
    "parsing",
    "config",
    "values",
    "from",
    "environment",
    "and",
    "database",
    "connection",
    "handler",
    "async",
    "await",
    "error",
    "struct",
    "impl",
    "trait",
    "module",
    "tests",
    "pass",
    "build",
    "release",
    "deploy",
    "server",
    "client",
    "request",
    "response",
    "json",
    "field",
    "vector",
    "string",
    "index",
    "cache",
    "token",
];

fn text(seed: &mut u64, n: usize) -> String {
    let mut s = String::with_capacity(n + 16);
    while s.len() < n {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 7;
        *seed ^= *seed << 17;
        s.push_str(WORDS[(*seed % WORDS.len() as u64) as usize]);
        s.push(if (*seed).is_multiple_of(11) {
            '\n'
        } else {
            ' '
        });
    }
    s
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let total_mb: u64 = args.get(1).and_then(|a| a.parse().ok()).unwrap_or(100);
    let files: u64 = args
        .get(2)
        .and_then(|a| a.parse().ok())
        .unwrap_or((total_mb / 4).clamp(1, 2000));
    let threads: usize = args.get(3).and_then(|a| a.parse().ok()).unwrap_or(0);
    let dir = tempfile::tempdir().unwrap();
    let proj = dir
        .path()
        .join("claude")
        .join("projects")
        .join("C--bench-project");
    std::fs::create_dir_all(&proj).unwrap();
    let per_file = total_mb * 1024 * 1024 / files;
    let secrets = [
        canary::github_token(),
        canary::aws_access_key_id(),
        canary::openai_key(),
        format!("DB_PASSWORD={}", canary::password()),
    ];
    let t0 = Instant::now();
    let mut seed = 0x5eed_u64;
    let mut planted = 0u64;
    let mut written = 0u64;
    for f in 0..files {
        let path = proj.join(format!("{:08x}-0000-4000-8000-{:012x}.jsonl", f, f));
        let mut w = BufWriter::new(std::fs::File::create(&path).unwrap());
        let mut size = 0u64;
        let mut line = 0u64;
        while size < per_file {
            line += 1;
            let mut body = text(
                &mut seed,
                if line.is_multiple_of(5) {
                    24_000
                } else {
                    1_200
                },
            );
            if (written + size) / (400 * 1024) > planted {
                planted += 1;
                body.push_str(&format!(" {} ", secrets[(planted % 4) as usize]));
            }
            let rec = match line % 4 {
                0 => {
                    serde_json::json!({"type":"user","sessionId":"bench","cwd":"C:\\bench","timestamp":"2026-11-20T10:00:00Z","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t","content":body}]}})
                }
                1 => {
                    serde_json::json!({"type":"user","sessionId":"bench","cwd":"C:\\bench","timestamp":"2026-11-20T10:00:00Z","message":{"role":"user","content":body}})
                }
                2 => {
                    serde_json::json!({"type":"assistant","sessionId":"bench","timestamp":"2026-11-20T10:00:00Z","message":{"role":"assistant","content":[{"type":"text","text":body},{"type":"tool_use","id":"t","name":"Bash","input":{"command":"cargo test --workspace"}}]}})
                }
                _ => {
                    serde_json::json!({"type":"assistant","sessionId":"bench","timestamp":"2026-11-20T10:00:00Z","message":{"role":"assistant","content":[{"type":"thinking","thinking":body,"signature":"c2lnbmF0dXJl"}]}})
                }
            };
            let s = rec.to_string();
            w.write_all(s.as_bytes()).unwrap();
            w.write_all(b"\n").unwrap();
            size += s.len() as u64 + 1;
        }
        written += size;
    }
    let gen_s = t0.elapsed().as_secs_f64();
    let req = ScanRequest {
        roots: Some(vec![AgentRoot {
            agent: Agent::ClaudeCode,
            path: dir.path().join("claude"),
            origin: "bench".into(),
        }]),
        threads,
        ..Default::default()
    };
    let rules = Arc::new(RuleSet::builtin().unwrap());
    let key = FingerprintKey::from_bytes([1; 32]);
    let t1 = Instant::now();
    let r = scan::run(
        &req,
        rules,
        &key,
        &Default::default(),
        &|_| {},
        &AtomicBool::new(false),
    );
    let secs = t1.elapsed().as_secs_f64();
    let mb = r.bytes_scanned as f64 / 1_048_576.0;
    println!(
        "dataset      : {:.1} MB in {} files ({} records), generated in {:.1}s",
        written as f64 / 1_048_576.0,
        r.files_scanned,
        r.records,
        gen_s
    );
    println!("planted      : {planted} secrets");
    println!(
        "findings     : {} ({} unique), issues: {}",
        r.findings.len(),
        r.summary.unique_fingerprints,
        r.issues.len()
    );
    println!("scan time    : {secs:.2}s");
    println!("throughput   : {:.1} MB/s", mb / secs);
    println!(
        "threads      : {}",
        if threads == 0 {
            "auto (max 8)".to_string()
        } else {
            threads.to_string()
        }
    );
    assert!(
        r.findings.len() as u64 >= planted,
        "every planted secret must be found"
    );
}
