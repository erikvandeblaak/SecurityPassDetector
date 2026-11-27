# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org)

> **Status:** pending (SignPath Foundation). Release 0.1.0 is **not** code-signed. This page describes how
> signed releases are produced once the SignPath Foundation has approved the project.

## What is signed

Only files built from this repository by the GitHub Actions workflow
[`.github/workflows/release.yml`](.github/workflows/release.yml) on GitHub-hosted runners:

| File | Contents |
|---|---|
| `spd.exe` (released as `spd-<version>-windows-x64.exe`) | command line interface |
| `securitypassdetector-desktop.exe` | desktop app (inside the installers) |
| `SecurityPassDetector_<version>_x64-setup.exe` | per-user NSIS installer |
| `SecurityPassDetector_<version>_x64_en-US.msi` | MSI installer |

Upstream components that are bundled unchanged (such as the NSIS and WiX helper libraries added by the
Tauri bundler) are not signed with this certificate. The same goes for `uninstall.exe`, which NSIS generates
inside the signed setup program and writes to the install folder. Linux packages are not code-signed.

Every signing request is checked by SignPath against the GitHub build that produced it (origin
verification) and must be approved manually for each release. The SignPath artifact configurations are kept
in [`packaging/signpath/`](packaging/signpath/). Before a release is signed, the workflow runs all tests and
the canary self-audit (`spd selftest`).

## Team and roles

| Role | Member |
|---|---|
| Committers and reviewers | [Erik van de Blaak](https://github.com/erikvandeblaak) |
| Approvers (signing requests) | [Erik van de Blaak](https://github.com/erikvandeblaak) |

Contributions from people outside the team arrive as pull requests and are reviewed before merge.
Every team member must use multi-factor authentication for GitHub and SignPath.

## Privacy policy

This program will not transfer any information to other networked systems unless specifically
requested by the user or the person installing or operating it.

The SecurityPassDetector program contains no network code at all: no account, no cloud, no telemetry, no update
checks and no online validation of credentials. See [PRIVACY.md](PRIVACY.md).

Installer: if the Microsoft Edge WebView2 runtime is missing (it is part of Windows 11), the setup.exe and
the MSI download Microsoft's WebView2 bootstrapper from `go.microsoft.com` and run it, which installs the
runtime from Microsoft; the installer sends no data about the user or the machine.

## Verifying a download

Each release lists SHA-256 checksums in `SHA256SUMS.txt`. On Windows you can check the signature in the file
properties (tab *Digital Signatures*) or with PowerShell:

```powershell
Get-AuthenticodeSignature .\SecurityPassDetector_0.1.1_x64-setup.exe | Format-List Status, SignerCertificate
```

## Reporting

Report a problem with a signed file, or a suspected misuse of the certificate, as described in
[SECURITY.md](SECURITY.md).
