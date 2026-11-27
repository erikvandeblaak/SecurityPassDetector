# Risk model

SPD keeps three properties separate and combines them into an explainable 0-100 risk score.
The score is a transparent heuristic, **not** a calibrated probability.

- **Severity** — potential impact of the credential type (rule property): critical, high, medium, low, informational.
- **Confidence** — how sure the detection is (rule base score, +10 when a validator passes, −30 for
  example-looking values). Levels: low < 40 ≤ medium < 65 ≤ high < 85 ≤ very high.
- **Exposure** — derived from where the value was found:

| Origin | Exposure | Meaning |
|---|---|---|
| User message, system context | Possibly submitted to AI | Part of a request to the model provider |
| Tool output | Tool output exposure | A tool read it and it was fed into the model context |
| Assistant output, tool call | Assistant-generated | Written by the model (may be an invented example, often copied from context) |
| File snapshot / cache | Locally detected | Only found in a local file |

Local detection is never proof that a credential is valid or that a third party received it.

## Calculation (per occurrence)

| Step | Delta |
|---|---|
| Base impact by severity | critical 68 · high 54 · medium 38 · low 20 · info 5 |
| Detection confidence | (confidence − 70) / 4 → −17 … +7 |
| Origin | user +8 · tool output +6 · system +4 · tool call +2 · file snapshot −2 · assistant −8 · unknown 0 |
| Same secret seen n times (fingerprint) | 3 × ⌊log₂ n⌋, 1 … 8 |
| In more than one session | 2 × (sessions − 1), max 6 |
| In more than one AI agent | +4 |
| Age | last 7 days +3 · older than 90 days −2 |
| User status | closed (false positive, accepted, rotated, revoked, resolved): score ÷ 5 · confirmed / rotation required: +5 |

The sum is clamped to 0-100. Levels: ≥ 80 critical, ≥ 60 high, ≥ 40 medium, ≥ 20 low, else informational.
Every finding carries its factor list, shown in the UI ("Why this risk?") and `spd findings show`.

Not yet modelled: production context (e.g. `prod` in host names), credential type-specific blast radius
beyond severity, and validity (never checked online by design).

## Security posture score

`posture = round(100 · e^(−penalty / 60))` over **open** unique secrets, where the penalty sums
25 per critical, 10 per high, 4 per medium and 1 per low (by highest risk level of the secret).
One open critical secret gives ~66, three give ~29; closing a secret (rotated, false positive, …)
removes it from the penalty.
