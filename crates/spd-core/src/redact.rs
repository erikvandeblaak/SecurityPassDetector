//! Safe redaction: write a cleaned COPY of a transcript. The original is never modified.
//!
//! Detected secret spans are replaced in the raw bytes by `[REDACTED_<CATEGORY>]`, which contains
//! no quotes or backslashes, so JSON / JSONL structure stays valid. The copy is re-scanned
//! afterwards and remaining findings are reported: a redacted file can still contain secrets that
//! were not detected.

use crate::detect::Detector;
use crate::fingerprint::FingerprintKey;
use crate::model::*;
use crate::scanfile::{Limits, scan_file};
use crate::sources::{self, FileJob, is_zst};
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs::{File, OpenOptions};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

#[derive(Debug, Serialize)]
pub struct RedactionSummary {
    pub source: String,
    pub output: String,
    pub redactions: usize,
    pub by_category: BTreeMap<String, usize>,
    /// Findings in the redacted copy (should be 0; non-zero means review manually).
    pub remaining_findings: usize,
    pub valid_jsonl_records: Option<(u64, u64)>,
    pub warning: &'static str,
}

#[derive(Debug, thiserror::Error)]
pub enum RedactError {
    #[error("output path must differ from the source file")]
    SamePath,
    #[error("output file already exists: {0} (choose another path)")]
    Exists(String),
    #[error("cannot read source: {0}")]
    Read(io::Error),
    #[error("cannot write output: {0}")]
    Write(io::Error),
    #[error("unsupported file: {0}")]
    Unsupported(String),
}

pub const WARNING: &str = "A redacted copy can still contain sensitive data that was not detected. Review it before sharing.";

fn label(category: &str) -> String {
    let c = match category {
        "passwords" => "PASSWORD",
        "api-keys" => "API_KEY",
        "cloud" => "CLOUD_CREDENTIAL",
        "databases" => "DATABASE_CREDENTIAL",
        "private-keys" => "PRIVATE_KEY",
        "authentication" => "TOKEN",
        "financial" => "FINANCIAL",
        "personal-data" => "PERSONAL_DATA",
        "infrastructure" => "INFRASTRUCTURE",
        _ => "SECRET",
    };
    format!("[REDACTED_{c}]")
}

/// Merge overlapping spans; keeps the first label.
fn merge(mut spans: Vec<(u64, u64, String)>) -> Vec<(u64, u64, String)> {
    spans.sort_by_key(|s| (s.0, std::cmp::Reverse(s.1)));
    let mut out: Vec<(u64, u64, String)> = Vec::new();
    for s in spans {
        if let Some(last) = out.last_mut()
            && s.0 < last.1
        {
            last.1 = last.1.max(s.1);
            continue;
        }
        out.push(s);
    }
    out
}

fn open_decompressed(path: &Path) -> io::Result<Box<dyn Read>> {
    let f = File::open(path)?;
    if is_zst(path) {
        let d = ruzstd::decoding::StreamingDecoder::new(BufReader::new(f))
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;
        Ok(Box::new(d))
    } else {
        Ok(Box::new(f))
    }
}

/// Redact `source` into a new file `output` (must not exist). Compressed input produces an
/// uncompressed copy.
pub fn redact_file(
    source: &Path,
    output: &Path,
    det: &Detector,
    key: &FingerprintKey,
    limits: &Limits,
) -> Result<RedactionSummary, RedactError> {
    let src = sources::native_path(&std::fs::canonicalize(source).map_err(RedactError::Read)?);
    if output.exists() {
        if std::fs::canonicalize(output)
            .ok()
            .map(|p| sources::native_path(&p))
            .as_deref()
            == Some(src.as_path())
        {
            return Err(RedactError::SamePath);
        }
        return Err(RedactError::Exists(output.display().to_string()));
    }
    let meta = std::fs::symlink_metadata(&src).map_err(RedactError::Read)?;
    if !meta.is_file() || sources::is_link_like(&meta) {
        return Err(RedactError::Unsupported("not a regular file".into()));
    }
    let kind = sources::classify_file("custom", &src)
        .ok_or_else(|| RedactError::Unsupported("binary or credential store".into()))?;
    if kind == FileKind::Binary {
        return Err(RedactError::Unsupported(
            "binary files cannot be redacted".into(),
        ));
    }
    let job = FileJob {
        path: src.clone(),
        agent: Agent::Custom,
        area: "custom".into(),
        kind,
        size: meta.len(),
        modified: meta.modified().ok(),
    };
    let cancel = AtomicBool::new(false);
    let result = scan_file(&job, det, key, limits, &cancel);
    let spans = merge(result.spans);
    let mut by_category = BTreeMap::new();
    for s in &spans {
        *by_category.entry(s.2.clone()).or_insert(0) += 1;
    }
    // Stream copy with replacements.
    let mut input = BufReader::new(open_decompressed(&src).map_err(RedactError::Read)?);
    let out_file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(output)
        .map_err(RedactError::Write)?;
    let mut w = BufWriter::new(out_file);
    let mut pos: u64 = 0;
    let mut buf = vec![0u8; 64 * 1024];
    let mut copy =
        |input: &mut dyn Read, w: &mut dyn Write, n: u64, write: bool| -> io::Result<u64> {
            let mut left = n;
            while left > 0 {
                let want = (left as usize).min(buf.len());
                let got = input.read(&mut buf[..want])?;
                if got == 0 {
                    break;
                }
                if write {
                    w.write_all(&buf[..got])?;
                }
                left -= got as u64;
            }
            Ok(n - left)
        };
    for (start, end, cat) in &spans {
        if *start < pos {
            continue;
        }
        pos += copy(&mut input, &mut w, start - pos, true).map_err(RedactError::Write)?;
        w.write_all(label(cat).as_bytes())
            .map_err(RedactError::Write)?;
        pos += copy(&mut input, &mut w, end - start, false).map_err(RedactError::Write)?;
    }
    io::copy(&mut input, &mut w).map_err(RedactError::Write)?;
    w.flush().map_err(RedactError::Write)?;
    drop(w);
    // Verification pass on the copy.
    let out_meta = std::fs::metadata(output).map_err(RedactError::Read)?;
    let out_kind = if matches!(kind, FileKind::PlainText | FileKind::Json) {
        kind
    } else {
        FileKind::GenericJsonl
    };
    let check_job = FileJob {
        path: output.to_path_buf(),
        agent: Agent::Custom,
        area: "custom".into(),
        kind: out_kind,
        size: out_meta.len(),
        modified: None,
    };
    let check = scan_file(&check_job, det, key, limits, &cancel);
    let valid = if out_kind == FileKind::GenericJsonl {
        Some(count_valid_jsonl(output).map_err(RedactError::Read)?)
    } else {
        None
    };
    Ok(RedactionSummary {
        source: src.display().to_string(),
        output: output.display().to_string(),
        redactions: spans.len(),
        by_category,
        remaining_findings: check.findings.len(),
        valid_jsonl_records: valid,
        warning: WARNING,
    })
}

