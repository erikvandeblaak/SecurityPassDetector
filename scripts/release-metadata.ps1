# Writes release metadata into -OutDir, next to the release files that are already there:
#   sbom.cdx.json (CycloneDX 1.5), THIRD_PARTY_LICENSES.md, RELEASE_NOTES.md, SHA256SUMS.txt (last).
# Used by scripts/package-windows.ps1 (local) and scripts/release-windows.ps1 -Step Finalize (CI).
param(
    [Parameter(Mandatory)][string]$OutDir,
    [Parameter(Mandatory)][string]$Version,
    [switch]$Signed
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    # --- SBOM ------------------------------------------------------------------------------
    $components = @()
    foreach ($manifest in @('Cargo.toml', 'apps/desktop/src-tauri/Cargo.toml')) {
        $meta = cargo metadata --format-version 1 --locked --manifest-path $manifest | ConvertFrom-Json
        if ($LASTEXITCODE) { throw "cargo metadata failed for $manifest" }
        foreach ($p in $meta.packages) {
            if ($p.source -notlike 'registry*') { continue }
            $components += [ordered]@{ type = 'library'; name = $p.name; version = $p.version; purl = "pkg:cargo/$($p.name)@$($p.version)"; licenses = @(@{ expression = ($p.license ?? 'UNKNOWN') }) }
        }
    }
    $lock = Get-Content apps/desktop/package-lock.json -Raw | ConvertFrom-Json -AsHashtable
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
        metadata = [ordered]@{ component = [ordered]@{ type = 'application'; name = 'SecurityPassDetector'; version = $Version; licenses = @(@{ license = @{ id = 'Apache-2.0' } }) } }
        components = $components
    }
    $sbom | ConvertTo-Json -Depth 8 | Set-Content (Join-Path $OutDir 'sbom.cdx.json') -Encoding utf8NoBOM

    # --- Third-party licenses --------------------------------------------------------------
    $lines = @('# Third-party components', '', 'Generated from cargo metadata (all resolved crates of both Cargo workspaces, including build, dev and platform-specific dependencies) and package-lock.json (npm runtime dependencies).', '', '| Component | Version | License |', '|---|---|---|')
    $lines += $components | ForEach-Object { "| $($_.name) | $($_.version) | $($_.licenses[0].expression) |" }
    $lines += '', 'Fonts: Inter and JetBrains Mono (SIL Open Font License 1.1), bundled locally.'
    $lines | Set-Content (Join-Path $OutDir 'THIRD_PARTY_LICENSES.md') -Encoding utf8NoBOM

    # --- Release notes ---------------------------------------------------------------------
    $sig = if ($Signed) {
        '**Code-signed** through SignPath (certificate by SignPath Foundation). See CODE_SIGNING_POLICY.md.'
    } else {
        '**Unsigned build:** these files are not code-signed. Verify downloads with SHA256SUMS.txt.'
    }
    $notes = @("# SecurityPassDetector $Version", '', $sig, '')
    $notes += (Get-Content CHANGELOG.md | Select-Object -Skip 1)
    $notes | Set-Content (Join-Path $OutDir 'RELEASE_NOTES.md') -Encoding utf8NoBOM

    # --- Checksums (last, so they cover everything) ----------------------------------------
    # LF line endings, so `sha256sum -c SHA256SUMS.txt` also works on Linux/macOS.
    $sums = Get-ChildItem $OutDir -File | Where-Object Name -ne 'SHA256SUMS.txt' | Sort-Object Name | ForEach-Object {
        "{0}  {1}" -f (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower(), $_.Name
    }
    [IO.File]::WriteAllText((Join-Path (Resolve-Path $OutDir) 'SHA256SUMS.txt'), (($sums -join "`n") + "`n"))
} finally {
    Pop-Location
}
