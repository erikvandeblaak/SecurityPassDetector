//! Local, predefined remediation advice per credential type (English and Dutch). Nothing here is
//! executed automatically; SecurityPassDetector never contacts a provider.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct Advice {
    pub key: &'static str,
    pub title_en: &'static str,
    pub title_nl: &'static str,
    pub steps_en: &'static [&'static str],
    pub steps_nl: &'static [&'static str],
}

/// Shown for every finding.
pub const ALWAYS_EN: &[&str] = &[
    "Deleting or editing the local transcript does NOT revoke the credential: it was already part of a conversation with the AI provider. Rotate or revoke it first.",
    "After rotating, edit or delete the transcript locally (close the agent session first and make a backup), or lower Claude Code's cleanupPeriodDays so old transcripts are removed sooner.",
    "Keep secrets out of future sessions: use environment variables or a secret manager, and deny reads of .env files in the agent's permission settings.",
];
pub const ALWAYS_NL: &[&str] = &[
    "Het lokale transcript verwijderen of aanpassen trekt de credential NIET in: die is al onderdeel geweest van een gesprek met de AI-provider. Roteer of trek hem eerst in.",
    "Pas daarna het transcript lokaal aan of verwijder het (sluit eerst de agent-sessie en maak een backup), of verlaag cleanupPeriodDays van Claude Code zodat oude transcripts sneller verdwijnen.",
    "Houd secrets uit toekomstige sessies: gebruik environment variables of een secret manager en blokkeer het lezen van .env-bestanden in de permissie-instellingen van de agent.",
];

