//! Scanning one file: streaming, bounded, read-only.
//!
//! * JSONL: line by line. Each record is tokenized; every string leaf is scanned with its origin
//!   (user / assistant / tool call / tool result / system). Nested JSON inside strings (Codex
//!   `arguments`, tool output) is decoded up to a fixed depth. Invalid records fall back to
//!   plain-text scanning, so nothing is silently skipped.
//! * Plain text / JSON documents: bounded chunks with overlap.
//! * Binary (SQLite): printable strings are extracted (Deep Scan only).
//! * `.zst` files are decompressed on the fly.

use crate::detect::{Detector, RawMatch};
use crate::fingerprint::FingerprintKey;
use crate::jsonscan::{self, TokKind, Token};
use crate::mask;
use crate::model::*;
use crate::sources::{FileJob, is_zst};
use std::collections::HashMap;
use std::fs::File;
use std::io::{self, BufRead, BufReader, Read};
use std::sync::atomic::{AtomicBool, Ordering};

/// Resource limits for one file.
#[derive(Debug, Clone)]
pub struct Limits {
    /// A JSONL record longer than this is scanned as plain-text chunks.
    pub max_record_bytes: usize,
    /// Chunk size for plain text.
    pub chunk_bytes: usize,
    /// Overlap between chunks (multi-line secrets such as PEM keys).
    pub overlap_bytes: usize,
    /// Files larger than this are skipped (0 = no limit).
    pub max_file_bytes: u64,
    /// Strings longer than this are scanned in chunks instead of as one unit.
    pub max_string_bytes: usize,
    /// Nested-JSON decoding depth.
    pub max_nested_json: usize,
    /// Maximum findings per file (protects against pathological inputs).
    pub max_findings_per_file: usize,
    /// Compressed files may expand at most this many times their size (min 64 MiB) ...
    pub max_decompression_ratio: u64,
    /// ... and never beyond this many bytes.
    pub max_decompressed_bytes: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Limits {
            max_record_bytes: 64 * 1024 * 1024,
            chunk_bytes: 4 * 1024 * 1024,
            overlap_bytes: 64 * 1024,
            max_file_bytes: 0,
            max_string_bytes: 16 * 1024 * 1024,
            max_nested_json: 2,
            max_findings_per_file: 20_000,
            max_decompression_ratio: 200,
            max_decompressed_bytes: 8 * 1024 * 1024 * 1024,
        }
    }
}

#[derive(Debug, Default)]
pub struct FileResult {
    pub findings: Vec<Finding>,
    pub issues: Vec<ScanIssue>,
    pub records: u64,
    pub bytes: u64,
    /// Strings skipped on purpose (images, signatures, encrypted reasoning).
    pub skipped_blobs: u64,
    pub truncated: bool,
    /// Raw byte spans (start, end, category) of every finding in the (decompressed) file, used by
    /// the redaction engine. Never serialized.
    pub spans: Vec<(u64, u64, String)>,
}

/// Per-file metadata carried across records.
struct State<'a> {
    job: &'a FileJob,
    path: String,
    compressed: bool,
    session: Option<String>,
    project: Option<String>,
    mtime: Option<String>,
    det: &'a Detector,
    key: &'a FingerprintKey,
    limits: &'a Limits,
    out: FileResult,
}

/// Session id from the file name (Claude: `<uuid>.jsonl`, Codex: `rollout-...-<uuid>.jsonl`).
fn session_from_name(job: &FileJob) -> Option<String> {
    let name = job.path.file_name()?.to_str()?;
    let stem = name.split(".jsonl").next()?;
    if stem.len() >= 36 {
        let tail = &stem[stem.len() - 36..];
        if tail.chars().all(|c| c.is_ascii_hexdigit() || c == '-') && tail.matches('-').count() == 4
        {
            return Some(tail.to_string());
        }
    }
    None
}

pub fn scan_file(
    job: &FileJob,
    det: &Detector,
    key: &FingerprintKey,
    limits: &Limits,
    cancel: &AtomicBool,
) -> FileResult {
    let mut st = State {
        job,
        path: job.path.display().to_string(),
        compressed: is_zst(&job.path),
        session: session_from_name(job),
        project: None,
        mtime: job.modified.map(crate::time::iso_from_system),
        det,
        key,
        limits,
        out: FileResult::default(),
    };
    if limits.max_file_bytes > 0 && job.size > limits.max_file_bytes {
        st.issue(
            None,
            IssueKind::Skipped,
            format!("file larger than limit ({} bytes)", job.size),
        );
        return st.out;
    }
    let file = match File::open(&job.path) {
        Ok(f) => f,
        Err(e) => {
            st.issue(
                None,
                IssueKind::Unreadable,
                format!("cannot open: {}", e.kind()),
            );
            return st.out;
        }
    };
    let reader: Box<dyn Read> = if st.compressed {
        match decompressor(file, job.size, limits) {
            Ok(d) => d,
            Err(e) => {
                st.issue(None, IssueKind::Decompression, format!("zstd: {e}"));
                return st.out;
            }
        }
    } else {
        Box::new(file)
    };
    let reader = BufReader::with_capacity(256 * 1024, reader);
    let res = match job.kind {
        FileKind::ClaudeTranscript
        | FileKind::ClaudePromptHistory
        | FileKind::CodexRollout
        | FileKind::CodexPromptHistory
        | FileKind::GenericJsonl => scan_jsonl(&mut st, reader, cancel),
        FileKind::Json => scan_json_document(&mut st, reader, cancel),
        FileKind::PlainText => scan_text_stream(&mut st, reader, 1, 0, Origin::Unknown, cancel),
        FileKind::Binary => scan_binary(&mut st, reader, cancel),
    };
    if let Err(e) = res {
        let kind = if st.compressed {
            IssueKind::Decompression
        } else {
            IssueKind::Unreadable
        };
        st.issue(None, kind, format!("read error: {}", e.kind()));
    }
    st.out
}

