//! Checksum and structure validators. A passing check lowers the false-positive rate; it never
//! proves that a value is real, active or confidential.

use base64::Engine;

/// Shannon entropy in bits per character (over bytes).
pub fn shannon_entropy(s: &str) -> f64 {
    if s.is_empty() {
        return 0.0;
    }
    let mut counts = [0usize; 256];
    for b in s.bytes() {
        counts[b as usize] += 1;
    }
    let len = s.len() as f64;
    counts
        .iter()
        .filter(|&&c| c > 0)
        .map(|&c| {
            let p = c as f64 / len;
            -p * p.log2()
        })
        .sum()
}

/// Luhn check for payment card numbers (13-19 digits, separators allowed).
pub fn luhn(s: &str) -> bool {
    let digits: Vec<u32> = s.chars().filter_map(|c| c.to_digit(10)).collect();
    if !(13..=19).contains(&digits.len())
        || s.chars()
            .any(|c| !c.is_ascii_digit() && c != ' ' && c != '-')
    {
        return false;
    }
    // Reject trivial sequences (all the same digit).
    if digits.iter().all(|&d| d == digits[0]) {
        return false;
    }
    let sum: u32 = digits
        .iter()
        .rev()
        .enumerate()
        .map(|(i, &d)| {
            if i % 2 == 1 {
                let x = d * 2;
                if x > 9 { x - 9 } else { x }
            } else {
                d
            }
        })
        .sum();
    sum.is_multiple_of(10)
}

/// Expected IBAN lengths for common countries (ISO 13616 registry). Unknown countries: 15-34.
fn iban_length(cc: &str) -> Option<usize> {
    Some(match cc {
        "NL" => 18,
        "BE" => 16,
        "DE" => 22,
        "FR" | "MC" | "IT" | "SM" => 27,
        "GB" => 22,
        "IE" => 22,
        "ES" => 24,
        "PT" => 25,
        "LU" => 20,
        "AT" => 20,
        "CH" | "LI" => 21,
        "DK" | "FI" | "FO" | "GL" => 18,
        "NO" => 15,
        "SE" => 24,
        "PL" => 28,
        "CZ" | "SK" => 24,
        "HU" => 28,
        "GR" => 27,
        "RO" => 24,
        "BG" => 22,
        "HR" => 21,
        "SI" => 19,
        "EE" => 20,
        "LV" => 21,
        "LT" => 20,
        "MT" => 31,
        "CY" => 28,
        "IS" => 26,
        "TR" => 26,
        _ => return None,
    })
}

/// IBAN mod-97 check with per-country length.
pub fn iban(s: &str) -> bool {
    let compact: String = s.chars().filter(|c| !c.is_whitespace()).collect();
    if compact.len() < 15 || compact.len() > 34 || !compact.is_ascii() {
        return false;
    }
    let bytes = compact.as_bytes();
    if !bytes[0].is_ascii_uppercase() || !bytes[1].is_ascii_uppercase() {
        return false;
    }
    if !bytes[2].is_ascii_digit() || !bytes[3].is_ascii_digit() {
        return false;
    }
    if let Some(len) = iban_length(&compact[..2])
        && compact.len() != len
    {
        return false;
    }
    let rearranged = format!("{}{}", &compact[4..], &compact[..4]);
    let mut rem: u32 = 0;
    for c in rearranged.chars() {
        let v = match c {
            '0'..='9' => c as u32 - '0' as u32,
            'A'..='Z' => c as u32 - 'A' as u32 + 10,
            _ => return false,
        };
        if v >= 10 {
            rem = (rem * 100 + v) % 97;
        } else {
            rem = (rem * 10 + v) % 97;
        }
    }
    rem == 1
}

/// Dutch BSN "elfproef" (11-check).
pub fn bsn(s: &str) -> bool {
    let digits: Vec<u32> = s.chars().filter_map(|c| c.to_digit(10)).collect();
    if digits.len() != 9 || digits.iter().all(|&d| d == 0) {
        return false;
    }
    if digits.iter().all(|&d| d == digits[0]) {
        return false;
    }
    let mut sum: i64 = 0;
    for (i, &d) in digits.iter().enumerate() {
        let w: i64 = if i == 8 { -1 } else { 9 - i as i64 };
        sum += w * d as i64;
    }
    sum % 11 == 0
}

fn b64url_decode(s: &str) -> Option<Vec<u8>> {
    let t = s.trim_end_matches('=');
    base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(t)
        .ok()
}

