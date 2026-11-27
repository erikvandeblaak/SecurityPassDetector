//! Exports: JSON, SARIF 2.1.0, CSV (formula-injection safe) and a self-contained HTML report
//! (escaped, no external resources, strict CSP). Exports only ever contain masked values.

use crate::model::*;
use crate::remediation;
use crate::scan::ScanReport;
use std::collections::BTreeMap;
use std::fmt::Write as _;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Json,
    Sarif,
    Csv,
    Html,
}

impl Format {
    pub fn parse(s: &str) -> Option<Self> {
        Some(match s.to_ascii_lowercase().as_str() {
            "json" => Format::Json,
            "sarif" => Format::Sarif,
            "csv" => Format::Csv,
            "html" | "htm" => Format::Html,
            _ => return None,
        })
    }
    pub fn extension(self) -> &'static str {
        match self {
            Format::Json => "json",
            Format::Sarif => "sarif",
            Format::Csv => "csv",
            Format::Html => "html",
        }
    }
}

pub fn render(report: &ScanReport, format: Format) -> String {
    match format {
        Format::Json => json(report),
        Format::Sarif => sarif(report),
        Format::Csv => csv(&report.findings),
        Format::Html => html(report),
    }
}

pub fn json(report: &ScanReport) -> String {
    serde_json::to_string_pretty(report).unwrap_or_else(|_| "{}".into())
}

/// `file:///C:/a%20b/c.jsonl` style URI.
pub fn file_uri(path: &str) -> String {
    let p = path.replace('\\', "/");
    let mut out = String::from("file://");
    if !p.starts_with('/') {
        out.push('/');
    }
    for b in p.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' | b':' => {
                out.push(b as char)
            }
            _ => {
                let _ = write!(out, "%{b:02X}");
            }
        }
    }
    out
}

fn sarif_level(s: Severity) -> &'static str {
    match s {
        Severity::Critical | Severity::High => "error",
        Severity::Medium => "warning",
        Severity::Low | Severity::Info => "note",
    }
}

fn security_severity(s: Severity) -> &'static str {
    match s {
        Severity::Critical => "9.5",
        Severity::High => "8.0",
        Severity::Medium => "5.5",
        Severity::Low => "3.0",
        Severity::Info => "1.0",
    }
}

pub fn sarif(report: &ScanReport) -> String {
    use serde_json::json;
    let mut rules: BTreeMap<String, serde_json::Value> = BTreeMap::new();
    for f in &report.findings {
        rules.entry(f.rule_id.clone()).or_insert_with(|| {
            json!({
                "id": f.rule_id,
                "name": f.rule_name,
                "shortDescription": {"text": f.rule_name},
                "help": {"text": remediation::advice(&remediation_key(f)).steps_en.join(" ")},
                "properties": {"category": f.category, "security-severity": security_severity(f.severity), "tags": ["security", "secret", f.category]}
            })
        });
    }
    let results: Vec<_> = report
        .findings
        .iter()
        .map(|f| {
            let mut region = json!({"startLine": f.location.line.max(1), "startColumn": f.location.column.max(1)});
            if f.location.line == 0 {
                region = json!({"byteOffset": f.location.byte_offset});
            }
            json!({
                "ruleId": f.rule_id,
                "level": sarif_level(f.severity),
                "message": {"text": format!("Possible {} ({}) in {}.", f.rule_name, f.masked, f.origin.label())},
                "locations": [{"physicalLocation": {"artifactLocation": {"uri": file_uri(&f.location.path)}, "region": region}}],
                "partialFingerprints": {"spdSecretFingerprint/v1": f.fingerprint},
                "properties": {
                    "severity": f.severity.as_str(),
                    "confidence": f.confidence,
                    "origin": f.origin.as_str(),
                    "exposure": f.exposure.as_str(),
                    "riskScore": f.risk.score,
                    "agent": f.agent.as_str(),
                    "jsonPath": f.location.json_path,
                }
            })
        })
        .collect();
    let doc = json!({
        "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
        "version": "2.1.0",
        "runs": [{
            "tool": {"driver": {
                "name": "SecurityPassDetector",
                "version": report.version,
                "semanticVersion": report.version,
                "informationUri": "https://www.vandeblaak.com",
                "rules": rules.into_values().collect::<Vec<_>>()
            }},
            "automationDetails": {"id": format!("spd/{}/{}", report.mode.as_str(), report.started_at)},
            "properties": {"rulesVersion": report.rules_version},
            "results": results
        }]
    });
    serde_json::to_string_pretty(&doc).unwrap_or_else(|_| "{}".into())
}