/// Reader that fails once more than `left` bytes were produced (decompression-bomb guard).
pub struct Bounded<R> {
    inner: R,
    left: u64,
}

impl<R: Read> Read for Bounded<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.left == 0 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "decompressed size exceeds the safety limit (possible decompression bomb)",
            ));
        }
        let max = buf.len().min(self.left.min(usize::MAX as u64) as usize);
        let n = self.inner.read(&mut buf[..max])?;
        self.left -= n as u64;
        Ok(n)
    }
}

/// Streaming zstd decoder with an output bound of `max(64 MiB, ratio × compressed size)`,
/// capped at `limits.max_decompressed_bytes`.
pub fn decompressor(
    file: File,
    compressed_size: u64,
    limits: &Limits,
) -> io::Result<Box<dyn Read>> {
    let d = ruzstd::decoding::StreamingDecoder::new(BufReader::new(file))
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;
    let bound = compressed_size
        .saturating_mul(limits.max_decompression_ratio)
        .max(64 * 1024 * 1024)
        .min(limits.max_decompressed_bytes);
    Ok(Box::new(Bounded {
        inner: d,
        left: bound,
    }))
}

/// Default origin for plain-text files in an area.
fn text_origin(area: &str) -> Origin {
    match area {
        "claude.paste-cache" => Origin::UserInput,
        "claude.file-history" => Origin::FileSnapshot,
        "claude.shell" | "claude.session-env" | "claude.settings" | "claude.backups"
        | "codex.config" => Origin::System,
        "claude.plans" | "claude.tasks" | "claude.todos" => Origin::AssistantOutput,
        "claude.projects" => Origin::ToolResult, // spilled tool-results/, memory files
        _ => Origin::Unknown,
    }
}

impl State<'_> {
    fn issue(&mut self, line: Option<u64>, kind: IssueKind, message: String) {
        // Bound the number of issues per file.
        if self.out.issues.len() < 200 {
            self.out.issues.push(ScanIssue {
                path: self.path.clone(),
                line,
                kind,
                message,
            });
        }
    }

    /// Record findings for matches in `text`; `locate` maps a byte offset in `text` to
    /// (line, column, byte offset in file).
    fn record(
        &mut self,
        text: &str,
        matches: Vec<RawMatch>,
        origin: Origin,
        json_path: Option<&str>,
        timestamp: Option<&str>,
        locate: &dyn Fn(usize) -> (u64, u64, u64),
    ) {
        for m in matches {
            if self.out.findings.len() >= self.limits.max_findings_per_file {
                if !self.out.truncated {
                    self.out.truncated = true;
                    self.issue(
                        None,
                        IssueKind::Oversized,
                        "too many findings in one file; remaining findings not recorded".into(),
                    );
                }
                return;
            }
            let rule = self.det.rules().get(m.rule);
            let value = &text[m.start..m.end];
            // For label masks pass the whole match context start so PEM headers are recognized.
            let masked = mask::mask(rule, value);
            let fingerprint = self.key.fingerprint(value.trim());
            let (line, column, byte_offset) = locate(m.start);
            let (_, _, byte_end) = locate(m.end);
            self.out.spans.push((
                byte_offset,
                byte_end.max(byte_offset),
                rule.category.clone(),
            ));
            let id = self.key.keyed_id(&[
                &fingerprint,
                &self.path,
                &line.to_string(),
                &column.to_string(),
                &rule.id,
            ]);
            let mut notes: Vec<String> = m.notes.iter().map(|s| s.to_string()).collect();
            if self.compressed {
                notes.push(
                    "file is zstd-compressed: line/column refer to the decompressed content".into(),
                );
            }
            let ts = timestamp
                .and_then(crate::time::sanitize_iso)
                .or_else(|| self.mtime.clone());
            self.out.findings.push(Finding {
                id,
                rule_id: rule.id.clone(),
                rule_name: rule.name.clone(),
                category: rule.category.clone(),
                severity: rule.severity,
                confidence: m.confidence,
                confidence_level: ConfidenceLevel::from_score(m.confidence),
                fingerprint,
                masked,
                secret_len: value.chars().count(),
                agent: self.job.agent,
                area: self.job.area.clone(),
                location: Location {
                    path: self.path.clone(),
                    line,
                    column,
                    byte_offset,
                    json_path: json_path.map(str::to_string),
                    compressed: self.compressed,
                },
                origin,
                exposure: Exposure::from_origin(origin),
                session_id: self.session.clone(),
                project: self.project.clone(),
                timestamp: ts,
                privacy: rule.privacy,
                remediation: rule.remediation.clone(),
                risk: Risk {
                    score: 0,
                    level: rule.severity,
                    factors: Vec::new(),
                },
                notes,
            });
        }
    }
}

/// Column (1-based, in characters) of `byte` within `line`.
fn column_of(line: &str, byte: usize) -> u64 {
    let mut b = byte.min(line.len());
    while !line.is_char_boundary(b) {
        b -= 1;
    }
    line[..b].chars().count() as u64 + 1
}

enum LineRead {
    Eof,
    Line { newline: bool },
    TooLong,
}

/// Read up to and including `\n`, at most `max` bytes into `buf`.
fn read_line_limited<R: BufRead>(r: &mut R, buf: &mut Vec<u8>, max: usize) -> io::Result<LineRead> {
    buf.clear();
    loop {
        let avail = match r.fill_buf() {
            Ok(a) => a,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(e),
        };
        if avail.is_empty() {
            return Ok(if buf.is_empty() {
                LineRead::Eof
            } else {
                LineRead::Line { newline: false }
            });
        }
        let room = max - buf.len();
        let take = avail.len().min(room);
        if let Some(pos) = memchr(b'\n', &avail[..take]) {
            buf.extend_from_slice(&avail[..pos]);
            r.consume(pos + 1);
            return Ok(LineRead::Line { newline: true });
        }
        buf.extend_from_slice(&avail[..take]);
        r.consume(take);
        if buf.len() >= max {
            return Ok(LineRead::TooLong);
        }
    }
}