/// (valid, total) non-empty JSONL records.
fn count_valid_jsonl(path: &Path) -> io::Result<(u64, u64)> {
    use std::io::BufRead;
    let r = BufReader::new(File::open(path)?);
    let (mut ok, mut total) = (0, 0);
    for line in r.split(b'\n') {
        let line = line?;
        if line.iter().all(u8::is_ascii_whitespace) {
            continue;
        }
        total += 1;
        if serde_json::from_slice::<serde::de::IgnoredAny>(&line).is_ok() {
            ok += 1;
        }
    }
    Ok((ok, total))
}

/// Default output path next to the source: `<name>.redacted.<ext>`.
pub fn default_output(source: &Path) -> PathBuf {
    let name = source
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("transcript");
    let name = name.trim_end_matches(".zst");
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) => (s, e),
        None => (name, "txt"),
    };
    source.with_file_name(format!("{stem}.redacted.{ext}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::detect::DetectOptions;
    use crate::rules::RuleSet;
    use crate::testdata::canary;
    use std::sync::Arc;

    #[test]
    fn redacts_jsonl_and_keeps_structure() {
        let dir = tempfile::tempdir().unwrap();
        crate::testdata::write_claude_home(dir.path()).unwrap();
        let src = dir
            .path()
            .join("projects/C--Work-demo-shop/0d7c1a52-6f0e-4c1e-9d5b-1a2b3c4d5e6f.jsonl");
        let original = std::fs::read(&src).unwrap();
        let out = dir.path().join("out.jsonl");
        let det = Detector::new(
            Arc::new(RuleSet::builtin().unwrap()),
            &DetectOptions::default(),
        );
        let key = FingerprintKey::from_bytes([1; 32]);
        let s = redact_file(&src, &out, &det, &key, &Limits::default()).unwrap();
        assert!(s.redactions >= 6);
        assert_eq!(s.remaining_findings, 0, "{s:?}");
        let (ok, total) = s.valid_jsonl_records.unwrap();
        // The synthetic transcript ends with one deliberately truncated record.
        assert_eq!(ok + 1, total);
        let text = std::fs::read_to_string(&out).unwrap();
        for n in canary::leak_needles() {
            assert!(!text.contains(&n), "{n} survived redaction");
        }
        assert!(text.contains("[REDACTED_"));
        // Original untouched.
        assert_eq!(std::fs::read(&src).unwrap(), original);
        // Refuses to overwrite.
        assert!(matches!(
            redact_file(&src, &out, &det, &key, &Limits::default()),
            Err(RedactError::Exists(_))
        ));
        assert!(matches!(
            redact_file(&src, &src, &det, &key, &Limits::default()),
            Err(RedactError::SamePath)
        ));
    }

    #[test]
    fn redacts_nested_json_strings() {
        let dir = tempfile::tempdir().unwrap();
        crate::testdata::write_codex_home(dir.path()).unwrap();
        let day = dir.path().join("sessions/2026/11/21");
        let src = std::fs::read_dir(&day)
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let out = dir.path().join("r.jsonl");
        let det = Detector::new(
            Arc::new(RuleSet::builtin().unwrap()),
            &DetectOptions::default(),
        );
        let s = redact_file(
            &src,
            &out,
            &det,
            &FingerprintKey::from_bytes([1; 32]),
            &Limits::default(),
        )
        .unwrap();
        assert_eq!(s.remaining_findings, 0);
        assert_eq!(s.valid_jsonl_records.map(|(a, b)| a == b), Some(true));
    }

    #[test]
    fn default_output_names() {
        assert_eq!(
            default_output(Path::new("a/s.jsonl")),
            Path::new("a/s.redacted.jsonl")
        );
        assert_eq!(
            default_output(Path::new("a/r.jsonl.zst")),
            Path::new("a/r.redacted.jsonl")
        );
    }
}