fn remediation_key(f: &Finding) -> String {
    if f.remediation.is_empty() {
        "generic".into()
    } else {
        f.remediation.clone()
    }
}

/// CSV cell: quoted, and neutralized when a spreadsheet would treat it as a formula.
pub fn csv_cell(v: &str) -> String {
    let mut s = v.replace(['\r', '\n'], " ");
    if s.starts_with(['=', '+', '-', '@', '\t', '\r', '|', '%']) {
        s.insert(0, '\'');
    }
    format!("\"{}\"", s.replace('"', "\"\""))
}

pub fn csv(findings: &[Finding]) -> String {
    let mut out = String::from(
        "severity,risk_score,confidence,rule_id,rule_name,category,masked,agent,origin,exposure,project,session_id,timestamp,path,line,column,json_path,fingerprint\r\n",
    );
    for f in findings {
        let row = [
            f.severity.as_str().to_string(),
            f.risk.score.to_string(),
            f.confidence.to_string(),
            f.rule_id.clone(),
            f.rule_name.clone(),
            f.category.clone(),
            f.masked.clone(),
            f.agent.as_str().into(),
            f.origin.as_str().into(),
            f.exposure.as_str().into(),
            f.project.clone().unwrap_or_default(),
            f.session_id.clone().unwrap_or_default(),
            f.timestamp.clone().unwrap_or_default(),
            f.location.path.clone(),
            f.location.line.to_string(),
            f.location.column.to_string(),
            f.location.json_path.clone().unwrap_or_default(),
            f.fingerprint.clone(),
        ];
        let cells: Vec<String> = row.iter().map(|c| csv_cell(c)).collect();
        out.push_str(&cells.join(","));
        out.push_str("\r\n");
    }
    out
}

/// HTML-escape untrusted text.
pub fn esc(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => o.push_str("&amp;"),
            '<' => o.push_str("&lt;"),
            '>' => o.push_str("&gt;"),
            '"' => o.push_str("&quot;"),
            '\'' => o.push_str("&#39;"),
            c if c.is_control() && c != '\n' && c != '\t' => o.push('\u{fffd}'),
            c => o.push(c),
        }
    }
    o
}

fn sev_color(s: Severity) -> &'static str {
    match s {
        Severity::Critical => "#EF4444",
        Severity::High => "#F97316",
        Severity::Medium => "#EAB308",
        Severity::Low => "#60A5FA",
        Severity::Info => "#94A3B8",
    }
}