fn memchr(needle: u8, hay: &[u8]) -> Option<usize> {
    hay.iter().position(|&b| b == needle)
}

fn scan_jsonl<R: BufRead>(st: &mut State, mut r: R, cancel: &AtomicBool) -> io::Result<()> {
    let mut buf = Vec::new();
    let mut line_no: u64 = 0;
    let mut offset: u64 = 0;
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Ok(());
        }
        let res = read_line_limited(&mut r, &mut buf, st.limits.max_record_bytes)?;
        match res {
            LineRead::Eof => return Ok(()),
            LineRead::TooLong => {
                line_no += 1;
                st.issue(
                    Some(line_no),
                    IssueKind::Oversized,
                    format!(
                        "record larger than {} bytes; scanned as text chunks",
                        st.limits.max_record_bytes
                    ),
                );
                // Scan what we have plus the rest of the line in chunks.
                let first = String::from_utf8_lossy(&buf).into_owned();
                let consumed = scan_long_line(st, &mut r, first, line_no, offset, cancel)?;
                offset += consumed;
                st.out.bytes = offset;
            }
            LineRead::Line { newline } => {
                line_no += 1;
                st.out.records += 1;
                let len = buf.len() as u64 + if newline { 1 } else { 0 };
                let text = String::from_utf8_lossy(&buf);
                let line = text.strip_suffix('\r').unwrap_or(&text);
                if !line.trim().is_empty() {
                    scan_record(st, line, line_no, offset, newline);
                }
                offset += len;
                st.out.bytes = offset;
            }
        }
    }
}

/// Scan an over-long line window by window until its newline. Returns raw bytes consumed
/// (including `first` and the newline).
fn scan_long_line<R: BufRead>(
    st: &mut State,
    r: &mut R,
    first: String,
    line_no: u64,
    line_offset: u64,
    cancel: &AtomicBool,
) -> io::Result<u64> {
    let mut consumed = first.len() as u64;
    let mut carry = String::new();
    let mut piece = first;
    // Position of window[0] within the line.
    let mut win_col: u64 = 0;
    let mut win_byte: u64 = 0;
    let mut buf = Vec::new();
    loop {
        let window = format!("{carry}{piece}");
        let carry_len = carry.len();
        let matches: Vec<RawMatch> = st
            .det
            .scan(&window)
            .into_iter()
            .filter(|m| m.start >= carry_len)
            .collect();
        let (wc, wb) = (win_col, win_byte);
        st.record(&window, matches, Origin::Unknown, None, None, &|b| {
            (
                line_no,
                wc + column_of(&window, b),
                line_offset + wb + b as u64,
            )
        });
        // Keep an overlap tail for secrets crossing the window boundary.
        let keep = st.limits.overlap_bytes.min(window.len());
        let mut cut = window.len() - keep;
        while !window.is_char_boundary(cut) {
            cut += 1;
        }
        win_col += window[..cut].chars().count() as u64;
        win_byte += cut as u64;
        carry = window[cut..].to_string();
        if cancel.load(Ordering::Relaxed) {
            return Ok(consumed);
        }
        match read_line_limited(r, &mut buf, st.limits.chunk_bytes)? {
            LineRead::Eof => return Ok(consumed),
            LineRead::TooLong => {
                consumed += buf.len() as u64;
                piece = String::from_utf8_lossy(&buf).into_owned();
            }
            LineRead::Line { newline } => {
                consumed += buf.len() as u64 + u64::from(newline);
                let tail = String::from_utf8_lossy(&buf);
                let window = format!("{carry}{}", tail.strip_suffix('\r').unwrap_or(&tail));
                let carry_len = carry.len();
                let matches: Vec<RawMatch> = st
                    .det
                    .scan(&window)
                    .into_iter()
                    .filter(|m| m.start >= carry_len)
                    .collect();
                let (wc, wb) = (win_col, win_byte);
                st.record(&window, matches, Origin::Unknown, None, None, &|b| {
                    (
                        line_no,
                        wc + column_of(&window, b),
                        line_offset + wb + b as u64,
                    )
                });
                return Ok(consumed);
            }
        }
    }
}

/// Context values of a record (short scalars at shallow depth), by JSON path.
struct Ctx<'t> {
    map: HashMap<&'t str, String>,
}

impl Ctx<'_> {
    fn get(&self, k: &str) -> Option<&str> {
        self.map.get(k).map(String::as_str)
    }
}

fn build_ctx<'t>(line: &str, toks: &'t [Token]) -> Ctx<'t> {
    let mut map = HashMap::new();
    for t in toks {
        if t.depth > 5 {
            continue;
        }
        let raw = &line[t.raw_start..t.raw_end];
        match t.kind {
            TokKind::Str if raw.len() <= 200 => {
                map.insert(t.path.as_str(), jsonscan::decode(raw).into_owned());
            }
            TokKind::Num | TokKind::Bool(_) => {
                map.insert(t.path.as_str(), raw.to_string());
            }
            _ => {}
        }
    }
    Ctx { map }
}

/// Last key of a JSON path (`a.b[0].c` → `c`, `a.b[3]` → `b`).
fn last_key(path: &str) -> &str {
    let p = path.trim_end_matches(|c: char| c == ']' || c.is_ascii_digit() || c == '[');
    p.rsplit('.').next().unwrap_or(p)
}

/// Prefix of `path` up to and including the first `[n]` after `prefix`, e.g.
/// block_of("message.content[2].content[0].text", "message.content") = "message.content[2]".
fn block_of<'p>(path: &'p str, prefix: &str) -> Option<&'p str> {
    let rest = path.strip_prefix(prefix)?;
    if !rest.starts_with('[') {
        return None;
    }
    let close = rest.find(']')?;
    Some(&path[..prefix.len() + close + 1])
}

