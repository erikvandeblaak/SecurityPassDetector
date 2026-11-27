# Builds Windows release artifacts into dist\:
#   - spd.exe (CLI), SecurityPassDetector NSIS setup (per-user, no admin) and MSI
#   - SHA256SUMS.txt, sbom.cdx.json (CycloneDX 1.5 from cargo metadata + package-lock),
#     THIRD_PARTY_LICENSES.md, RELEASE_NOTES.md (from CHANGELOG.md)
# Binaries are NOT code-signed (no certificate available); this is stated in the release notes.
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

    # --- SBOM (CycloneDX 1.5, minimal) -----------------------------------------------------
    $components = @()
    foreach ($manifest in @('Cargo.toml', 'apps\desktop\src-tauri\Cargo.toml')) {
        $meta = cargo metadata --format-version 1 --manifest-path $manifest | ConvertFrom-Json
        foreach ($p in $meta.packages) {
            if ($p.source -notlike 'registry*') { continue }
            $components += [ordered]@{ type = 'library'; name = $p.name; version = $p.version; purl = "pkg:cargo/$($p.name)@$($p.version)"; licenses = @(@{ expression = ($p.license ?? 'UNKNOWN') }) }
        }
    }
    $lock = Get-Content apps\desktop\package-lock.json -Raw | ConvertFrom-Json -AsHashtable
    foreach ($k in $lock.packages.Keys) {
        if (-not $k.StartsWith('node_modules/')) { continue }
        $pkg = $lock.packages[$k]
        if ($pkg.dev) { continue }
        $name = $k.Substring($k.LastIndexOf('node_modules/') + 13)
        $components += [ordered]@{ type = 'library'; name = $name; version = $pkg.version; purl = "pkg:npm/$name@$($pkg.version)"; licenses = @(@{ expression = ($pkg.license ?? 'UNKNOWN') }) }
    }
    $components = $components | Sort-Object { $_.purl } -Unique
    $sbom = [ordered]@{
        bomFormat = 'CycloneDX'; specVersion = '1.5'; version = 1
        metadata = [ordered]@{ component = [ordered]@{ type = 'application'; name = 'SecurityPassDetector'; version = $version; licenses = @(@{ license = @{ id = 'Apache-2.0' } }) } }
        components = $components
    }
    $sbom | ConvertTo-Json -Depth 8 | Set-Content (Join-Path $dist 'sbom.cdx.json') -Encoding utf8

    # --- Third-party licenses ----------------------------------------------------------------
    $lines = @('# Third-party components', '', 'Generated from cargo metadata (all resolved crates of both Cargo workspaces, including build, dev and platform-specific dependencies) and package-lock.json (npm runtime dependencies).', '', '| Component | Version | License |', '|---|---|---|')
    $lines += $components | ForEach-Object { "| $($_.name) | $($_.version) | $($_.licenses[0].expression) |" }
    $lines += '', 'Fonts: Inter and JetBrains Mono (SIL Open Font License 1.1), bundled locally.'
    $lines | Set-Content (Join-Path $dist 'THIRD_PARTY_LICENSES.md') -Encoding utf8

    # --- Release notes + checksums --------------------------------------------------------
    $notes = @("# SecurityPassDetector $version", '', '**Unsigned build:** no code-signing certificate is available yet. Verify downloads with SHA256SUMS.txt.', '')
    $notes += (Get-Content CHANGELOG.md | Select-Object -Skip 1)
    $notes | Set-Content (Join-Path $dist 'RELEASE_NOTES.md') -Encoding utf8
    Get-ChildItem $dist -File | Where-Object Name -ne 'SHA256SUMS.txt' | ForEach-Object {
        "{0}  {1}" -f (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower(), $_.Name
    } | Set-Content (Join-Path $dist 'SHA256SUMS.txt') -Encoding ascii
    Get-ChildItem $dist | Format-Table Name, Length
} finally {
    Pop-Location
}
