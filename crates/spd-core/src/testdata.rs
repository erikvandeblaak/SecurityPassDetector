//! Synthetic test data: canary credentials and fake agent homes.
//!
//! Every value is generated at runtime from a fixed seed and the token prefixes are assembled from
//! parts, so no credential-shaped literal exists in the source tree (which keeps the public
//! repository clean for push-protection and secret scanners). None of these values is real.
//! They are used by unit tests, the self-audit (canary leak checks) and `spd demo`.

use std::fs;
use std::io;
use std::path::Path;

const ALNUM: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const UPPER_ALNUM: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const HEX: &[u8] = b"0123456789abcdef";
const B64: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BECH32: &[u8] = b"QPZRY9X8GF2TVDW0S3JN54KHCE6MUA7L";

/// Deterministic pseudo-random characters (xorshift; not cryptographic, on purpose).
fn rnd(seed: u64, n: usize, alphabet: &[u8]) -> String {
    let mut x = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1;
    (0..n)
        .map(|_| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            alphabet[(x % alphabet.len() as u64) as usize] as char
        })
        .collect()
}

/// Join prefix parts (avoids contiguous token prefixes in source).
fn p(parts: &[&str]) -> String {
    parts.concat()
}

pub mod canary {
    use super::*;

    /// Marker contained in synthetic passwords so leak checks can find them.
    pub const PASSWORD_MARKER: &str = "Kx9vQ2mL7pTzW4";

    pub fn password() -> String {
        PASSWORD_MARKER.to_string()
    }
    pub fn github_token() -> String {
        p(&["gh", "p_"]) + &rnd(1, 36, ALNUM)
    }
    pub fn aws_access_key_id() -> String {
        p(&["AK", "IA"]) + &rnd(2, 16, UPPER_ALNUM)
    }
    pub fn aws_secret_access_key() -> String {
        rnd(3, 40, B64)
    }
    pub fn anthropic_key() -> String {
        p(&["sk-", "ant-", "api03-"]) + &rnd(4, 95, ALNUM)
    }
    pub fn openai_key() -> String {
        p(&["sk-", "proj-"]) + &rnd(5, 48, ALNUM)
    }
    pub fn stripe_key() -> String {
        p(&["sk", "_live_"]) + &rnd(6, 24, ALNUM)
    }
    pub fn slack_token() -> String {
        p(&["xo", "xb-"]) + &rnd(7, 24, ALNUM)
    }
    pub fn private_key() -> String {
        let body: Vec<String> = (0..6).map(|i| rnd(100 + i, 64, B64)).collect();
        format!(
            "-----BEGIN {k}-----\n{}\n-----END {k}-----",
            body.join("\n"),
            k = p(&["OPENSSH ", "PRIVATE ", "KEY"])
        )
    }
    pub fn jwt() -> String {
        // {"alg":"HS256","typ":"JWT"} . {"sub":"spd-canary","iat":1}
        format!(
            "{}.{}.{}",
            p(&["eyJhbGciOiJIUzI1NiIs", "InR5cCI6IkpXVCJ9"]),
            p(&["eyJzdWIiOiJzcGQtY2Fu", "YXJ5IiwiaWF0IjoxfQ"]),
            rnd(8, 43, ALNUM)
        )
    }