const SKIP_KEYS: &[&str] = &[
    "signature",
    "encrypted_content",
    "uuid",
    "parentUuid",
    "leafUuid",
    "sessionId",
    "session_id",
    "requestId",
    "tool_use_id",
    "call_id",
    "media_type",
    "timestamp",
    "gitBranch",
    "version",
    "userType",
    "model",
    "stop_reason",
    "stop_sequence",
    "messageId",
    "agentId",
    "originator",
    "cli_version",
    "id",
    "type",
    "role",
    "cwd",
];

/// Decide the origin of a string at `path`, or `None` to skip it (ids, binary blobs).
fn classify(kind: FileKind, path: &str, value: &str, ctx: &Ctx) -> Option<Origin> {
    let key = last_key(path);
    if SKIP_KEYS.contains(&key) {
        return None;
    }
    if value.starts_with("data:image/") || value.starts_with("data:application/octet-stream") {
        return None;
    }
    // Base64 image payloads: {"type":"base64","media_type":"image/png","data":"..."}
    if key == "data" {
        let parent = &path[..path.len() - 4].trim_end_matches('.');
        let sibling_media = format!("{parent}.media_type");
        if ctx
            .get(&sibling_media)
            .is_some_and(|m| m.starts_with("image/") || m.contains("pdf"))
        {
            return None;
        }
    }
    match kind {
        FileKind::ClaudeTranscript => Some(classify_claude(path, ctx)),
        FileKind::CodexRollout => Some(classify_codex(path, ctx)),
        FileKind::ClaudePromptHistory | FileKind::CodexPromptHistory => Some(Origin::UserInput),
        FileKind::GenericJsonl => {
            // Auto-detect per record.
            if ctx.get("payload.type").is_some() && ctx.get("type").is_some() {
                Some(classify_codex(path, ctx))
            } else if ctx.get("sessionId").is_some() || ctx.get("message.role").is_some() {
                Some(classify_claude(path, ctx))
            } else if ctx.get("display").is_some() || ctx.get("text").is_some() {
                Some(Origin::UserInput)
            } else {
                Some(Origin::Unknown)
            }
        }
        _ => Some(Origin::Unknown),
    }
}

fn classify_claude(path: &str, ctx: &Ctx) -> Origin {
    let rtype = ctx.get("type").unwrap_or("");
    if path.starts_with("toolUseResult") {
        return Origin::ToolResult;
    }
    if let Some(block) = block_of(path, "message.content") {
        let btype = ctx.get(&format!("{block}.type")).unwrap_or("");
        return match btype {
            "tool_result" => Origin::ToolResult,
            "tool_use" | "server_tool_use" => Origin::ToolCall,
            "thinking" | "redacted_thinking" => Origin::AssistantOutput,
            "text" | "" => match rtype {
                "assistant" => Origin::AssistantOutput,
                "user" => Origin::UserInput,
                _ => Origin::Unknown,
            },
            _ if btype.ends_with("_tool_result") => Origin::ToolResult,
            _ => Origin::Unknown,
        };
    }
    match rtype {
        "user" | "attachment" | "queue-operation" => {
            if path.starts_with("message") || path == "content" || path.starts_with("attachment") {
                Origin::UserInput
            } else {
                Origin::System
            }
        }
        "assistant" => Origin::AssistantOutput,
        "summary" | "ai-title" => Origin::AssistantOutput,
        "system" => Origin::System,
        _ => Origin::Unknown,
    }
}

fn classify_codex(path: &str, ctx: &Ctx) -> Origin {
    let rtype = ctx.get("type").unwrap_or("");
    let ptype = ctx.get("payload.type").unwrap_or("");
    match rtype {
        "response_item" => match ptype {
            "message" => match ctx.get("payload.role").unwrap_or("") {
                "user" => Origin::UserInput,
                "assistant" => Origin::AssistantOutput,
                _ => Origin::System,
            },
            "reasoning" | "agent_message" => Origin::AssistantOutput,
            t if t.ends_with("_output") => Origin::ToolResult,
            t if t.ends_with("_call") => Origin::ToolCall,
            _ => Origin::Unknown,
        },
        "event_msg" => match ptype {
            "user_message" => Origin::UserInput,
            "agent_message" | "agent_reasoning" | "agent_reasoning_raw_content" => {
                Origin::AssistantOutput
            }
            t if t.contains("end") || t.contains("output") || t.contains("result") => {
                Origin::ToolResult
            }
            t if t.contains("begin") || t.contains("request") => Origin::ToolCall,
            _ => Origin::System,
        },
        "session_meta" | "turn_context" => Origin::System,
        "compacted" => Origin::AssistantOutput,
        _ => {
            let _ = path;
            Origin::Unknown
        }
    }
}

/// Update session / project / timestamp metadata from a record.
fn update_meta(st: &mut State, kind: FileKind, ctx: &Ctx) {
    let cwd = ctx
        .get("cwd")
        .or_else(|| ctx.get("payload.cwd"))
        .or_else(|| ctx.get("project"));
    if let Some(c) = cwd
        && !c.is_empty()
        && c.len() < 1024
    {
        st.project = Some(c.to_string());
    }
    let sess = match kind {
        FileKind::CodexRollout => {
            if ctx.get("type") == Some("session_meta") {
                ctx.get("payload.id")
            } else {
                None
            }
        }
        _ => ctx.get("sessionId").or_else(|| ctx.get("session_id")),
    };
    if let Some(s) = sess
        && s.len() <= 128
    {
        st.session = Some(s.to_string());
    }
}

fn record_timestamp(ctx: &Ctx) -> Option<String> {
    if let Some(t) = ctx.get("timestamp") {
        if let Some(iso) = crate::time::sanitize_iso(t) {
            return Some(iso);
        }
        if let Ok(n) = t.parse::<f64>() {
            return crate::time::iso_from_number(n);
        }
    }
    ctx.get("ts")
        .and_then(|t| t.parse::<f64>().ok())
        .and_then(crate::time::iso_from_number)
}

