//! Keyed fingerprints: HMAC-SHA-256 with a random per-installation key, so the same secret can be
//! correlated across files, sessions and agents without ever storing it. A plain SHA-256 would allow
//! offline dictionary attacks on weak passwords; the key prevents that as long as it stays secret.

use hmac::{Hmac, Mac};
use sha2::Sha256;
use std::fs;
use std::io::Write;
use std::path::Path;
use zeroize::Zeroizing;

type HmacSha256 = Hmac<Sha256>;

const DOMAIN: &[u8] = b"spd-fingerprint-v1\0";

pub struct FingerprintKey {
    key: Zeroizing<[u8; 32]>,
}

impl std::fmt::Debug for FingerprintKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("FingerprintKey(<redacted>)")
    }
}

#[derive(Debug, thiserror::Error)]
pub enum KeyError {
    #[error("cannot read fingerprint key {path}: {source}")]
    Read {
        path: String,
        source: std::io::Error,
    },
    #[error("cannot write fingerprint key {path}: {source}")]
    Write {
        path: String,
        source: std::io::Error,
    },
    #[error("fingerprint key {0} is corrupt (expected 64 hex characters)")]
    Corrupt(String),
    #[error("no secure random source: {0}")]
    Random(String),
}

impl FingerprintKey {
    pub fn from_bytes(bytes: [u8; 32]) -> Self {
        FingerprintKey {
            key: Zeroizing::new(bytes),
        }
    }

    /// A fresh random key (not persisted).
    pub fn random() -> Result<Self, KeyError> {
        let mut k = [0u8; 32];
        getrandom::fill(&mut k).map_err(|e| KeyError::Random(e.to_string()))?;
        Ok(Self::from_bytes(k))
    }

    /// Load the key from `path`, creating it (user-only permissions) when missing.
    pub fn load_or_create(path: &Path) -> Result<Self, KeyError> {
        let p = path.display().to_string();
        match fs::read_to_string(path) {
            Ok(text) => {
                let text = Zeroizing::new(text);
                let bytes = hex::decode(text.trim()).map_err(|_| KeyError::Corrupt(p.clone()))?;
                let arr: [u8; 32] = bytes.try_into().map_err(|_| KeyError::Corrupt(p.clone()))?;
                Ok(Self::from_bytes(arr))
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let key = Self::random()?;
                if let Some(dir) = path.parent() {
                    fs::create_dir_all(dir).map_err(|source| KeyError::Write {
                        path: p.clone(),
                        source,
                    })?;
                }
                let mut opts = fs::OpenOptions::new();
                opts.write(true).create_new(true);
                #[cfg(unix)]
                {
                    use std::os::unix::fs::OpenOptionsExt;
                    opts.mode(0o600);
                }
                let mut f = match opts.open(path) {
                    Ok(f) => f,
                    // Another process created it first: use that one.
                    Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                        return Self::load_or_create(path);
                    }
                    Err(source) => {
                        return Err(KeyError::Write { path: p, source });
                    }
                };
                let hexed = Zeroizing::new(hex::encode(*key.key));
                f.write_all(hexed.as_bytes())
                    .and_then(|_| f.sync_all())
                    .map_err(|source| KeyError::Write {
                        path: p.clone(),
                        source,
                    })?;
                Ok(key)
            }
            Err(source) => Err(KeyError::Read { path: p, source }),
        }
    }

    fn mac(&self) -> HmacSha256 {
        // HMAC accepts keys of any length; 32 bytes cannot fail.
        match HmacSha256::new_from_slice(&*self.key) {
            Ok(m) => m,
            Err(_) => unreachable!("HMAC accepts any key length"),
        }
    }

    /// Fingerprint of a secret value: first 8 bytes of HMAC-SHA-256, hex (16 chars).
    pub fn fingerprint(&self, value: &str) -> String {
        let mut mac = self.mac();
        mac.update(DOMAIN);
        mac.update(value.as_bytes());
        hex::encode(&mac.finalize().into_bytes()[..8])
    }

    /// Keyed hash of arbitrary metadata (ids of occurrences, path keys).
    pub fn keyed_id(&self, parts: &[&str]) -> String {
        let mut mac = self.mac();
        mac.update(b"spd-id-v1\0");
        for p in parts {
            mac.update(&(p.len() as u64).to_le_bytes());
            mac.update(p.as_bytes());
        }
        hex::encode(&mac.finalize().into_bytes()[..10])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stable_and_keyed() {
        let a = FingerprintKey::from_bytes([1; 32]);
        let b = FingerprintKey::from_bytes([2; 32]);
        assert_eq!(a.fingerprint("x"), a.fingerprint("x"));
        assert_ne!(a.fingerprint("x"), b.fingerprint("x"));
        assert_ne!(a.fingerprint("x"), a.fingerprint("y"));
        assert_eq!(a.fingerprint("x").len(), 16);
        assert_ne!(a.keyed_id(&["ab", "c"]), a.keyed_id(&["a", "bc"]));
    }

    #[test]
    fn persisted_key_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("sub").join("fp.key");
        let k1 = FingerprintKey::load_or_create(&p).unwrap();
        let k2 = FingerprintKey::load_or_create(&p).unwrap();
        assert_eq!(k1.fingerprint("s"), k2.fingerprint("s"));
        std::fs::write(&p, "nothex").unwrap();
        assert!(matches!(
            FingerprintKey::load_or_create(&p),
            Err(KeyError::Corrupt(_))
        ));
    }

    #[test]
    fn debug_does_not_leak() {
        let k = FingerprintKey::from_bytes([0xAB; 32]);
        assert!(!format!("{k:?}").contains("ab"));
    }
}