const CSS: &str = r#"
:root{--bg:#ffffff;--fg:#0f172a;--muted:#475569;--line:#e2e8f0;--soft:#f8fafc;--accent:#0d9488}
*{box-sizing:border-box}body{margin:0;font:14px/1.55 "Segoe UI",system-ui,-apple-system,"Inter",sans-serif;color:var(--fg);background:var(--bg)}
.wrap{max-width:1080px;margin:0 auto;padding:40px 48px}
header{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid var(--accent);padding-bottom:18px;margin-bottom:28px}
h1{font-size:26px;margin:0;letter-spacing:-.02em}h1 small{display:block;font-size:13px;font-weight:500;color:var(--muted);letter-spacing:0}
h2{font-size:17px;margin:34px 0 12px;letter-spacing:-.01em}
.meta{text-align:right;color:var(--muted);font-size:12px}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.kpi{border:1px solid var(--line);border-radius:10px;padding:14px 16px;background:var(--soft)}
.kpi b{display:block;font-size:26px;letter-spacing:-.02em}.kpi span{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.06em}
.bar{display:flex;height:12px;border-radius:6px;overflow:hidden;background:var(--line);margin:8px 0 6px}
.legend{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--muted)}.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
table{width:100%;border-collapse:collapse;font-size:12.5px}th{text-align:left;font-weight:600;color:var(--muted);text-transform:uppercase;font-size:11px;letter-spacing:.05em;border-bottom:1px solid var(--line);padding:8px 6px}
td{border-bottom:1px solid var(--line);padding:8px 6px;vertical-align:top}
code,.mono{font-family:"JetBrains Mono","Cascadia Mono",Consolas,monospace;font-size:12px}
.loc{word-break:break-all;color:var(--muted)}
.sev{display:inline-block;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:600;color:#fff;white-space:nowrap}
.note{border-left:3px solid var(--accent);background:var(--soft);padding:10px 14px;border-radius:0 8px 8px 0;color:var(--muted);font-size:13px}
ol,ul{margin:6px 0 0 18px;padding:0}li{margin:3px 0}
footer{margin-top:40px;border-top:1px solid var(--line);padding-top:14px;color:var(--muted);font-size:12px;display:flex;justify-content:space-between}
@media print{.wrap{padding:0}h2{break-after:avoid}tr{break-inside:avoid}.kpi{background:none}}
"#;

pub fn html(r: &ScanReport) -> String {
    let s = &r.summary;
    let mut h = String::new();
    let _ = write!(
        h,
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\
<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:\">\
<meta name=\"referrer\" content=\"no-referrer\"><title>SecurityPassDetector report</title><style>{CSS}</style></head><body><div class=\"wrap\">"
    );
    let _ = write!(
        h,
        "<header><h1>SecurityPassDetector<small>AI Session Security &amp; Privacy Report</small></h1>\
<div class=\"meta\">Scan: {} · mode {}<br>Rules {} · v{}</div></header>",
        esc(&r.finished_at),
        esc(r.mode.as_str()),
        esc(&r.rules_version),
        esc(&r.version)
    );
    // Executive summary
    let crit = s.by_severity.get("critical").copied().unwrap_or(0);
    let high = s.by_severity.get("high").copied().unwrap_or(0);
    let _ = write!(
        h,
        "<h2>Executive summary</h2><p>{} possible secret{} found ({} unique), {} critical and {} high. \
Security posture score: <b>{}/100</b>. {} file{} scanned in {:.1} s.</p>",
        s.total,
        if s.total == 1 { "" } else { "s" },
        s.unique_fingerprints,
        crit,
        high,
        s.posture_score,
        r.files_scanned,
        if r.files_scanned == 1 { "" } else { "s" },
        r.duration_ms as f64 / 1000.0
    );
    let _ = write!(
        h,
        "<div class=\"kpis\"><div class=\"kpi\"><span>Findings</span><b>{}</b></div><div class=\"kpi\"><span>Unique secrets</span><b>{}</b></div>\
<div class=\"kpi\"><span>Critical + high</span><b>{}</b></div><div class=\"kpi\"><span>Posture</span><b>{}</b></div></div>",
        s.total,
        s.unique_fingerprints,
        crit + high,
        s.posture_score
    );
    // Risk distribution
    h.push_str("<h2>Risk distribution</h2><div class=\"bar\" role=\"img\" aria-label=\"Findings by severity\">");
    for sev in Severity::ALL {
        let n = s.by_severity.get(sev.as_str()).copied().unwrap_or(0);
        if n > 0 && s.total > 0 {
            let _ = write!(
                h,
                "<div style=\"width:{:.2}%;background:{}\"></div>",
                n as f64 * 100.0 / s.total as f64,
                sev_color(sev)
            );
        }
    }
    h.push_str("</div><div class=\"legend\">");
    for sev in Severity::ALL {
        let n = s.by_severity.get(sev.as_str()).copied().unwrap_or(0);
        let _ = write!(
            h,
            "<span><i style=\"background:{}\"></i>{} {}</span>",
            sev_color(sev),
            sev.label(),
            n
        );
    }
    h.push_str("</div>");
    // Scope
    let _ = write!(
        h,
        "<h2>Scan scope &amp; coverage</h2><table><tr><th>Item</th><th>Value</th></tr>\
<tr><td>Sources</td><td class=\"mono loc\">{}</td></tr><tr><td>Areas</td><td>{}</td></tr>\
<tr><td>Files scanned</td><td>{} of {} planned ({} unchanged)</td></tr><tr><td>Data scanned</td><td>{:.1} MB, {} records</td></tr>\
<tr><td>Rules enabled</td><td>{}</td></tr><tr><td>Started</td><td>{}</td></tr></table>",
        r.roots
            .iter()
            .map(|x| esc(x))
            .collect::<Vec<_>>()
            .join("<br>"),
        esc(&r.areas.join(", ")),
        r.files_scanned,
        r.files_planned,
        r.files_unchanged,
        r.bytes_scanned as f64 / 1_048_576.0,
        r.records,
        r.rules_enabled,
        esc(&r.started_at)
    );
    // Categories & projects
    h.push_str("<h2>Detection categories</h2><table><tr><th>Category</th><th>Findings</th></tr>");
    for (c, n) in &s.by_category {
        let _ = write!(h, "<tr><td>{}</td><td>{n}</td></tr>", esc(c));
    }
    h.push_str("</table>");
    if !s.by_project.is_empty() {
        h.push_str("<h2>Projects</h2><table><tr><th>Project</th><th>Findings</th></tr>");
        for (p, n) in &s.by_project {
            let _ = write!(
                h,
                "<tr><td class=\"mono loc\">{}</td><td>{n}</td></tr>",
                esc(p)
            );
        }
        h.push_str("</table>");
    }
    // Findings
    h.push_str("<h2>Findings</h2><table><tr><th>Severity</th><th>Risk</th><th>Type</th><th>Masked value</th><th>Origin</th><th>Location</th></tr>");
    for f in &r.findings {
        let _ = write!(
            h,
            "<tr><td><span class=\"sev\" style=\"background:{}\">{}</span></td><td>{}</td><td>{}<br><span class=\"loc\">{}% confidence</span></td>\
<td class=\"mono\">{}</td><td>{}</td><td class=\"mono loc\">{}</td></tr>",
            sev_color(f.severity),
            f.severity.label(),
            f.risk.score,
            esc(&f.rule_name),
            f.confidence,
            esc(&f.masked),
            esc(f.origin.label()),
            esc(&f.location.editor_ref())
        );
    }
    h.push_str("</table>");
    // Remediation
    h.push_str("<h2>Remediation recommendations</h2>");
    let mut keys: Vec<String> = r.findings.iter().map(remediation_key).collect();
    keys.sort();
    keys.dedup();
    for k in keys {
        let a = remediation::advice(&k);
        let _ = write!(h, "<p><b>{}</b></p><ol>", esc(a.title_en));
        for st in a.steps_en {
            let _ = write!(h, "<li>{}</li>", esc(st));
        }
        h.push_str("</ol>");
    }
    h.push_str("<div class=\"note\"><ul>");
    for st in remediation::ALWAYS_EN {
        let _ = write!(h, "<li>{}</li>", esc(st));
    }
    h.push_str("</ul></div>");
    // Errors & limitations
    if !r.issues.is_empty() {
        let _ = write!(
            h,
            "<h2>Scan errors and skipped items ({})</h2><table><tr><th>Kind</th><th>Location</th><th>Detail</th></tr>",
            r.issues.len()
        );
        for i in r.issues.iter().take(500) {
            let _ = write!(
                h,
                "<tr><td>{:?}</td><td class=\"mono loc\">{}{}</td><td>{}</td></tr>",
                i.kind,
                esc(&i.path),
                i.line.map(|l| format!(":{l}")).unwrap_or_default(),
                esc(&i.message)
            );
        }
        h.push_str("</table>");
    }
    h.push_str(
        "<h2>Known limitations</h2><div class=\"note\"><ul>\
<li>Detection is heuristic: SecurityPassDetector cannot guarantee that every secret is found, and some findings are false positives.</li>\
<li>A finding is not proof that a credential is valid or that a third party received it. Credentials are never validated online.</li>\
<li>Confidence and risk scores are transparent heuristics, not calibrated probabilities.</li>\
<li>This report contains only masked values and metadata. File paths and project names can themselves be confidential.</li></ul></div>",
    );
    let _ = write!(
        h,
        "<footer><span>SecurityPassDetector · Designed and developed by Erik van de Blaak · www.vandeblaak.com</span><span>Generated locally · {}</span></footer></div></body></html>",
        esc(&r.finished_at)
    );
    h
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_neutralizes_formulas() {
        assert_eq!(csv_cell("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
        assert_eq!(csv_cell("+1"), "\"'+1\"");
        assert_eq!(csv_cell("@cmd"), "\"'@cmd\"");
        assert_eq!(csv_cell("a\nb"), "\"a b\"");
        assert_eq!(csv_cell("normal"), "\"normal\"");
    }

    #[test]
    fn html_escapes() {
        assert_eq!(
            esc("<script>alert('x')</script>&"),
            "&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;&amp;"
        );
    }

    #[test]
    fn uri_encoding() {
        assert_eq!(
            file_uri("C:\\Users\\a b\\x.jsonl"),
            "file:///C:/Users/a%20b/x.jsonl"
        );
        assert_eq!(file_uri("/home/a/x#1.jsonl"), "file:///home/a/x%231.jsonl");
    }
}