fn scan_record(st: &mut State, line: &str, line_no: u64, offset: u64, newline: bool) {
    let toks = match jsonscan::tokenize(line) {
        Ok(t) => t,
        Err(_) => {
            let (kind, msg) = if newline {
                (
                    IssueKind::MalformedRecord,
                    "record is not valid JSON; scanned as plain text",
                )
            } else {
                (
                    IssueKind::PartialRecord,
                    "last record is incomplete (file may still be written); scanned as plain text",
                )
            };
            st.issue(Some(line_no), kind, msg.into());
            let matches = st.det.scan(line);
            st.record(line, matches, Origin::Unknown, None, None, &|b| {
                (line_no, column_of(line, b), offset + b as u64)
            });
            return;
        }
    };
    let ctx = build_ctx(line, &toks);
    let kind = st.job.kind;
    update_meta(st, kind, &ctx);
    let ts = record_timestamp(&ctx);
    for t in &toks {
        if t.kind != TokKind::Str || t.raw_end - t.raw_start < 6 {
            continue;
        }
        let raw = &line[t.raw_start..t.raw_end];
        let decoded = jsonscan::decode(raw);
        let Some(origin) = classify(kind, &t.path, &decoded, &ctx) else {
            st.out.skipped_blobs += 1;
            continue;
        };
        // layer 0: offset in `line` of byte `d` of this string's decoded value
        let map0 = |d: usize| t.raw_start + jsonscan::raw_offset(raw, d);
        scan_string(
            st,
            &decoded,
            &t.path,
            origin,
            ts.as_deref(),
            0,
            &map0,
            line,
            line_no,
            offset,
        );
    }
}

/// Scan a decoded string value, descending into nested JSON when it parses.
#[allow(clippy::too_many_arguments)]
fn scan_string(
    st: &mut State,
    value: &str,
    path: &str,
    origin: Origin,
    ts: Option<&str>,
    depth: usize,
    to_line: &dyn Fn(usize) -> usize,
    line: &str,
    line_no: u64,
    offset: u64,
) {
    let trimmed = value.trim_start();
    if depth < st.limits.max_nested_json
        && (trimmed.starts_with('{') || trimmed.starts_with('['))
        && value.len() <= st.limits.max_string_bytes
        && let Ok(inner) = jsonscan::tokenize(value)
    {
        let mut any = false;
        for t in &inner {
            if t.kind != TokKind::Str || t.raw_end - t.raw_start < 6 {
                continue;
            }
            any = true;
            let raw = &value[t.raw_start..t.raw_end];
            let decoded = jsonscan::decode(raw);
            let k = last_key(&t.path);
            if SKIP_KEYS.contains(&k) && k != "type" && k != "id" {
                continue;
            }
            let sub_path = format!("{path}»{}", t.path);
            let map = |d: usize| to_line(t.raw_start + jsonscan::raw_offset(raw, d));
            scan_string(
                st,
                &decoded,
                &sub_path,
                origin,
                ts,
                depth + 1,
                &map,
                line,
                line_no,
                offset,
            );
        }
        if any || !inner.is_empty() {
            return;
        }
    }
    if value.len() > st.limits.max_string_bytes {
        st.issue(
            Some(line_no),
            IssueKind::Oversized,
            format!(
                "string at {path} larger than {} bytes; scanned in chunks",
                st.limits.max_string_bytes
            ),
        );
        let step = st.limits.chunk_bytes.max(1);
        let ov = st.limits.overlap_bytes.min(step / 2);
        let mut start = 0;
        while start < value.len() {
            let mut end = (start + step).min(value.len());
            while !value.is_char_boundary(end) {
                end += 1;
            }
            let part = &value[start..end];
            let matches: Vec<RawMatch> = st
                .det
                .scan(part)
                .into_iter()
                .filter(|m| start == 0 || m.start >= ov)
                .collect();
            let s0 = start;
            st.record(part, matches, origin, Some(path), ts, &|b| {
                let lb = to_line(s0 + b);
                (line_no, column_of(line, lb), offset + lb as u64)
            });
            if end == value.len() {
                break;
            }
            let mut next = end - ov;
            while !value.is_char_boundary(next) {
                next += 1;
            }
            start = next;
        }
        return;
    }
    let matches = st.det.scan(value);
    if matches.is_empty() {
        return;
    }
    st.record(value, matches, origin, Some(path), ts, &|b| {
        let lb = to_line(b);
        (line_no, column_of(line, lb), offset + lb as u64)
    });
}

/// A JSON document (possibly pretty-printed). Small documents are tokenized as a whole so the
/// JSON path is known; larger or invalid ones are scanned as text.
fn scan_json_document<R: BufRead>(st: &mut State, mut r: R, cancel: &AtomicBool) -> io::Result<()> {
    const MAX_DOC: u64 = 32 * 1024 * 1024;
    let mut buf = Vec::new();
    (&mut r).take(MAX_DOC + 1).read_to_end(&mut buf)?;
    if buf.len() as u64 > MAX_DOC {
        // Too big for a whole-document parse: stream the full content as text.
        let head = std::io::Cursor::new(buf);
        let chained = BufReader::new(head.chain(r));
        return scan_text_stream(st, chained, 1, 0, text_origin(&st.job.area.clone()), cancel);
    }
    let text = String::from_utf8_lossy(&buf).into_owned();
    st.out.bytes = buf.len() as u64;
    st.out.records = 1;
    let origin = text_origin(&st.job.area.clone());
    let line_starts: Vec<usize> = std::iter::once(0)
        .chain(text.match_indices('\n').map(|(i, _)| i + 1))
        .collect();
    let locate = |b: usize| -> (u64, u64, u64) {
        let li = match line_starts.binary_search(&b) {
            Ok(i) => i,
            Err(i) => i - 1,
        };
        let ls = line_starts[li];
        let le = line_starts.get(li + 1).map(|e| e - 1).unwrap_or(text.len());
        let line = &text[ls..le.max(ls)];
        (li as u64 + 1, column_of(line, b - ls), b as u64)
    };
    match jsonscan::tokenize(&text) {
        Ok(toks) => {
            for t in &toks {
                if t.kind != TokKind::Str || t.raw_end - t.raw_start < 6 {
                    continue;
                }
                let raw = &text[t.raw_start..t.raw_end];
                let decoded = jsonscan::decode(raw);
                if SKIP_KEYS.contains(&last_key(&t.path)) && last_key(&t.path) != "id" {
                    continue;
                }
                let matches = st.det.scan(&decoded);
                if matches.is_empty() {
                    continue;
                }
                let rs = t.raw_start;
                st.record(&decoded, matches, origin, Some(&t.path), None, &|d| {
                    locate(rs + jsonscan::raw_offset(raw, d))
                });
            }
        }
        Err(_) => {
            let matches = st.det.scan(&text);
            st.record(&text, matches, origin, None, None, &locate);
        }
    }
    Ok(())
}