    /// (rule id, synthetic value) for every provider-format rule.
    pub fn provider_tokens() -> Vec<(&'static str, String)> {
        vec![
            ("anthropic-api-key", anthropic_key()),
            ("openai-api-key", openai_key()),
            ("google-api-key", p(&["AI", "za"]) + &rnd(10, 35, ALNUM)),
            ("huggingface-token", p(&["hf", "_"]) + &rnd(11, 34, ALNUM)),
            ("nvidia-api-key", p(&["nv", "api-"]) + &rnd(12, 64, ALNUM)),
            ("groq-api-key", p(&["gs", "k_"]) + &rnd(13, 52, ALNUM)),
            ("replicate-api-token", p(&["r8", "_"]) + &rnd(14, 37, ALNUM)),
            (
                "perplexity-api-key",
                p(&["pp", "lx-"]) + &rnd(15, 48, ALNUM),
            ),
            ("xai-api-key", p(&["xa", "i-"]) + &rnd(16, 80, ALNUM)),
            ("stripe-secret-key", stripe_key()),
            ("slack-token", slack_token()),
            (
                "sendgrid-api-key",
                p(&["S", "G."]) + &rnd(17, 22, ALNUM) + "." + &rnd(18, 43, ALNUM),
            ),
            ("shopify-token", p(&["shp", "at_"]) + &rnd(19, 32, HEX)),
            (
                "postman-api-key",
                p(&["PM", "AK-"]) + &rnd(20, 24, HEX) + "-" + &rnd(21, 34, HEX),
            ),
            (
                "atlassian-api-token",
                p(&["ATA", "TT3"]) + &rnd(22, 180, ALNUM),
            ),
            ("sentry-token", p(&["sntr", "ys_"]) + &rnd(23, 60, ALNUM)),
            ("aws-access-key-id", aws_access_key_id()),
            (
                "gcp-oauth-client-secret",
                p(&["GOC", "SPX-"]) + &rnd(24, 28, ALNUM),
            ),
            (
                "digitalocean-token",
                p(&["do", "p_v1_"]) + &rnd(25, 64, HEX),
            ),
            ("github-token", github_token()),
            ("gitlab-token", p(&["gl", "pat-"]) + &rnd(26, 20, ALNUM)),
            ("npm-token", p(&["np", "m_"]) + &rnd(27, 36, ALNUM)),
            (
                "pypi-token",
                p(&["pypi-", "AgEIcHlwaS5vcmc"]) + &rnd(28, 60, ALNUM),
            ),
            (
                "dockerhub-token",
                p(&["dckr", "_pat_"]) + &rnd(29, 27, ALNUM),
            ),
            (
                "rubygems-api-key",
                p(&["rubygems", "_"]) + &rnd(30, 48, HEX),
            ),
            (
                "age-secret-key",
                p(&["AGE-SECRET", "-KEY-1"]) + &rnd(31, 58, BECH32),
            ),
            ("jwt", jwt()),
            (
                "telegram-bot-token",
                "123456789:".to_string() + "AA" + &rnd(32, 33, ALNUM),
            ),
            (
                "azure-client-secret",
                "Ab38Q~".to_string() + &rnd(33, 32, ALNUM),
            ),
        ]
    }

    /// Every canary value (used by leak checks: none of these may appear unmasked in output).
    pub fn all_values() -> Vec<String> {
        let mut v: Vec<String> = provider_tokens().into_iter().map(|(_, t)| t).collect();
        v.push(password());
        v.push(aws_secret_access_key());
        v.push(private_key());
        v
    }

    /// Distinctive substrings of the canaries (a leak of any of these is a failure).
    pub fn leak_needles() -> Vec<String> {
        let mut v: Vec<String> = all_values()
            .into_iter()
            .filter(|t| !t.starts_with("-----BEGIN"))
            .map(|t| {
                // the middle third of each token: never part of a masked representation
                let c: Vec<char> = t.chars().collect();
                let a = c.len() / 3;
                c[a..a + (c.len() / 3).max(6).min(c.len() - a)]
                    .iter()
                    .collect()
            })
            .collect();
        // a line of private key body
        v.push(rnd(102, 64, B64));
        v
    }
}

fn write(path: &Path, content: &str) -> io::Result<()> {
    if let Some(d) = path.parent() {
        fs::create_dir_all(d)?;
    }
    fs::write(path, content)
}

fn jsonl(lines: &[serde_json::Value]) -> String {
    let mut s = String::new();
    for l in lines {
        s.push_str(&l.to_string());
        s.push('\n');
    }
    s
}