/// JWT: header decodes to a JSON object with an `alg` field.
pub fn jwt(s: &str) -> bool {
    let mut parts = s.split('.');
    let Some(header) = parts.next() else {
        return false;
    };
    if header.len() > 4096 {
        return false;
    }
    let Some(bytes) = b64url_decode(header) else {
        return false;
    };
    match serde_json::from_slice::<serde_json::Value>(&bytes) {
        Ok(serde_json::Value::Object(m)) => m.contains_key("alg") || m.contains_key("typ"),
        _ => false,
    }
}

/// Base64 `user:password` (HTTP Basic, docker `auth`).
pub fn basic_auth(s: &str) -> bool {
    if s.len() > 4096 {
        return false;
    }
    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(s) else {
        return false;
    };
    let Ok(text) = std::str::from_utf8(&bytes) else {
        return false;
    };
    match text.split_once(':') {
        Some((u, p)) => {
            !u.is_empty()
                && !p.is_empty()
                && text.chars().all(|c| !c.is_control())
                && !p.starts_with('$')
        }
        None => false,
    }
}

/// Token-like: has a digit, or mixes upper- and lowercase.
pub fn token_like(s: &str) -> bool {
    s.chars().any(|c| c.is_ascii_digit())
        || (s.chars().any(|c| c.is_uppercase()) && s.chars().any(|c| c.is_lowercase()))
}

/// Password-like complexity: >= 3 character classes, or >= 2 classes and length >= 12.
pub fn complex(s: &str) -> bool {
    let n = s.chars().count();
    if !(6..=128).contains(&n) {
        return false;
    }
    let classes = [
        s.chars().any(|c| c.is_lowercase()),
        s.chars().any(|c| c.is_uppercase()),
        s.chars().any(|c| c.is_ascii_digit()),
        s.chars().any(|c| !c.is_alphanumeric()),
    ]
    .iter()
    .filter(|b| **b)
    .count();
    classes >= 3 || (classes >= 2 && n >= 12)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn complexity() {
        assert!(complex("Kx9vQ2mL7pTzW4"));
        assert!(complex("hunter2!"));
        assert!(!complex("incorrect"));
        assert!(!complex("required"));
        assert!(!complex("Welcome"));
        assert!(token_like("a8f3k2"));
        assert!(token_like("AbCdEfGh"));
        assert!(!token_like("private-keys"));
        assert!(!token_like("my-app-secret"));
    }

    #[test]
    fn entropy_values() {
        assert_eq!(shannon_entropy(""), 0.0);
        assert_eq!(shannon_entropy("aaaa"), 0.0);
        assert!((shannon_entropy("abcd") - 2.0).abs() < 1e-9);
    }

    #[test]
    fn luhn_cases() {
        // Well-known public test card numbers (not real cards).
        assert!(luhn("4111111111111111"));
        assert!(luhn("4111 1111 1111 1111"));
        assert!(luhn("5555-5555-5555-4444"));
        assert!(!luhn("4111111111111112"));
        assert!(!luhn("0000000000000000"));
        assert!(!luhn("1234"));
    }

    #[test]
    fn iban_cases() {
        // Public example IBANs from the ISO 13616 / bank documentation.
        assert!(iban("NL91ABNA0417164300"));
        assert!(iban("NL91 ABNA 0417 1643 00"));
        assert!(iban("DE89370400440532013000"));
        assert!(iban("GB82WEST12345698765432"));
        assert!(!iban("NL91ABNA0417164301"));
        assert!(!iban("NL91ABNA041716430")); // wrong length for NL
        assert!(!iban("XX00"));
    }

    #[test]
    fn bsn_cases() {
        // 111222333 is the commonly used public test BSN.
        assert!(bsn("111222333"));
        assert!(bsn("111.22.23.33"));
        assert!(!bsn("111222334"));
        assert!(!bsn("000000000"));
        assert!(!bsn("12345"));
    }

    #[test]
    fn jwt_and_basic() {
        assert!(jwt("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln"));
        assert!(!jwt("eyJub3QiOiJqd3QifQ.eyJ4IjoxfQ.x"));
        assert!(basic_auth("dXNlcjpwYXNz")); // user:pass
        assert!(!basic_auth("bm9jb2xvbg==")); // nocolon
        assert!(!basic_auth("!!!"));
    }

    proptest::proptest! {
        #[test]
        fn validators_never_panic(s in "\\PC{0,64}") {
            let _ = (luhn(&s), iban(&s), bsn(&s), jwt(&s), basic_auth(&s), shannon_entropy(&s));
        }
    }
}
