#!/usr/bin/env bash
# Linux (Linux Mint / Ubuntu) release artifacts: spd CLI + .deb + AppImage, with SHA256SUMS.
# Prerequisites: rustup stable, Node.js LTS, and the Tauri Linux dependencies
# (libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev patchelf build-essential).
# Not yet validated on a Linux Mint desktop (see docs/KNOWN_LIMITATIONS.md).
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
version="$(grep -m1 '^version = ' Cargo.toml | cut -d'"' -f2)"
rm -rf dist && mkdir -p dist
cargo build --release -p spd
cp target/release/spd "dist/spd-$version-linux-x64"
(cd apps/desktop && npm ci --no-audit --no-fund && npx tauri build --bundles deb,appimage)
find apps/desktop/src-tauri/target/release/bundle \( -name '*.deb' -o -name '*.AppImage' \) -exec cp {} dist/ \;
(cd dist && sha256sum * > SHA256SUMS.txt)
ls -l dist
