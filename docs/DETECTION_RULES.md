# Detection rules

Built-in rule set version **2026.11.1**: 98 rules in 9 categories. Generated from `spd rules list --json`.

Every rule is a TOML entry in [`rules/`](../rules) (format: [rules/README.md](../rules/README.md)). Rules run behind a case-insensitive keyword prefilter (Aho-Corasick) and use the Rust `regex` engine (linear time). After a match the engine applies, in order: secret-group extraction, placeholder and code-reference filters (key/value rules), minimum entropy, validators (Luhn, IBAN mod-97 with country lengths, BSN 11-check, JWT header, Basic-auth decoding, password complexity), example/test-value confidence reduction (-30) and overlap resolution (specific token formats beat generic key/value rules; higher severity wins).

**Confidence** is a heuristic 0-100 score per rule, adjusted per match (+10 for a passing validator, -30 for example-looking values). It is not a calibrated probability.

**Deep Scan only:** rules marked *deep* (high-entropy strings) run only in Deep Scan because they produce more false positives.

**Privacy:** rules marked *privacy* detect personal or confidential data and are shown in the Privacy Center. A valid checksum does not prove that data is real.

## api-keys

| Rule | Severity | Confidence | Validator | Flags | Description |
|---|---|---:|---|---|---|
| `anthropic-api-key` — Anthropic API key | critical | 95 |  |  | Anthropic API keys grant billable access to Claude models on your account. |
| `openai-api-key` — OpenAI API key | critical | 90 |  |  | OpenAI API keys grant billable access to OpenAI models in your organization. |
| `google-api-key` — Google API key (incl. Gemini / AI Studio) | high | 90 |  |  | Google API keys can call Gemini, Maps and other Google Cloud APIs, depending on key restrictions. |
| `huggingface-token` — Hugging Face token | high | 90 |  |  | Hugging Face access tokens grant access to models, datasets and spaces. |
| `nvidia-api-key` — NVIDIA API key | high | 90 |  |  | NVIDIA NGC / build.nvidia.com API key. |
| `groq-api-key` — Groq API key | high | 90 |  |  | Groq inference API key. |
| `replicate-api-token` — Replicate API token | high | 85 |  |  | Replicate API token. |
| `perplexity-api-key` — Perplexity API key | high | 85 |  |  | Perplexity API key. |
| `xai-api-key` — xAI API key | high | 85 |  |  | xAI (Grok) API key. |
| `stripe-secret-key` — Stripe secret / restricted key | critical | 95 |  |  | Stripe secret keys can create charges and read customer data (test keys only work in test mode). |
| `slack-token` — Slack token | high | 90 |  |  | Slack bot / user / app token. |
| `slack-webhook` — Slack incoming webhook | medium | 90 |  |  | Anyone with this URL can post messages into the Slack channel. |
| `discord-webhook` — Discord webhook | medium | 90 |  |  | Anyone with this URL can post into the Discord channel. |
| `telegram-bot-token` — Telegram bot token | high | 75 |  |  | Telegram bot token; grants full control over the bot. |
| `sendgrid-api-key` — SendGrid API key | high | 95 |  |  | SendGrid key; can send e-mail on behalf of your domain. |
| `twilio-api-key` — Twilio API key SID | medium | 60 |  |  | Twilio API key SID; the matching secret is often nearby. |
| `mailgun-api-key` — Mailgun API key | high | 80 |  |  | Mailgun private API key. |
| `shopify-token` — Shopify access token | high | 95 |  |  | Shopify admin / custom app / private app token. |
| `postman-api-key` — Postman API key | medium | 90 |  |  | Postman API key; gives access to workspaces and collections (which often contain more secrets). |
| `mapbox-secret-token` — Mapbox secret token | medium | 85 |  |  | Mapbox secret (sk.) token. |
| `atlassian-api-token` — Atlassian API token | high | 90 |  |  | Atlassian (Jira / Confluence) API token. |
| `sentry-token` — Sentry auth token | medium | 90 |  |  | Sentry organization / user auth token. |