/// Plain text in bounded chunks of whole lines with overlap.
fn scan_text_stream<R: BufRead>(
    st: &mut State,
    mut r: R,
    first_line: u64,
    first_offset: u64,
    default_origin: Origin,
    cancel: &AtomicBool,
) -> io::Result<()> {
    let origin = if default_origin == Origin::Unknown {
        text_origin(&st.job.area.clone())
    } else {
        default_origin
    };
    let mut carry = String::new();
    let mut carry_line = first_line; // line number of the first line in `carry`
    let mut carry_offset = first_offset;
    let mut offset = first_offset;
    let mut buf = Vec::new();
    let mut eof = false;
    while !eof {
        if cancel.load(Ordering::Relaxed) {
            return Ok(());
        }
        let mut chunk = String::new();
        // Read whole lines until the chunk is big enough.
        while chunk.len() < st.limits.chunk_bytes {
            match read_line_limited(&mut r, &mut buf, st.limits.chunk_bytes)? {
                LineRead::Eof => {
                    eof = true;
                    break;
                }
                LineRead::Line { newline } => {
                    chunk.push_str(&String::from_utf8_lossy(&buf));
                    if newline {
                        chunk.push('\n');
                    }
                    st.out.records += 1;
                }
                LineRead::TooLong => {
                    chunk.push_str(&String::from_utf8_lossy(&buf));
                    break;
                }
            }
        }
        if chunk.is_empty() && carry.is_empty() {
            break;
        }
        let text = format!("{carry}{chunk}");
        let carry_len = carry.len();
        let matches: Vec<RawMatch> = st
            .det
            .scan(&text)
            .into_iter()
            .filter(|m| m.start >= carry_len)
            .collect();
        let starts: Vec<usize> = std::iter::once(0)
            .chain(text.match_indices('\n').map(|(i, _)| i + 1))
            .collect();
        let base_line = carry_line;
        let base_off = carry_offset;
        st.record(&text, matches, origin, None, None, &|b| {
            let li = match starts.binary_search(&b) {
                Ok(i) => i,
                Err(i) => i - 1,
            };
            let ls = starts[li];
            let le = starts.get(li + 1).map(|e| e - 1).unwrap_or(text.len());
            (
                base_line + li as u64,
                column_of(&text[ls..le.max(ls)], b - ls),
                base_off + b as u64,
            )
        });
        offset += chunk.len() as u64;
        st.out.bytes = offset - first_offset;
        // Carry the last lines (up to overlap_bytes) into the next chunk.
        let keep_from = if text.len() > st.limits.overlap_bytes {
            let mut cut = text.len() - st.limits.overlap_bytes;
            while !text.is_char_boundary(cut) {
                cut += 1;
            }
            // align to the next line start when possible
            match text[cut..].find('\n') {
                Some(nl) if cut + nl + 1 < text.len() => cut + nl + 1,
                _ => cut,
            }
        } else {
            0
        };
        let new_carry = text[keep_from..].to_string();
        carry_line = base_line + text[..keep_from].matches('\n').count() as u64;
        carry_offset = base_off + keep_from as u64;
        carry = new_carry;
    }
    Ok(())
}

/// Extract printable strings (>= 8 chars) from a binary file and scan them.
fn scan_binary<R: BufRead>(st: &mut State, mut r: R, cancel: &AtomicBool) -> io::Result<()> {
    let mut buf = vec![0u8; 1024 * 1024];
    let mut offset: u64 = 0;
    let mut run: Vec<u8> = Vec::new();
    let mut run_start: u64 = 0;
    let mut text = String::new();
    let mut pieces: Vec<(usize, u64)> = Vec::new(); // (offset in text, offset in file)
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Ok(());
        }
        let n = r.read(&mut buf)?;
        let done = n == 0;
        for (i, &b) in buf[..n].iter().enumerate() {
            let printable = b == b'\t' || (0x20..0x7f).contains(&b) || b >= 0x80;
            if printable {
                if run.is_empty() {
                    run_start = offset + i as u64;
                }
                run.push(b);
            } else {
                flush_run(&mut run, run_start, &mut text, &mut pieces);
            }
        }
        offset += n as u64;
        if done {
            flush_run(&mut run, run_start, &mut text, &mut pieces);
        }
        if text.len() >= st.limits.chunk_bytes || (done && !text.is_empty()) {
            let matches = st.det.scan(&text);
            let pcs = pieces.clone();
            st.record(&text, matches, Origin::Unknown, None, None, &|b| {
                let idx = match pcs.binary_search_by_key(&b, |p| p.0) {
                    Ok(i) => i,
                    Err(i) => i.saturating_sub(1),
                };
                let (tpos, fpos) = pcs.get(idx).copied().unwrap_or((0, 0));
                (0, 0, fpos + (b - tpos) as u64)
            });
            text.clear();
            pieces.clear();
        }
        if done {
            break;
        }
    }
    st.out.bytes = offset;
    Ok(())
}