pub const CATALOG: &[Advice] = &[
    Advice {
        key: "api-key",
        title_en: "Revoke and replace the API key",
        title_nl: "Trek de API-key in en vervang hem",
        steps_en: &[
            "Revoke the key in the provider's dashboard.",
            "Create a new key with the minimum scope needed.",
            "Update applications and CI secrets that use it.",
            "Review the provider's usage / billing logs for unexpected activity.",
        ],
        steps_nl: &[
            "Trek de key in via het dashboard van de provider.",
            "Maak een nieuwe key met minimaal benodigde rechten.",
            "Werk applicaties en CI-secrets bij die de key gebruiken.",
            "Controleer gebruiks- en factuurlogs van de provider op onverwachte activiteit.",
        ],
    },
    Advice {
        key: "aws",
        title_en: "Deactivate the AWS access key",
        title_nl: "Deactiveer de AWS access key",
        steps_en: &[
            "In IAM, deactivate and then delete the access key.",
            "Create a new key (prefer short-lived credentials via IAM Identity Center / roles).",
            "Check CloudTrail for API calls made with the old key.",
            "Look for unexpected resources (EC2, Lambda, IAM users) in all regions.",
        ],
        steps_nl: &[
            "Deactiveer en verwijder de access key in IAM.",
            "Maak een nieuwe key (bij voorkeur kortlevende credentials via IAM Identity Center / rollen).",
            "Controleer CloudTrail op API-calls met de oude key.",
            "Zoek in alle regio's naar onverwachte resources (EC2, Lambda, IAM-users).",
        ],
    },
    Advice {
        key: "azure",
        title_en: "Rotate the Azure credential",
        title_nl: "Roteer de Azure-credential",
        steps_en: &[
            "Regenerate the storage account key / delete the client secret or SAS policy.",
            "Update dependent services and Key Vault entries.",
            "Review Azure Activity Log and sign-in logs.",
        ],
        steps_nl: &[
            "Genereer de storage account key opnieuw / verwijder het client secret of SAS-beleid.",
            "Werk afhankelijke services en Key Vault-items bij.",
            "Controleer het Azure Activity Log en de sign-in logs.",
        ],
    },
    Advice {
        key: "gcp",
        title_en: "Disable the Google Cloud credential",
        title_nl: "Schakel de Google Cloud-credential uit",
        steps_en: &[
            "Disable and delete the service account key or reset the OAuth client secret.",
            "Prefer workload identity federation over key files.",
            "Review Cloud Audit Logs for the service account.",
        ],
        steps_nl: &[
            "Schakel de service-account-key uit en verwijder hem, of reset het OAuth client secret.",
            "Gebruik bij voorkeur workload identity federation in plaats van key-bestanden.",
            "Controleer de Cloud Audit Logs van het service account.",
        ],
    },
    Advice {
        key: "github",
        title_en: "Revoke the GitHub token",
        title_nl: "Trek het GitHub-token in",
        steps_en: &[
            "Revoke the token under Settings → Developer settings (or the app installation).",
            "Create a fine-grained token with minimal repository access if still needed.",
            "Check the security log and audit log for activity with the token.",
        ],
        steps_nl: &[
            "Trek het token in via Settings → Developer settings (of de app-installatie).",
            "Maak zo nodig een fine-grained token met minimale repository-toegang.",
            "Controleer security log en audit log op activiteit met het token.",
        ],
    },
    Advice {
        key: "package-registry",
        title_en: "Revoke the registry token",
        title_nl: "Trek het registry-token in",
        steps_en: &[
            "Revoke the token in the registry account (npm, PyPI, Docker Hub, NuGet, RubyGems).",
            "Check recently published versions of your packages for tampering.",
            "Enable 2FA / trusted publishing for releases.",
        ],
        steps_nl: &[
            "Trek het token in bij het registry-account (npm, PyPI, Docker Hub, NuGet, RubyGems).",
            "Controleer recent gepubliceerde versies van je pakketten op manipulatie.",
            "Zet 2FA / trusted publishing aan voor releases.",
        ],
    },
    Advice {
        key: "database",
        title_en: "Change the database password",
        title_nl: "Wijzig het databasewachtwoord",
        steps_en: &[
            "Change the password of the database user (and every place it is configured).",
            "Check whether the database is reachable from the internet; restrict network access.",
            "Review database access logs for unknown clients.",
            "If the data contains personal data, assess whether this is a reportable data breach.",
        ],
        steps_nl: &[
            "Wijzig het wachtwoord van de databasegebruiker (en overal waar het is geconfigureerd).",
            "Controleer of de database vanaf internet bereikbaar is; beperk netwerktoegang.",
            "Controleer toegangslogs van de database op onbekende clients.",
            "Bevat de database persoonsgegevens, beoordeel dan of er sprake is van een meldplichtig datalek.",
        ],
    },
    Advice {
        key: "password",
        title_en: "Change the password",
        title_nl: "Wijzig het wachtwoord",
        steps_en: &[
            "Change the password on the affected system and anywhere it was reused.",
            "Enable multi-factor authentication where possible.",
            "Review recent logins.",
        ],
        steps_nl: &[
            "Wijzig het wachtwoord op het betreffende systeem en overal waar het hergebruikt is.",
            "Zet waar mogelijk multi-factor-authenticatie aan.",
            "Controleer recente logins.",
        ],
    },
    Advice {
        key: "ssh",
        title_en: "Replace SSH credentials",
        title_nl: "Vervang de SSH-credentials",
        steps_en: &[
            "Change the SSH password or disable password authentication.",
            "Prefer key-based authentication with a passphrase.",
            "Review auth logs (e.g. /var/log/auth.log) for logins.",
        ],
        steps_nl: &[
            "Wijzig het SSH-wachtwoord of schakel wachtwoordauthenticatie uit.",
            "Gebruik bij voorkeur sleutel-authenticatie met passphrase.",
            "Controleer auth-logs (bijv. /var/log/auth.log) op logins.",
        ],
    },
    Advice {
        key: "private-key",
        title_en: "Replace the key pair",
        title_nl: "Vervang het sleutelpaar",
        steps_en: &[
            "Generate a new key pair.",
            "Remove the old public key everywhere it is trusted (authorized_keys, Git hosting, servers, VPN peers).",
            "Revoke the certificate if the key belonged to a TLS certificate.",
            "Review logins / connections that used the old key.",
        ],
        steps_nl: &[
            "Genereer een nieuw sleutelpaar.",
            "Verwijder de oude publieke sleutel overal waar die vertrouwd wordt (authorized_keys, Git-hosting, servers, VPN-peers).",
            "Trek het certificaat in als de sleutel bij een TLS-certificaat hoorde.",
            "Controleer logins / verbindingen met de oude sleutel.",
        ],
    },
    Advice {
        key: "kubernetes",
        title_en: "Rotate the cluster credential",
        title_nl: "Roteer de cluster-credential",
        steps_en: &[
            "Revoke the client certificate or service account token.",
            "Issue a new kubeconfig with least privilege.",
            "Review the API server audit log.",
        ],
        steps_nl: &[
            "Trek het clientcertificaat of service-account-token in.",
            "Geef een nieuwe kubeconfig uit met minimale rechten.",
            "Controleer de audit log van de API-server.",
        ],
    },
    Advice {
        key: "seed-phrase",
        title_en: "Move the funds to a new wallet",
        title_nl: "Verplaats de tegoeden naar een nieuwe wallet",
        steps_en: &[
            "Treat the wallet as compromised: create a new wallet with a new seed phrase offline.",
            "Transfer all funds immediately.",
            "Never type a seed phrase into an AI tool.",
        ],
        steps_nl: &[
            "Beschouw de wallet als gecompromitteerd: maak offline een nieuwe wallet met een nieuwe seed phrase.",
            "Verplaats alle tegoeden direct.",
            "Typ nooit een seed phrase in een AI-tool.",
        ],
    },
    Advice {
        key: "recovery-codes",
        title_en: "Regenerate the recovery codes",
        title_nl: "Genereer nieuwe herstelcodes",
        steps_en: &[
            "Regenerate the 2FA recovery codes (this invalidates the old ones).",
            "Review account sessions and sign out other devices.",
        ],
        steps_nl: &[
            "Genereer nieuwe 2FA-herstelcodes (de oude worden daarmee ongeldig).",
            "Controleer actieve sessies en log andere apparaten uit.",
        ],
    },
    Advice {
        key: "session-token",
        title_en: "Invalidate the session / token",
        title_nl: "Maak de sessie / het token ongeldig",
        steps_en: &[
            "Sign out / revoke the session or token at the issuer.",
            "If it is a JWT signed by your service, rotate the signing key when it may have leaked too.",
            "Check for activity with the token until its expiry time.",
        ],
        steps_nl: &[
            "Log uit / trek de sessie of het token in bij de uitgever.",
            "Is het een JWT van je eigen service, roteer dan ook de signing key als die mogelijk is gelekt.",
            "Controleer activiteit met het token tot de vervaltijd.",
        ],
    },
    Advice {
        key: "oauth",
        title_en: "Reset the OAuth credential",
        title_nl: "Reset de OAuth-credential",
        steps_en: &[
            "Reset the client secret / revoke the refresh token at the identity provider.",
            "Update the applications that use it.",
            "Review granted consents and token usage.",
        ],
        steps_nl: &[
            "Reset het client secret / trek het refresh token in bij de identity provider.",
            "Werk de applicaties bij die het gebruiken.",
            "Controleer verleende toestemmingen en tokengebruik.",
        ],
    },
    Advice {
        key: "framework-secret",
        title_en: "Rotate the application secret",
        title_nl: "Roteer het applicatiegeheim",
        steps_en: &[
            "Generate a new key (e.g. `php artisan key:generate`, a new Django SECRET_KEY).",
            "Plan for side effects: existing sessions, signed URLs and encrypted values become invalid.",
            "Check whether the secret was ever committed to Git.",
        ],
        steps_nl: &[
            "Genereer een nieuwe sleutel (bijv. `php artisan key:generate`, een nieuwe Django SECRET_KEY).",
            "Houd rekening met bijwerkingen: bestaande sessies, signed URL's en versleutelde waarden worden ongeldig.",
            "Controleer of het geheim ooit in Git is gecommit.",
        ],
    },
    Advice {
        key: "webhook",
        title_en: "Regenerate the webhook URL",
        title_nl: "Genereer een nieuwe webhook-URL",
        steps_en: &[
            "Delete the webhook / incoming integration and create a new one.",
            "Update the systems that post to it.",
        ],
        steps_nl: &[
            "Verwijder de webhook / integratie en maak een nieuwe aan.",
            "Werk de systemen bij die erheen posten.",
        ],
    },
    Advice {
        key: "financial",
        title_en: "Handle payment data",
        title_nl: "Behandel betaalgegevens",
        steps_en: &[
            "If this is a real card number: contact the card issuer.",
            "Payment card data must not be stored outside PCI-DSS scope; remove local copies.",
            "Follow your organization's incident response process.",
        ],
        steps_nl: &[
            "Is dit een echt kaartnummer: neem contact op met de kaartuitgever.",
            "Betaalkaartgegevens mogen niet buiten PCI-DSS-scope worden opgeslagen; verwijder lokale kopieën.",
            "Volg het incidentresponsproces van je organisatie.",
        ],
    },
    Advice {
        key: "personal-data",
        title_en: "Assess the personal data exposure",
        title_nl: "Beoordeel de blootstelling van persoonsgegevens",
        steps_en: &[
            "Determine whose data it is and whether processing by an AI provider was allowed (GDPR).",
            "Involve your privacy officer / DPO; a data breach may be reportable within 72 hours.",
            "Remove local copies that are no longer needed.",
        ],
        steps_nl: &[
            "Bepaal van wie de gegevens zijn en of verwerking door een AI-provider was toegestaan (AVG).",
            "Betrek je privacy officer / FG; een datalek kan binnen 72 uur meldplichtig zijn.",
            "Verwijder lokale kopieën die niet meer nodig zijn.",
        ],
    },
    Advice {
        key: "infrastructure",
        title_en: "Review infrastructure exposure",
        title_nl: "Beoordeel blootstelling van infrastructuur",
        steps_en: &[
            "Internal addresses are not credentials, but they help attackers map your network.",
            "Check whether the conversation also contained credentials for these systems.",
        ],
        steps_nl: &[
            "Interne adressen zijn geen credentials, maar helpen aanvallers je netwerk in kaart te brengen.",
            "Controleer of het gesprek ook credentials voor deze systemen bevatte.",
        ],
    },
    Advice {
        key: "confidential",
        title_en: "Handle confidential information",
        title_nl: "Behandel vertrouwelijke informatie",
        steps_en: &[
            "Check whether sharing this with an AI provider was allowed by policy or contract.",
            "Inform the information owner if required.",
        ],
        steps_nl: &[
            "Controleer of delen met een AI-provider was toegestaan volgens beleid of contract.",
            "Informeer zo nodig de eigenaar van de informatie.",
        ],
    },
    Advice {
        key: "generic",
        title_en: "Verify and rotate if real",
        title_nl: "Controleer en roteer indien echt",
        steps_en: &[
            "Open the location and decide whether the value is a real secret.",
            "If it is: rotate it at its issuer. If not: mark it as a false positive.",
        ],
        steps_nl: &[
            "Open de locatie en beoordeel of de waarde een echt geheim is.",
            "Zo ja: roteer hem bij de uitgever. Zo nee: markeer als false positive.",
        ],
    },
];

pub fn advice(key: &str) -> &'static Advice {
    CATALOG
        .iter()
        .find(|a| a.key == key)
        .unwrap_or(&CATALOG[CATALOG.len() - 1])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_rule_has_advice() {
        let rs = crate::rules::RuleSet::builtin().unwrap();
        for r in rs.rules() {
            assert!(
                CATALOG.iter().any(|a| a.key == r.remediation),
                "rule {} uses unknown remediation '{}'",
                r.id,
                r.remediation
            );
        }
        for a in CATALOG {
            assert_eq!(a.steps_en.len(), a.steps_nl.len(), "{}", a.key);
        }
    }
}