## authentication

| Rule | Severity | Confidence | Validator | Flags | Description |
|---|---|---:|---|---|---|
| `github-token` — GitHub token | critical | 95 |  |  | GitHub personal access / OAuth / app token. Grants access to repositories and possibly organizations. |
| `gitlab-token` — GitLab token | critical | 95 |  |  | GitLab personal / pipeline / deploy / runner token. |
| `bitbucket-app-password` — Bitbucket / Atlassian app password | high | 85 |  |  | Bitbucket app password / repository access token. |
| `npm-token` — npm access token | high | 95 |  |  | npm token; may allow publishing packages (supply-chain risk). |
| `npmrc-auth` — .npmrc _authToken / _auth | high | 85 |  |  | Registry credential from an .npmrc file. |
| `pypi-token` — PyPI upload token | high | 95 |  |  | PyPI API token; may allow publishing packages. |
| `dockerhub-token` — Docker Hub personal access token | high | 95 |  |  | Docker Hub access token. |
| `docker-config-auth` — Docker registry auth (config.json) | high | 80 | basic-auth |  | Base64 user:password for a container registry. |
| `nuget-api-key` — NuGet API key | high | 80 |  |  | NuGet.org API key. |
| `rubygems-api-key` — RubyGems API key | high | 95 |  |  | RubyGems API key. |
| `jwt` — JSON Web Token | high | 85 | jwt |  | Signed token; often a session or API credential until it expires. |
| `bearer-token` — Bearer token | high | 70 |  |  | HTTP Authorization bearer token. |
| `basic-auth-header` — HTTP Basic credentials | high | 80 | basic-auth |  | Base64 user:password in an Authorization header. |
| `api-key-header` — API key HTTP header | high | 75 |  |  | Credential passed in a request header (curl -H, fetch, HTTP client config). |
| `laravel-app-key` — Laravel APP_KEY | critical | 90 |  |  | Laravel encryption key. Allows decrypting cookies / encrypted data and, in some setups, remote code execution. |
| `django-secret-key` — Django SECRET_KEY | critical | 85 |  |  | Django signing key (sessions, password reset tokens, CSRF). |
| `framework-signing-secret` — Framework signing secret | high | 80 |  |  | Secret used to sign sessions, cookies, JWTs or webhooks. |
| `oauth-client-secret` — OAuth client secret / refresh token | high | 75 |  |  | OAuth client secret or token stored as a key/value pair. |
| `session-cookie` — Session cookie | medium | 60 |  |  | Session cookie value; may allow taking over a logged-in session. |

## cloud

| Rule | Severity | Confidence | Validator | Flags | Description |
|---|---|---:|---|---|---|
| `aws-access-key-id` — AWS access key ID | critical | 90 |  |  | AWS access key ID. Together with its secret access key it grants API access to your AWS account. |
| `aws-secret-access-key` — AWS secret access key | critical | 90 |  |  | AWS secret access key. |
| `aws-session-token` — AWS session token | high | 85 |  |  | Temporary AWS session token (expires, but is valid until then). |
| `azure-storage-account-key` — Azure storage account key | critical | 90 |  |  | Full access to an Azure storage account. |
| `azure-sas-signature` — Azure SAS token signature | high | 75 |  |  | Shared access signature granting scoped access to Azure storage. |
| `azure-client-secret` — Azure AD / Entra client secret | critical | 85 |  |  | Entra ID application client secret. |
| `gcp-oauth-client-secret` — Google OAuth client secret | high | 95 |  |  | Google OAuth 2.0 client secret. |
| `gcp-service-account` — Google Cloud service account key file | critical | 90 |  |  | Service account JSON key. The embedded private key is reported separately. |
| `google-oauth-access-token` — Google OAuth access token | medium | 85 |  |  | Short-lived Google OAuth access token. |
| `digitalocean-token` — DigitalOcean token | critical | 95 |  |  | DigitalOcean personal access / OAuth / refresh token. |
| `cloudflare-api-token` — Cloudflare API token | high | 70 |  |  | Cloudflare API token. |
| `cloudflare-global-api-key` — Cloudflare global API key | critical | 75 |  |  | Cloudflare global API key (full account access). |
| `hetzner-api-token` — Hetzner Cloud API token | high | 70 |  |  | Hetzner Cloud project API token. |
| `vercel-token` — Vercel token | high | 70 |  |  | Vercel access token. |
| `netlify-token` — Netlify token | high | 75 |  |  | Netlify personal access token. |
| `flyio-token` — Fly.io token | high | 85 |  |  | Fly.io API / deploy token. |