fn flush_run(run: &mut Vec<u8>, start: u64, text: &mut String, pieces: &mut Vec<(usize, u64)>) {
    if run.len() >= 8
        && let Ok(s) = std::str::from_utf8(run)
    {
        pieces.push((text.len(), start));
        text.push_str(s);
        text.push('\n');
    }
    run.clear();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::detect::DetectOptions;
    use crate::rules::RuleSet;
    use crate::testdata::canary;
    use std::sync::Arc;

    fn setup() -> (Detector, FingerprintKey) {
        (
            Detector::new(
                Arc::new(RuleSet::builtin().unwrap()),
                &DetectOptions::default(),
            ),
            FingerprintKey::from_bytes([9; 32]),
        )
    }

    fn job(path: &std::path::Path, kind: FileKind, area: &str) -> FileJob {
        let m = std::fs::metadata(path).unwrap();
        FileJob {
            path: path.to_path_buf(),
            agent: Agent::ClaudeCode,
            area: area.into(),
            kind,
            size: m.len(),
            modified: m.modified().ok(),
        }
    }

    fn run(path: &std::path::Path, kind: FileKind, area: &str, limits: &Limits) -> FileResult {
        let (d, k) = setup();
        scan_file(
            &job(path, kind, area),
            &d,
            &k,
            limits,
            &AtomicBool::new(false),
        )
    }

    /// The reported line:column must point exactly at the raw secret (or its JSON-escaped form).
    fn assert_points_at(content: &str, f: &Finding, needle: &str) {
        let line = content.lines().nth(f.location.line as usize - 1).unwrap();
        let at: String = line
            .chars()
            .skip(f.location.column as usize - 1)
            .take(needle.chars().count())
            .collect();
        assert_eq!(at, needle, "{f:?}");
    }

    #[test]
    fn exact_location_in_jsonl_with_escapes() {
        let dir = tempfile::tempdir().unwrap();
        let gh = canary::github_token();
        let rec = serde_json::json!({"type": "user", "message": {"role": "user", "content": [
            {"type": "tool_result", "content": format!("é\"quoted\"\n\tline2 TOKEN={gh}")}
        ]}});
        let content = format!(
            "{}\n{}\n",
            serde_json::json!({"type": "summary", "summary": "x"}),
            rec
        );
        let p = dir.path().join("s.jsonl");
        std::fs::write(&p, &content).unwrap();
        let r = run(
            &p,
            FileKind::ClaudeTranscript,
            "claude.projects",
            &Limits::default(),
        );
        assert_eq!(r.findings.len(), 1, "{:?}", r.findings);
        let f = &r.findings[0];
        assert_eq!(f.location.line, 2);
        assert_eq!(f.origin, Origin::ToolResult);
        assert_eq!(
            f.location.json_path.as_deref(),
            Some("message.content[0].content")
        );
        assert_points_at(&content, f, &gh);
        assert_eq!(
            &content.as_bytes()[f.location.byte_offset as usize..][..gh.len()],
            gh.as_bytes()
        );
    }

    #[test]
    fn nested_json_arguments_are_decoded() {
        let dir = tempfile::tempdir().unwrap();
        let pw = canary::password();
        let args = serde_json::json!({"command": ["bash", "-lc", format!("echo \"x\" && mysql -uroot -p{pw} db")]}).to_string();
        let rec = serde_json::json!({"type": "response_item", "payload": {"type": "function_call", "name": "shell", "arguments": args}});
        let content = format!("{rec}\n");
        let p = dir.path().join("rollout-x.jsonl");
        std::fs::write(&p, &content).unwrap();
        let r = run(
            &p,
            FileKind::CodexRollout,
            "codex.sessions",
            &Limits::default(),
        );
        let f = r
            .findings
            .iter()
            .find(|f| f.rule_id == "mysql-cli-password")
            .unwrap();
        assert_eq!(f.origin, Origin::ToolCall);
        assert!(
            f.location
                .json_path
                .as_deref()
                .unwrap()
                .contains("payload.arguments»command[2]")
        );
        assert_points_at(&content, f, &pw);
    }

    #[test]
    fn malformed_and_partial_records_fall_back_to_text() {
        let dir = tempfile::tempdir().unwrap();
        let gh = canary::github_token();
        let content = format!("not json {gh}\n{{\"type\":\"user\",\"message\":\"{gh}");
        let p = dir.path().join("x.jsonl");
        std::fs::write(&p, &content).unwrap();
        let r = run(
            &p,
            FileKind::ClaudeTranscript,
            "claude.projects",
            &Limits::default(),
        );
        assert_eq!(r.findings.len(), 2);
        assert!(
            r.issues
                .iter()
                .any(|i| i.kind == IssueKind::MalformedRecord)
        );
        assert!(r.issues.iter().any(|i| i.kind == IssueKind::PartialRecord));
        for f in &r.findings {
            assert_points_at(&content, f, &gh);
        }
    }

    #[test]
    fn images_signatures_and_ids_are_skipped() {
        let dir = tempfile::tempdir().unwrap();
        let rec = serde_json::json!({"type": "assistant", "uuid": canary::github_token(), "message": {"content": [
            {"type": "thinking", "thinking": "ok", "signature": canary::github_token()},
            {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": canary::github_token()}}
        ]}});
        let p = dir.path().join("s.jsonl");
        std::fs::write(&p, format!("{rec}\n")).unwrap();
        let r = run(
            &p,
            FileKind::ClaudeTranscript,
            "claude.projects",
            &Limits::default(),
        );
        assert!(r.findings.is_empty(), "{:?}", r.findings);
        assert!(r.skipped_blobs >= 3);
    }

    #[test]
    fn oversized_record_is_chunked_not_skipped() {
        let dir = tempfile::tempdir().unwrap();
        let gh = canary::github_token();
        let filler = "a ".repeat(3000);
        let content = format!("{{\"x\":\"{filler}{gh} {filler}\"}}\n{{\"y\":\"{gh}\"}}\n");
        let p = dir.path().join("big.jsonl");
        std::fs::write(&p, &content).unwrap();
        let limits = Limits {
            max_record_bytes: 1000,
            chunk_bytes: 1000,
            overlap_bytes: 200,
            ..Default::default()
        };
        let r = run(&p, FileKind::GenericJsonl, "custom", &limits);
        assert!(r.issues.iter().any(|i| i.kind == IssueKind::Oversized));
        assert_eq!(r.findings.len(), 2, "{:?}", r.findings);
        assert_eq!(r.findings[0].location.line, 1);
        assert_points_at(&content, &r.findings[0], &gh);
        assert_eq!(r.findings[1].location.line, 2);
        assert_points_at(&content, &r.findings[1], &gh);
    }

    #[test]
    fn text_chunks_with_overlap_find_multiline_keys_once() {
        let dir = tempfile::tempdir().unwrap();
        let key = canary::private_key();
        let mut content = String::new();
        for i in 0..400 {
            content.push_str(&format!("line {i} of filler text\n"));
        }
        content.push_str(&key);
        content.push('\n');
        for i in 0..400 {
            content.push_str(&format!("tail {i}\n"));
        }
        let p = dir.path().join("notes.txt");
        std::fs::write(&p, &content).unwrap();
        let limits = Limits {
            chunk_bytes: 4096,
            overlap_bytes: 1024,
            ..Default::default()
        };
        let r = run(&p, FileKind::PlainText, "custom", &limits);
        let keys: Vec<_> = r
            .findings
            .iter()
            .filter(|f| f.rule_id == "pem-private-key")
            .collect();
        assert_eq!(keys.len(), 1, "{:?}", r.findings);
        assert_eq!(keys[0].location.line, 401);
        assert_eq!(keys[0].location.column, 1);
        assert!(
            keys[0]
                .masked
                .starts_with("-----BEGIN OPENSSH PRIVATE KEY-----")
        );
    }

    #[test]
    fn zstd_rollouts_are_decompressed() {
        let dir = tempfile::tempdir().unwrap();
        crate::testdata::write_compressed_rollout(dir.path()).unwrap();
        let p = std::fs::read_dir(dir.path().join("archived_sessions"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let r = run(
            &p,
            FileKind::CodexRollout,
            "codex.archived",
            &Limits::default(),
        );
        let f = r
            .findings
            .iter()
            .find(|f| f.rule_id == "github-token")
            .unwrap();
        assert!(f.location.compressed);
        assert_eq!(f.location.line, 2);
        assert_eq!(f.origin, Origin::UserInput);
        assert_eq!(f.project.as_deref(), Some("/home/dev/infra"));
    }

    #[test]
    fn decompression_bomb_is_bounded() {
        // ~1 GiB of zeros compresses to a tiny file; the scanner must stop at the limit.
        let dir = tempfile::tempdir().unwrap();
        let data = vec![b'a'; 32 * 1024 * 1024];
        let compressed = ruzstd::encoding::compress_to_vec(
            &data[..],
            ruzstd::encoding::CompressionLevel::Fastest,
        );
        assert!(compressed.len() < 1024 * 1024);
        let p = dir.path().join("rollout-bomb.jsonl.zst");
        std::fs::write(&p, &compressed).unwrap();
        let limits = Limits {
            max_decompressed_bytes: 4 * 1024 * 1024,
            ..Default::default()
        };
        let r = run(&p, FileKind::CodexRollout, "codex.archived", &limits);
        assert!(r.bytes <= 4 * 1024 * 1024 + 1, "read {} bytes", r.bytes);
        assert!(
            r.issues
                .iter()
                .any(|i| i.kind == IssueKind::Decompression || i.kind == IssueKind::Oversized),
            "{:?}",
            r.issues
        );
    }

    #[test]
    fn corrupt_zstd_reports_issue() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("rollout-bad.jsonl.zst");
        std::fs::write(&p, b"definitely not zstd").unwrap();
        let r = run(
            &p,
            FileKind::CodexRollout,
            "codex.archived",
            &Limits::default(),
        );
        assert!(r.findings.is_empty());
        assert!(r.issues.iter().any(|i| i.kind == IssueKind::Decompression));
    }

    #[test]
    fn binary_strings_extracted() {
        let dir = tempfile::tempdir().unwrap();
        let gh = canary::github_token();
        let mut data = vec![0u8, 1, 2, 3];
        data.extend_from_slice(format!("TOKEN {gh}").as_bytes());
        data.extend_from_slice(&[0, 0, 7]);
        let p = dir.path().join("state.sqlite");
        std::fs::write(&p, &data).unwrap();
        let r = run(&p, FileKind::Binary, "codex.sqlite", &Limits::default());
        assert_eq!(r.findings.len(), 1);
        assert_eq!(r.findings[0].location.byte_offset, 4 + 6);
    }

    #[test]
    fn findings_never_contain_secret() {
        let dir = tempfile::tempdir().unwrap();
        crate::testdata::write_claude_home(dir.path()).unwrap();
        let p = dir
            .path()
            .join("projects/C--Work-demo-shop/0d7c1a52-6f0e-4c1e-9d5b-1a2b3c4d5e6f.jsonl");
        let r = run(
            &p,
            FileKind::ClaudeTranscript,
            "claude.projects",
            &Limits::default(),
        );
        assert!(r.findings.len() >= 6);
        let json = serde_json::to_string(&r.findings).unwrap();
        for needle in canary::leak_needles() {
            assert!(!json.contains(&needle), "leak of {needle} in {json}");
        }
    }
}
