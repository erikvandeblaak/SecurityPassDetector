//! # spd-core — the SecurityPassDetector scan engine
//!
//! Local, read-only analysis of AI coding agent session history (Claude Code, OpenAI Codex) for
//! secrets and personal data. Independent of any UI: used by the `spd` CLI and the desktop app.
//!
//! Security invariants (enforced by tests):
//! * Source files are opened read-only and are never modified.
//! * Full secret values never leave the scanning function: findings carry a masked form and a
//!   keyed HMAC fingerprint only. Nothing is written to logs.
//! * Agent credential stores (`.credentials.json`, `auth.json`) are never read.
//! * Symlinks / junctions are not followed; all inputs are bounded.
//! * No network access.

#![cfg_attr(test, allow(clippy::unwrap_used))]

pub mod detect;
pub mod fingerprint;
pub mod jsonscan;
pub mod mask;
pub mod model;
pub mod paths;
pub mod quality;
pub mod redact;
pub mod remediation;
pub mod report;
pub mod risk;
pub mod rules;
pub mod scan;
pub mod scanfile;
pub mod sources;
pub mod store;
pub mod testdata;
pub mod time;
pub mod validate;

pub use model::*;