## databases

| Rule | Severity | Confidence | Validator | Flags | Description |
|---|---|---:|---|---|---|
| `db-uri-password` — Database connection URI with password | critical | 90 |  |  | A connection URI that embeds a password (database, message broker, FTP, SMTP or LDAP). |
| `jdbc-password` — JDBC URL password | critical | 85 |  |  | Password inside a JDBC connection URL. |
| `ado-connection-string-password` — Connection string Password= | critical | 80 |  |  | ADO.NET / ODBC style connection string with a password. |
| `db-password-env` — Database password environment variable | critical | 85 |  |  | Database password set through a well-known environment variable (Docker, Laravel, CI, shell). |
| `mysql-cli-password` — MySQL -p password on the command line | high | 85 |  |  | MySQL / MariaDB client invoked with an inline password (-pSECRET). |
| `redis-auth-command` — Redis AUTH / -a password | high | 75 |  |  | Redis password on the command line. |
| `laravel-db-password` — Laravel / PHP DB password | critical | 80 |  |  | Hardcoded password in a PHP array (config/database.php or similar). |

## financial

| Rule | Severity | Confidence | Validator | Flags | Description |
|---|---|---:|---|---|---|
| `credit-card` — Payment card number | high | 70 | luhn | privacy | Visa / Mastercard / Amex / Discover number that passes the Luhn check. |
| `iban` — IBAN | medium | 80 | iban | privacy | International bank account number with a valid ISO 13616 checksum. |

## infrastructure

| Rule | Severity | Confidence | Validator | Flags | Description |
|---|---|---:|---|---|---|
| `generic-secret-assignment` — Secret-looking assignment | medium | 55 |  |  | A high-entropy value assigned to a key whose name suggests a secret. |
| `high-entropy-string` — High-entropy string | low | 30 |  | deep | Random-looking string without a recognisable format (Deep Scan only). Many of these are harmless. |
| `private-ipv4` — Private IPv4 address | info | 90 |  | privacy | Internal network address (RFC 1918). Reveals network layout; not a credential. |
| `internal-hostname` — Internal hostname | info | 70 |  | privacy | Hostname on an internal-only domain. |
| `openvpn-inline-key` — OpenVPN inline key / static key | critical | 90 |  |  | OpenVPN tls-auth / tls-crypt static key. |
| `ssh-password-auth-hint` — SSH connection with password | medium | 50 |  |  | An SSH target mentioned together with a password. |

## passwords

| Rule | Severity | Confidence | Validator | Flags | Description |
|---|---|---:|---|---|---|
| `password-assignment` — Password assignment | high | 70 |  |  | A quoted value assigned to a password-like key (code, JSON, YAML, TOML, PHP, Python, JS). |
| `password-env-assignment` — Password in .env / shell | high | 70 |  |  | Unquoted password in a .env file, shell export or PowerShell $env: assignment. |
| `password-yaml` — Password in YAML / INI | high | 65 |  |  | Unquoted password in YAML, INI or properties files (docker-compose, Kubernetes, Spring). |
| `password-natural-language` — Password in a sentence | high | 65 | complex |  | A password mentioned in plain language ("the password is ...", "the password for the test server is ..."), for example in a prompt. |
| `password-cli-flag` — Password command-line flag | high | 80 |  |  | Password passed as a command-line argument (visible in shell history and process lists). |
| `password-piped-stdin` — Password piped to a command | high | 85 |  |  | A literal password echoed into sudo -S, passwd, su or docker login. |
| `sshpass` — sshpass password | high | 90 |  |  | SSH password passed via sshpass. |
| `curl-user-password` — curl -u user:password | high | 85 |  |  | HTTP Basic credentials on a curl command line. |
| `url-credentials` — Credentials in URL | high | 80 |  |  | user:password embedded in an HTTP(S) URL (git remotes, registry URLs, webhooks). |
| `powershell-securestring` — PowerShell plaintext SecureString | high | 85 |  |  | A plaintext password converted to a SecureString in a script. |
| `net-user-password` — Windows net user password | high | 75 |  |  | Password set via `net user <name> <password> /add`. |
| `php-define-password` — PHP define() password | high | 80 |  |  | Credential in a PHP define() (wp-config.php and similar). |

