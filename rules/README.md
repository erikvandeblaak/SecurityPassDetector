# Detection rules

Rules are TOML files. Every built-in file in this directory is compiled into the binary; extra rules can
be loaded with `spd scan --rules <file>` or placed in `<data dir>/rules/*.toml`.

```toml
[[rule]]
id           = "example-token"       # unique, kebab-case
name         = "Example token"
category     = "api-keys"            # see docs/DETECTION_RULES.md
severity     = "high"                # critical | high | medium | low | info
confidence   = 85                    # heuristic base score 0-100 (not a calibrated probability)
regex        = '''\bexm_[A-Za-z0-9]{32}\b'''
secret_group = 0                     # capture group holding the secret (0 = whole match,
                                     # or the first group that participated when the regex has
                                     # alternatives with one group each)
keywords     = ["exm_"]              # case-insensitive prefilter; the regex only runs when one is present
entropy_min  = 0.0                   # minimum Shannon entropy (bits/char) of the secret
validator    = ""                    # "", luhn, iban, bsn, jwt, basic-auth
mask         = "edges"               # edges | prefix | label
reveal       = 4                     # visible leading characters (edges / prefix)
privacy      = false                 # true = personal / confidential data (Privacy Scan)
deep_only    = false                 # only run in Deep Scan
remediation  = "api-key"             # key in the remediation catalog
description  = "What this is and why it matters."
```

Regexes use the Rust `regex` crate (guaranteed linear time, no backtracking). Each rule is compiled
with a size limit; invalid or oversized rules are rejected by `spd rules validate`.
