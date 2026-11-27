//! A small, position-aware JSON tokenizer.
//!
//! `serde_json::Value` loses byte offsets, so findings could not be mapped back to an exact
//! line/column. This tokenizer walks the raw text once, records every string with its raw span and
//! JSON path, and decodes lazily. It never allocates a full DOM, enforces a depth limit and rejects
//! anything that is not a single JSON value (the caller then falls back to plain-text scanning).

use std::borrow::Cow;

pub const MAX_DEPTH: usize = 256;

#[derive(Debug, Clone, PartialEq)]
pub enum TokKind {
    /// String value; span is the raw content between the quotes.
    Str,
    Num,
    Bool(bool),
    Null,
}

#[derive(Debug, Clone)]
pub struct Token {
    /// JSON path: `a.b[0].c`.
    pub path: String,
    /// Number of path segments.
    pub depth: usize,
    pub kind: TokKind,
    pub raw_start: usize,
    pub raw_end: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct JsonError;

enum Seg {
    Key(String),
    Idx(usize),
}

struct Parser<'a> {
    b: &'a [u8],
    i: usize,
    path: Vec<Seg>,
    out: Vec<Token>,
}

fn path_string(path: &[Seg]) -> String {
    let mut s = String::new();
    for seg in path {
        match seg {
            Seg::Key(k) => {
                if !s.is_empty() {
                    s.push('.');
                }
                s.push_str(k);
            }
            Seg::Idx(i) => {
                s.push('[');
                s.push_str(&i.to_string());
                s.push(']');
            }
        }
    }
    s
}

impl<'a> Parser<'a> {
    fn ws(&mut self) {
        while self.i < self.b.len() && matches!(self.b[self.i], b' ' | b'\t' | b'\n' | b'\r') {
            self.i += 1;
        }
    }

    fn emit(&mut self, kind: TokKind, start: usize, end: usize) {
        self.out.push(Token {
            path: path_string(&self.path),
            depth: self.path.len(),
            kind,
            raw_start: start,
            raw_end: end,
        });
    }

    /// Parse a string starting at the opening quote; returns the raw content span.
    fn string_span(&mut self) -> Result<(usize, usize), JsonError> {
        debug_assert_eq!(self.b.get(self.i), Some(&b'"'));
        self.i += 1;
        let start = self.i;
        while self.i < self.b.len() {
            match self.b[self.i] {
                b'"' => {
                    let end = self.i;
                    self.i += 1;
                    return Ok((start, end));
                }
                b'\\' => self.i += 2,
                _ => self.i += 1,
            }
        }
        Err(JsonError)
    }

    fn value(&mut self) -> Result<(), JsonError> {
        if self.path.len() > MAX_DEPTH {
            return Err(JsonError);
        }
        self.ws();
        match self.b.get(self.i).copied() {
            Some(b'{') => self.object(),
            Some(b'[') => self.array(),
            Some(b'"') => {
                let (s, e) = self.string_span()?;
                self.emit(TokKind::Str, s, e);
                Ok(())
            }
            Some(b't') => self.literal(b"true", TokKind::Bool(true)),
            Some(b'f') => self.literal(b"false", TokKind::Bool(false)),
            Some(b'n') => self.literal(b"null", TokKind::Null),
            Some(c) if c == b'-' || c.is_ascii_digit() => {
                let s = self.i;
                while self.i < self.b.len()
                    && matches!(
                        self.b[self.i],
                        b'0'..=b'9' | b'-' | b'+' | b'.' | b'e' | b'E'
                    )
                {
                    self.i += 1;
                }
                self.emit(TokKind::Num, s, self.i);
                Ok(())
            }
            _ => Err(JsonError),
        }
    }

    fn literal(&mut self, lit: &[u8], kind: TokKind) -> Result<(), JsonError> {
        if self.b[self.i..].starts_with(lit) {
            let s = self.i;
            self.i += lit.len();
            self.emit(kind, s, self.i);
            Ok(())
        } else {
            Err(JsonError)
        }
    }