## personal-data

| Rule | Severity | Confidence | Validator | Flags | Description |
|---|---|---:|---|---|---|
| `email-address` — E-mail address | low | 85 |  | privacy | E-mail address (personal data under GDPR when it identifies a person). |
| `phone-nl` — Dutch phone number | low | 65 |  | privacy | Dutch mobile or landline number. |
| `phone-international` — International phone number | low | 50 |  | privacy | Phone number in international (+CC) format. |
| `bsn` — Burgerservicenummer (BSN) | high | 75 | bsn | privacy | Dutch citizen service number next to a BSN keyword and passing the 11-check. Special category under Dutch law (UAVG). |
| `passport-number-nl` — Possible passport / ID-card number | medium | 50 |  | privacy | Dutch passport / ID-card document number next to a matching keyword. |
| `salary-data` — Possible salary information | low | 40 |  | privacy | An amount next to a salary keyword (HR / recruitment data). |
| `date-of-birth` — Possible date of birth | low | 45 |  | privacy | A date next to a birth-date keyword. |

## private-keys

| Rule | Severity | Confidence | Validator | Flags | Description |
|---|---|---:|---|---|---|
| `pem-private-key` — Private key (PEM) | critical | 95 |  |  | PEM-encoded private key (RSA, EC, DSA, OpenSSH, PKCS#8, PGP). Anyone with it can impersonate the key owner. |
| `putty-private-key` — PuTTY private key | critical | 95 |  |  | PuTTY .ppk private key. |
| `wireguard-private-key` — WireGuard private key | critical | 90 |  |  | WireGuard interface private key (VPN access). |
| `age-secret-key` — age secret key | critical | 95 |  |  | age encryption secret key. |
| `kube-client-key-data` — Kubernetes client key / token | critical | 85 |  |  | Base64 client private key from a kubeconfig file (cluster access). |
| `crypto-seed-phrase` — Possible cryptocurrency seed phrase | critical | 60 |  |  | A 12-24 word phrase next to a seed / mnemonic keyword. Whoever has it controls the wallet. |
| `recovery-codes` — Possible 2FA recovery codes | high | 55 |  |  | Two-factor authentication backup codes bypass the second factor. |

## False-positive handling

Values are ignored when they are clearly not secrets: environment / template references (`${VAR}`,
`$VAR`, `%VAR%`, `{{var}}`, `process.env.X`, `os.environ`, `env('X')`), placeholders (`your_api_key`,
`changeme`, `<token>`, `xxxx`, `****`, `[REDACTED]`), type names (`string`, `bool`, `null`), function
calls and dotted identifiers (`getPassword()`, `settings.DB_PASSWORD`), ALL_CAPS references to other
variables, single repeated characters, and git SHAs / hex digests / UUIDs (entropy rule).

Example-looking values (`example`, `sample`, `dummy`, `fake`, `test123`) are **not** dropped — real
credentials do end up in tests and docs — but their confidence is lowered by 30 points.

Use exceptions (`spd exceptions add fingerprint|rule|path …` or the Rules page) for project-specific
allowlisting. Exceptions store a fingerprint, rule id or path — never a secret — and can expire.

