//! Minimal UTC time formatting (avoids a date-time dependency).

use std::time::{SystemTime, UNIX_EPOCH};

/// Days since 1970-01-01 → (year, month, day). Howard Hinnant's civil-from-days algorithm.
fn civil(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// Unix seconds → `YYYY-MM-DDTHH:MM:SSZ`.
pub fn iso_from_unix(secs: i64) -> String {
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let (y, m, d) = civil(days);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        rem / 3600,
        (rem % 3600) / 60,
        rem % 60
    )
}

pub fn iso_from_system(t: SystemTime) -> String {
    match t.duration_since(UNIX_EPOCH) {
        Ok(d) => iso_from_unix(d.as_secs() as i64),
        Err(e) => iso_from_unix(-(e.duration().as_secs() as i64)),
    }
}

pub fn now_iso() -> String {
    iso_from_system(SystemTime::now())
}

/// Interpret a numeric timestamp as seconds or milliseconds since the epoch.
pub fn iso_from_number(n: f64) -> Option<String> {
    if !n.is_finite() || n <= 0.0 {
        return None;
    }
    let secs = if n > 1e11 { n / 1000.0 } else { n };
    if secs > 4_102_444_800.0 {
        return None; // after 2100: not a timestamp
    }
    Some(iso_from_unix(secs as i64))
}

/// Accept only plausible ISO-8601 strings from records (prevents odd data in the timeline).
pub fn sanitize_iso(s: &str) -> Option<String> {
    let b = s.as_bytes();
    if b.len() >= 19
        && b.len() <= 40
        && b[4] == b'-'
        && b[7] == b'-'
        && (b[10] == b'T' || b[10] == b' ')
        && b[..4].iter().all(u8::is_ascii_digit)
        && s.is_ascii()
    {
        Some(s.to_string())
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats() {
        assert_eq!(iso_from_unix(0), "1970-01-01T00:00:00Z");
        assert_eq!(iso_from_unix(1_763_719_200), "2025-11-21T10:00:00Z");
        assert_eq!(iso_from_unix(951_782_400), "2000-02-29T00:00:00Z");
        assert_eq!(
            iso_from_number(1_763_719_200_000.0).as_deref(),
            Some("2025-11-21T10:00:00Z")
        );
        assert!(iso_from_number(-1.0).is_none());
        assert!(sanitize_iso("2026-11-20T09:15:00.000Z").is_some());
        assert!(sanitize_iso("<script>").is_none());
    }
}
