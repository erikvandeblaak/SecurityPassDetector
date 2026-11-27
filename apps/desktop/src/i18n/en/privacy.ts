export const privacy = {
  title: "Privacy Center",
  subtitle: "Possible personal, financial and infrastructure data in your AI session history",
  scan: "Start Privacy Scan",
  caveat: {
    title: "These are possible findings.",
    body: "Patterns such as e-mail addresses, phone numbers, IBANs or citizen service numbers are matched on their format. A valid checksum only shows that a number is well-formed; it does not prove that it belongs to a real person or account. Review each finding in its context before you draw conclusions.",
  },
  noScan: {
    title: "No privacy scan yet",
    body: "A Privacy Scan looks only for personal, financial and infrastructure data in your local AI session history. Nothing leaves this computer.",
  },
  empty: {
    title: "No possible privacy data found",
    body: "The current results contain no findings from privacy rules. Detection is heuristic, so this is not a guarantee.",
  },
  stat: {
    total: "Privacy findings",
    unique: "{n} unique values",
    other: "{n} privacy finding(s) in other categories. View all privacy findings",
  },
  kind: {
    personal: "Personal data",
    financial: "Financial data",
    infrastructure: "Infrastructure info",
    other: "Other",
  },
  list: {
    title: "Findings by type of data",
    subtitle: "Grouped by detection rule. Select a row to open those findings",
    findings: "findings",
    more: "+{n} more",
    meta: "{unique} unique value(s) · {sessions} session(s) · {projects} project(s)",
  },
  guidance: {
    title: "GDPR / AVG guidance",
    subtitle: "General pointers for handling these findings",
    minimise: {
      title: "Share less with AI assistants",
      body: "Data minimisation (GDPR art. 5) means using no more personal data than the task needs. Use fictitious or masked data in prompts, and keep customer exports, logs and database dumps out of AI sessions.",
    },
    assess: {
      title: "Check whether the data is real",
      body: "Decide per finding whether it is real personal data, test data or a false positive. Set the status in the Findings Explorer so the result stays documented.",
    },
    special: {
      title: "Be extra careful with identifiers and sensitive data",
      body: "National identification numbers such as the Dutch BSN may only be used where the law allows it (UAVG art. 46). Health data and other special categories (GDPR art. 9), and financial details such as card numbers, call for stricter handling.",
    },
    retention: {
      title: "Do not keep it longer than needed",
      body: "Session history that contains personal data falls under storage limitation. Remove sessions you no longer need or create a redacted copy, and consider a shorter retention period in the AI tool itself.",
    },
    breach: {
      title: "Consider whether this is a data breach",
      body: "If real personal data reached a party that should not have it, this may be a personal data breach. Involve your privacy officer or DPO: a notifiable breach must be reported to the supervisory authority (in the Netherlands the Autoriteit Persoonsgegevens) within 72 hours of discovery (GDPR art. 33).",
    },
    processor: {
      title: "Know where your prompts go",
      body: "This app scans local files only and cannot see what an AI provider stored. Check your organisation's agreements with the provider (data processing agreement, retention and training settings) for data that was sent in a prompt.",
    },
    disclaimer: "General information, not legal advice. Your organisation's privacy officer or DPO decides how these rules apply to your situation.",
  },
  method: {
    title: "How privacy detection works",
    patterns: "Rules match the format of the data, supported by nearby keywords where possible.",
    checksum: "Checksums (IBAN, payment cards, BSN) reduce false positives but say nothing about whether the data is real or in use.",
    masked: "Values are masked before they reach this window; the full value is never stored or shown.",
    local: "Everything runs locally. Nothing is validated online.",
  },
};
