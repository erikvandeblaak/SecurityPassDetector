# Build guide

## Prerequisites (Windows 11)

Run `pwsh scripts/check-environment.ps1` — it reports what is missing and installs nothing.

- Rust stable with the MSVC toolchain (`rustup default stable-x86_64-pc-windows-msvc`), Rust ≥ 1.89
- Visual Studio Build Tools with "Desktop development with C++" (includes the Windows SDK)
- Microsoft Edge WebView2 runtime (preinstalled on Windows 11)
- Node.js LTS ≥ 20 and npm, Git
- Optional: `cargo install cargo-deny --locked`

## CLI

```powershell
cargo build --release -p spd          # target\release\spd.exe
```

## Desktop app

```powershell
cd apps\desktop
npm ci
npm run tauri dev                     # development (Vite on :1420 + Rust backend)
npx tauri build --no-bundle           # release executable without installer
npx tauri build --bundles nsis,msi    # installers
```

`apps/desktop/src-tauri` is a separate Cargo workspace; run its checks from that directory.

## Release artifacts

```powershell
pwsh scripts/package-windows.ps1      # dist\: CLI, NSIS + MSI, SHA256SUMS.txt, SBOM, licenses, notes
bash scripts/package-linux.sh         # on Linux: CLI, .deb, AppImage, SHA256SUMS.txt
```

The NSIS installer installs per user into `%LOCALAPPDATA%\SecurityPassDetector` (no administrator rights,
verified 2026-11-27 from a non-elevated shell), creates a Start-menu shortcut and adds no services, scheduled
tasks or autostart entries. Application data lives separately in `%LOCALAPPDATA%\com.vandeblaak.securitypassdetector`:
uninstalling keeps it by default; the uninstaller's "Delete the application data" option, Settings → "Delete all
data" or `spd purge --yes` remove it. Silent install / uninstall: `setup.exe /S`, `uninstall.exe /S`.

The MSI is built for managed deployments. Tauri's WiX template installs per machine, which requires
administrator rights; the MSI was built but not install-tested (the NSIS setup is the recommended download).

**Code signing:** local builds are unsigned. Signed releases come from `.github/workflows/release.yml` through
SignPath (see `CODE_SIGNING_POLICY.md`; pending approval, release 0.1.0 is unsigned). Windows SmartScreen may
warn about unsigned files; verify the SHA-256 checksums.

## Linux Mint

Install the Tauri prerequisites (`libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev patchelf
build-essential curl wget file libssl-dev`), then use `scripts/package-linux.sh`. Linux packaging is prepared
but not yet validated on a Linux Mint desktop.

## macOS

Planned as a separate phase once a build and test machine is available.
