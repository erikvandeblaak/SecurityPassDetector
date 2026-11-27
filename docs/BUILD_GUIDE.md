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

The NSIS installer installs per user (no administrator rights) and adds no background services or autostart.
Uninstalling keeps `%LOCALAPPDATA%\SecurityPassDetector`; remove it via Settings → "Delete all data" or
`spd purge --yes` first if desired.

**Code signing:** builds are unsigned (no certificate available). Windows SmartScreen may warn; verify the
SHA-256 checksums.

## Linux Mint

Install the Tauri prerequisites (`libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev patchelf
build-essential curl wget file libssl-dev`), then use `scripts/package-linux.sh`. Linux packaging is prepared
but not yet validated on a Linux Mint desktop.

## macOS

Planned as a separate phase once a build and test machine is available.
