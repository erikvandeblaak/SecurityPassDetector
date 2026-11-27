#!/usr/bin/env bash
# Linux (Linux Mint 22 / Ubuntu 24.04, x86_64) release files: .deb + AppImage of the desktop app and the
# spd CLI as a tar.gz (keeps the executable bit), with SHA256SUMS.txt and one .sha256 file per download.
# Usage: scripts/package-linux.sh [output directory, default dist]
# Prerequisites: rustup stable, Node.js 22, and the Tauri Linux dependencies
# (libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev patchelf build-essential curl wget
# file libssl-dev libxdo-dev). The files are not signed.
# Built and tested on Ubuntu 24.04 (WSL and a container); not yet validated on a Linux Mint desktop
# (see docs/KNOWN_LIMITATIONS.md).
set -euo pipefail
# linuxdeploy is itself an AppImage; without FUSE (containers, WSL, CI runners) it must self-extract.
export APPIMAGE_EXTRACT_AND_RUN=1
# WSL: Windows directories (/mnt/c/...) on PATH make linuxdeploy fail with "Permission denied".
PATH="$(printf '%s' "$PATH" | tr ':' '\n' | grep -v '^/mnt/' | paste -sd: -)"
export PATH
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
out="${1:-dist}"
version="$(grep -m1 '^version = ' Cargo.toml | cut -d'"' -f2)"
bundle=apps/desktop/src-tauri/target/release/bundle
rm -rf "$out" "$bundle"
mkdir -p "$out"

cargo build --locked --release -p spd
(cd apps/desktop && npm ci --no-audit --no-fund && npx tauri build --bundles deb,appimage)

deb="SecurityPassDetector_${version}_amd64.deb"
appimage="SecurityPassDetector_${version}_amd64.AppImage"
cli="spd-${version}-linux-x64"
cp "$bundle/deb/$deb" "$bundle/appimage/$appimage" "$out/"
chmod 0755 "$out/$appimage"

# CLI: spd + LICENSE in one directory; fixed owner and mode so the archive does not carry the build user.
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/$cli"
install -m 0755 target/release/spd "$stage/$cli/spd"
install -m 0644 LICENSE "$stage/$cli/LICENSE"
tar -C "$stage" --owner=0 --group=0 --numeric-owner -czf "$out/$cli.tar.gz" "$cli"

cd "$out"
sha256sum -- "$deb" "$appimage" "$cli.tar.gz" > SHA256SUMS.txt
for f in "$deb" "$appimage" "$cli.tar.gz"; do
    sha256sum -- "$f" > "$f.sha256"
done
sha256sum -c SHA256SUMS.txt
ls -l
echo "NOTE: unsigned build. Verify with: sha256sum -c SHA256SUMS.txt"