/// Create a synthetic Claude Code config dir (as `CLAUDE_CONFIG_DIR`) under `root`.
pub fn write_claude_home(root: &Path) -> io::Result<()> {
    use serde_json::json;
    let pw = canary::password();
    let gh = canary::github_token();
    let aws = canary::aws_access_key_id();
    let aws_secret = canary::aws_secret_access_key();
    let key = canary::private_key();
    let ant = canary::anthropic_key();
    let sess = "0d7c1a52-6f0e-4c1e-9d5b-1a2b3c4d5e6f";
    let cwd = "C:\\Work\\demo-shop";
    let base = |t: &str, uuid: &str| {
        json!({"parentUuid": null, "isSidechain": false, "userType": "external", "cwd": cwd,
               "sessionId": sess, "version": "2.1.0", "gitBranch": "main", "type": t,
               "uuid": uuid, "timestamp": "2026-11-20T09:15:00.000Z"})
    };
    let mut l1 = base("user", "u1");
    l1["message"] =
        json!({"role": "user", "content": format!("Connect to the db, password is {pw}")});
    let mut l2 = base("assistant", "a1");
    l2["message"] = json!({"role": "assistant", "content": [
        {"type": "text", "text": "Let me read the .env file."},
        {"type": "tool_use", "id": "toolu_01", "name": "Read", "input": {"file_path": "C:\\Work\\demo-shop\\.env"}}
    ]});
    let env_file = format!(
        "APP_ENV=production\nDB_PASSWORD={pw}\nAWS_ACCESS_KEY_ID={aws}\nAWS_SECRET_ACCESS_KEY={aws_secret}\nGITHUB_TOKEN={gh}\n"
    );
    let mut l3 = base("user", "u2");
    l3["message"] = json!({"role": "user", "content": [
        {"type": "tool_result", "tool_use_id": "toolu_01", "content": env_file}
    ]});
    l3["toolUseResult"] = json!({"type": "text", "file": {"filePath": "C:\\Work\\demo-shop\\.env", "content": env_file}});
    let mut l4 = base("assistant", "a2");
    l4["message"] = json!({"role": "assistant", "content": [
        {"type": "thinking", "thinking": "The user wants a deploy key.", "signature": "EqoBCkgIARABGAIiQL0ZjYmFzZTY0c2lnbmF0dXJlYmxvYg=="},
        {"type": "tool_use", "id": "toolu_02", "name": "Bash", "input": {"command": format!("curl -H 'Authorization: token {gh}' https://api.github.com/user")}},
        {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="}}
    ]});
    // Personal data (public test values: ISO example IBAN, test BSN, reserved example.org domain).
    let mut l4b = base("user", "u3");
    l4b["message"] = json!({"role": "user", "content": "Mail de offerte naar jan.jansen@example.org (tel 06-12345678). Factuur op IBAN NL91ABNA0417164300, BSN 111222333 staat in het dossier."});
    let mut l5 = base("summary", "s1");
    l5["summary"] = json!("Configured deployment");
    let transcript = jsonl(&[l1, l2, l3, l4, l4b, l5]);
    // Last line is partially written (no newline, truncated JSON), as when Claude Code is still writing.
    let partial = format!(
        "{{\"type\":\"user\",\"message\":{{\"role\":\"user\",\"content\":\"also use {ant} for the"
    );
    let proj = root.join("projects").join("C--Work-demo-shop");
    write(
        &proj.join(format!("{sess}.jsonl")),
        &(transcript + &partial),
    )?;
    // Subagent transcript with a private key in tool output.
    let mut s1 = base("user", "sa1");
    s1["isSidechain"] = json!(true);
    s1["message"] = json!({"role": "user", "content": [
        {"type": "tool_result", "tool_use_id": "toolu_09", "content": [{"type": "text", "text": key}]}
    ]});
    write(
        &proj.join(sess).join("subagents").join("agent-a1b2c3.jsonl"),
        &jsonl(&[s1]),
    )?;
    // Prompt history, paste cache, file history, shell snapshot.
    write(
        &root.join("history.jsonl"),
        &jsonl(&[
            json!({"display": "fix the login bug", "pastedContents": {}, "timestamp": 1763630000000u64, "project": cwd}),
            json!({"display": "[Pasted text #1]", "pastedContents": {"1": {"id": 1, "type": "text", "content": format!("export ANTHROPIC_API_KEY={ant}")}}, "timestamp": 1763630100000u64, "project": cwd}),
        ]),
    )?;
    write(
        &root.join("paste-cache").join("a1b2c3d4.txt"),
        &format!("mysql -uroot -p{pw} shop_production\n"),
    )?;
    write(
        &root.join("file-history").join(sess).join("3f2a9c@v1"),
        &format!("<?php\nreturn [\n    'password' => '{pw}',\n];\n"),
    )?;
    write(
        &root.join("shell-snapshots").join("snapshot-bash-1.sh"),
        "alias ll='ls -la'\nexport EDITOR=vim\n",
    )?;
    // Never scanned: the agent's own credential store.
    write(
        &root.join(".credentials.json"),
        &format!(
            "{{\"claudeAiOauth\":{{\"accessToken\":\"{}\"}}}}",
            canary::slack_token()
        ),
    )?;
    // A placeholder-only project (must produce no findings).
    let mut c1 = base("user", "c1");
    c1["cwd"] = json!("C:\\Work\\clean-project");
    c1["message"] = json!({"role": "user", "content": "Set API_KEY=${API_KEY} and PASSWORD=changeme in the template"});
    write(
        &root
            .join("projects")
            .join("C--Work-clean-project")
            .join("11111111-2222-4333-8444-555555555555.jsonl"),
        &jsonl(&[c1]),
    )?;
    Ok(())
}

/// Create a synthetic Codex home (as `CODEX_HOME`) under `root`.
pub fn write_codex_home(root: &Path) -> io::Result<()> {
    use serde_json::json;
    let pw = canary::password();
    let oai = canary::openai_key();
    let stripe = canary::stripe_key();
    let jwt = canary::jwt();
    let id = "019a2b3c-4d5e-7f60-8a9b-0c1d2e3f4a5b";
    let lines = [
        json!({"timestamp": "2026-11-21T10:00:00.000Z", "type": "session_meta", "payload": {"id": id, "timestamp": "2026-11-21T10:00:00.000Z", "cwd": "/home/dev/payments-api", "originator": "codex_cli_rs", "cli_version": "0.60.0", "instructions": null}}),
        json!({"timestamp": "2026-11-21T10:00:01.000Z", "type": "response_item", "payload": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": format!("Use OPENAI_API_KEY={oai} to call the model")}]}}),
        json!({"timestamp": "2026-11-21T10:00:02.000Z", "type": "response_item", "payload": {"type": "reasoning", "summary": [], "encrypted_content": "gAAAAABpZ2VuY3J5cHRlZGNvbnRlbnRibG9iZm9ydGVzdGluZ29ubHk="}}),
        json!({"timestamp": "2026-11-21T10:00:03.000Z", "type": "response_item", "payload": {"type": "function_call", "name": "shell", "arguments": json!({"command": ["bash", "-lc", "cat config/stripe.yml"], "workdir": "/home/dev/payments-api"}).to_string(), "call_id": "call_01"}}),
        json!({"timestamp": "2026-11-21T10:00:04.000Z", "type": "response_item", "payload": {"type": "function_call_output", "call_id": "call_01", "output": json!({"output": format!("production:\n  secret_key: {stripe}\n  db_url: postgres://payments:{pw}@db.payments.internal:5432/payments\n"), "metadata": {"exit_code": 0}}).to_string()}}),
        json!({"timestamp": "2026-11-21T10:00:05.000Z", "type": "event_msg", "payload": {"type": "agent_message", "message": format!("Use the header Authorization: Bearer {jwt}")}}),
    ];
    let day = root.join("sessions").join("2026").join("11").join("21");
    write(
        &day.join(format!("rollout-2026-11-21T10-00-00-{id}.jsonl")),
        &jsonl(&lines),
    )?;
    write(
        &root.join("history.jsonl"),
        &jsonl(&[
            json!({"session_id": id, "ts": 1763719200u64, "text": format!("deploy with --password={pw}")}),
        ]),
    )?;
    // Never scanned: Codex login store.
    write(
        &root.join("auth.json"),
        &format!("{{\"OPENAI_API_KEY\":\"{}\"}}", canary::openai_key()),
    )?;
    Ok(())
}

/// Write a zstd-compressed rollout (older Codex sessions) using ruzstd's encoder.
pub fn write_compressed_rollout(root: &Path) -> io::Result<()> {
    use serde_json::json;
    let gh = canary::github_token();
    let content = jsonl(&[
        json!({"timestamp": "2026-11-01T08:00:00.000Z", "type": "session_meta", "payload": {"id": "019a0000-0000-7000-8000-000000000001", "cwd": "/home/dev/infra"}}),
        json!({"timestamp": "2026-11-01T08:00:01.000Z", "type": "response_item", "payload": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": format!("push with GH_TOKEN={gh}")}]}}),
    ]);
    let compressed = ruzstd::encoding::compress_to_vec(
        content.as_bytes(),
        ruzstd::encoding::CompressionLevel::Fastest,
    );
    let p = root
        .join("archived_sessions")
        .join("rollout-2026-11-01T08-00-00-019a0000-0000-7000-8000-000000000001.jsonl.zst");
    if let Some(d) = p.parent() {
        fs::create_dir_all(d)?;
    }
    fs::write(p, compressed)
}
