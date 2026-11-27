# Builds Windows release artifacts into dist\:
#   - spd.exe (CLI), SecurityPassDetector NSIS setup (per-user, no admin) and MSI
#   - SHA256SUMS.txt, sbom.cdx.json (CycloneDX 1.5 from cargo metadata + package-lock),
#     THIRD_PARTY_LICENSES.md, RELEASE_NOTES.md (from CHANGELOG.md)
# Local, UNSIGNED build. Signed releases are produced by .github/workflows/release.yml (SignPath).
#   pwsh scripts/package-windows.ps1 [-SkipDesktop]
param([switch]$SkipDesktop)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root 'dist'
Push-Location $root
try {
    $version = (Select-String -Path Cargo.toml -Pattern '^version = "(.+)"' | Select-Object -First 1).Matches[0].Groups[1].Value
    Write-Host "SecurityPassDetector $version — packaging" -ForegroundColor Cyan
    if (Test-Path $dist) { Remove-Item -Recurse -Force $dist }
    New-Item -ItemType Directory $dist | Out-Null

    cargo build --release -p spd
    if ($LASTEXITCODE) { throw 'CLI build failed' }
    Copy-Item target\release\spd.exe (Join-Path $dist "spd-$version-windows-x64.exe")

    if (-not $SkipDesktop) {
        Push-Location apps\desktop
        npm ci --no-audit --no-fund
        npx tauri build --bundles nsis,msi
        if ($LASTEXITCODE) { throw 'desktop build failed' }
        Pop-Location
        Get-ChildItem apps\desktop\src-tauri\target\release\bundle -Recurse -Include *.exe, *.msi |
            ForEach-Object { Copy-Item $_.FullName $dist }
    }

    & (Join-Path $PSScriptRoot 'release-metadata.ps1') -OutDir $dist -Version $version
    Get-ChildItem $dist | Format-Table Name, Length
} finally {
    Pop-Location
}