    fn object(&mut self) -> Result<(), JsonError> {
        self.i += 1;
        self.ws();
        if self.b.get(self.i) == Some(&b'}') {
            self.i += 1;
            return Ok(());
        }
        loop {
            self.ws();
            if self.b.get(self.i) != Some(&b'"') {
                return Err(JsonError);
            }
            let (ks, ke) = self.string_span()?;
            let key = std::str::from_utf8(&self.b[ks..ke]).map_err(|_| JsonError)?;
            let key = decode(key).into_owned();
            self.ws();
            if self.b.get(self.i) != Some(&b':') {
                return Err(JsonError);
            }
            self.i += 1;
            self.path.push(Seg::Key(key));
            self.value()?;
            self.path.pop();
            self.ws();
            match self.b.get(self.i) {
                Some(b',') => self.i += 1,
                Some(b'}') => {
                    self.i += 1;
                    return Ok(());
                }
                _ => return Err(JsonError),
            }
        }
    }

    fn array(&mut self) -> Result<(), JsonError> {
        self.i += 1;
        self.ws();
        if self.b.get(self.i) == Some(&b']') {
            self.i += 1;
            return Ok(());
        }
        let mut idx = 0;
        loop {
            self.path.push(Seg::Idx(idx));
            self.value()?;
            self.path.pop();
            idx += 1;
            self.ws();
            match self.b.get(self.i) {
                Some(b',') => self.i += 1,
                Some(b']') => {
                    self.i += 1;
                    return Ok(());
                }
                _ => return Err(JsonError),
            }
        }
    }
}

/// Tokenize a complete JSON document. Errors on invalid JSON, trailing data or excessive depth.
pub fn tokenize(text: &str) -> Result<Vec<Token>, JsonError> {
    let b = text.as_bytes();
    let mut p = Parser {
        b,
        i: 0,
        path: Vec::new(),
        out: Vec::new(),
    };
    // Tolerate a UTF-8 BOM.
    if text.starts_with('\u{feff}') {
        p.i = 3;
    }
    p.value()?;
    p.ws();
    if p.i != b.len() {
        return Err(JsonError);
    }
    Ok(p.out)
}

fn hex4(s: &[u8]) -> Option<u32> {
    if s.len() < 4 {
        return None;
    }
    let mut v = 0u32;
    for &c in &s[..4] {
        v = v * 16 + (c as char).to_digit(16)?;
    }
    Some(v)
}

/// Decode one escape sequence at `raw[i..]` (starting with `\`). Returns (char, raw length).
fn escape_at(raw: &[u8], i: usize) -> (char, usize) {
    let Some(&c) = raw.get(i + 1) else {
        return ('\\', 1);
    };
    match c {
        b'"' => ('"', 2),
        b'\\' => ('\\', 2),
        b'/' => ('/', 2),
        b'b' => ('\u{8}', 2),
        b'f' => ('\u{c}', 2),
        b'n' => ('\n', 2),
        b'r' => ('\r', 2),
        b't' => ('\t', 2),
        b'u' => {
            let Some(hi) = hex4(&raw[i + 2..]) else {
                return ('\u{fffd}', 2);
            };
            if (0xD800..0xDC00).contains(&hi) {
                if raw.get(i + 6) == Some(&b'\\')
                    && raw.get(i + 7) == Some(&b'u')
                    && let Some(lo) = hex4(&raw[i + 8..])
                    && (0xDC00..0xE000).contains(&lo)
                {
                    let cp = 0x10000 + ((hi - 0xD800) << 10) + (lo - 0xDC00);
                    return (char::from_u32(cp).unwrap_or('\u{fffd}'), 12);
                }
                return ('\u{fffd}', 6);
            }
            (char::from_u32(hi).unwrap_or('\u{fffd}'), 6)
        }
        // Invalid escape: consume the backslash plus the whole following character so offsets
        // stay on UTF-8 boundaries.
        c => {
            let len = match c {
                0xF0..=0xFF => 4,
                0xE0..=0xEF => 3,
                0xC0..=0xDF => 2,
                _ => 1,
            };
            ('\u{fffd}', (1 + len).min(raw.len() - i))
        }
    }
}

