//! Safe masking. The masked form must never allow reconstructing a secret: at most a short prefix
//! (and for long random tokens a short suffix) is shown, and the number of `*` does not reveal the
//! exact length of short secrets.

use crate::model::Severity;
use crate::rules::{MaskStyle, Rule};

const STAR: char = '*';

/// Mask a secret value according to the rule's style.
pub fn mask(rule: &Rule, value: &str) -> String {
    mask_with(rule.mask, rule.reveal, rule.severity, &rule.category, value)
}

pub fn mask_with(
    style: MaskStyle,
    reveal: usize,
    severity: Severity,
    category: &str,
    value: &str,
) -> String {
    let chars: Vec<char> = value.chars().collect();
    let n = chars.len();
    match style {
        MaskStyle::Label => label(value, n),
        MaskStyle::Prefix => {
            // Informational data (IP, hostname) may be shown fully up to `reveal`.
            let visible = if severity == Severity::Info {
                reveal.min(n)
            } else {
                reveal.min(n / 2)
            };
            let mut s: String = chars[..visible].iter().collect();
            if visible < n {
                let stars = if severity == Severity::Info {
                    (n - visible).min(8)
                } else {
                    8
                };
                s.extend(std::iter::repeat_n(STAR, stars));
            }
            s
        }
        MaskStyle::Edges => {
            if n <= 8 {
                return std::iter::repeat_n(STAR, 8).collect();
            }
            let start = reveal.min(n / 4);
            let end = if category == "financial" {
                4.min(n / 4)
            } else if reveal == 0 || n < 16 {
                0
            } else {
                4.min(n / 5)
            };
            let hidden = n - start - end;
            let mut s: String = chars[..start].iter().collect();
            s.extend(std::iter::repeat_n(STAR, hidden.clamp(4, 16)));
            s.extend(chars[n - end..].iter());
            s
        }
    }
}

fn label(value: &str, n: usize) -> String {
    // PEM-style header: "-----BEGIN RSA PRIVATE KEY-----" carries no secret material.
    if let Some(rest) = value.strip_prefix("-----BEGIN ")
        && let Some(end) = rest.find("-----")
    {
        let kind = &rest[..end];
        if kind.len() <= 48
            && kind
                .chars()
                .all(|c| c.is_ascii_uppercase() || c == ' ' || c.is_ascii_digit())
        {
            return format!("-----BEGIN {kind}----- [redacted, {n} chars]");
        }
    }
    let words = value.split_whitespace().count();
    if words >= 6 {
        return format!("[redacted, {words} words]");
    }
    format!("[redacted, {n} chars]")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn m(style: MaskStyle, reveal: usize, v: &str) -> String {
        mask_with(style, reveal, Severity::High, "api-keys", v)
    }

    #[test]
    fn edges_masking() {
        let v = concat!("AK", "IAABCDEFGHIJKL", "WXYZ");
        let out = m(MaskStyle::Edges, 4, v);
        assert!(out.starts_with("AKIA"));
        assert!(out.ends_with("WXYZ"));
        assert!(!out.contains("EFGH"));
    }

    #[test]
    fn short_secrets_fully_hidden() {
        assert_eq!(m(MaskStyle::Edges, 4, "abc123"), "********");
        let p = m(MaskStyle::Prefix, 2, "hunter2");
        assert!(p.starts_with("hu") && p.ends_with("********") && !p.contains("nter"));
    }

    #[test]
    fn label_masking() {
        let k = "-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----";
        let out = m(MaskStyle::Label, 0, k);
        assert!(out.starts_with("-----BEGIN OPENSSH PRIVATE KEY-----"));
        assert!(!out.contains("AAAA"));
        assert!(m(MaskStyle::Label, 0, "one two three four five six seven").contains("7 words"));
    }

    #[test]
    fn card_shows_last_four_only() {
        let out = mask_with(
            MaskStyle::Edges,
            0,
            Severity::High,
            "financial",
            "4111111111111111",
        );
        assert_eq!(out, "************1111");
    }

    proptest::proptest! {
        /// Masking never reveals more than half of a secret.
        #[test]
        fn never_reveals_majority(v in "[A-Za-z0-9]{1,80}", reveal in 0usize..20) {
            for style in [MaskStyle::Edges, MaskStyle::Prefix, MaskStyle::Label] {
                let out = m(style, reveal, &v);
                let visible = out.chars().filter(|c| *c != STAR).count();
                if style != MaskStyle::Label {
                    proptest::prop_assert!(visible * 2 <= v.chars().count(), "{style:?} {v} -> {out}");
                }
                if v.len() >= 12 {
                    proptest::prop_assert!(!out.contains(&v), "full secret in {out}");
                }
            }
        }
    }
}