/// Decode the raw content of a JSON string (without the quotes).
pub fn decode(raw: &str) -> Cow<'_, str> {
    if !raw.contains('\\') {
        return Cow::Borrowed(raw);
    }
    let b = raw.as_bytes();
    let mut out = String::with_capacity(raw.len());
    let mut i = 0;
    let mut run = 0;
    while i < b.len() {
        if b[i] == b'\\' {
            out.push_str(&raw[run..i]);
            let (c, n) = escape_at(b, i);
            out.push(c);
            i += n;
            run = i;
        } else {
            i += 1;
        }
    }
    out.push_str(&raw[run.min(raw.len())..]);
    Cow::Owned(out)
}

/// Map a byte offset in the decoded string back to the byte offset in `raw`.
pub fn raw_offset(raw: &str, decoded_offset: usize) -> usize {
    if !raw.contains('\\') {
        return decoded_offset.min(raw.len());
    }
    let b = raw.as_bytes();
    let mut i = 0;
    let mut d = 0;
    while i < b.len() && d < decoded_offset {
        if b[i] == b'\\' {
            let (c, n) = escape_at(b, i);
            d += c.len_utf8();
            i += n;
        } else {
            i += 1;
            d += 1;
        }
    }
    i.min(raw.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn strings(text: &str) -> Vec<(String, String)> {
        tokenize(text)
            .unwrap()
            .into_iter()
            .filter(|t| t.kind == TokKind::Str)
            .map(|t| (t.path, decode(&text[t.raw_start..t.raw_end]).into_owned()))
            .collect()
    }

    #[test]
    fn paths_and_values() {
        let s = strings(r#"{"a":{"b":["x","y\n\"z\""]},"c":"é😀"}"#);
        assert_eq!(
            s,
            vec![
                ("a.b[0]".into(), "x".into()),
                ("a.b[1]".into(), "y\n\"z\"".into()),
                ("c".into(), "é😀".into()),
            ]
        );
    }

    #[test]
    fn rejects_invalid() {
        for bad in [
            "{",
            "{\"a\":}",
            "[1,]x",
            "{\"a\" 1}",
            "\"unterminated",
            "{} {}",
            "nul",
        ] {
            assert!(tokenize(bad).is_err(), "{bad}");
        }
        let deep = "[".repeat(MAX_DEPTH + 10) + &"]".repeat(MAX_DEPTH + 10);
        assert!(tokenize(&deep).is_err());
    }

    #[test]
    fn offset_mapping() {
        let raw = r#"a\"b\\c\ndéf"#;
        let dec = decode(raw);
        assert_eq!(dec, "a\"b\\c\ndéf");
        let pos = dec.find('d').unwrap();
        assert_eq!(&raw[raw_offset(raw, pos)..raw_offset(raw, pos) + 1], "d");
        let pos = dec.find('f').unwrap();
        assert_eq!(&raw[raw_offset(raw, pos)..], "f");
    }

    proptest::proptest! {
        #[test]
        fn roundtrip_any_string(s in "\\PC{0,64}") {
            let json = serde_json::to_string(&serde_json::json!({"k": [s.clone()]})).unwrap();
            let toks = tokenize(&json).unwrap();
            let t = toks.iter().find(|t| t.kind == TokKind::Str).unwrap();
            let raw = &json[t.raw_start..t.raw_end];
            proptest::prop_assert_eq!(decode(raw), s.as_str());
            // every char boundary maps to a valid raw boundary
            for (i, _) in s.char_indices() {
                let r = raw_offset(raw, i);
                proptest::prop_assert!(raw.is_char_boundary(r));
                proptest::prop_assert_eq!(decode(&raw[r..]).chars().next(), s[i..].chars().next());
            }
        }

        #[test]
        fn never_panics(s in "\\PC{0,200}") {
            let _ = tokenize(&s);
            let _ = decode(&s);
            let _ = raw_offset(&s, s.len());
        }
    }
}
