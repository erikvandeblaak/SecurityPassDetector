# Windows release in three steps, so code signing (SignPath) can happen between them.
#
#   Prepare   after `cargo build --release -p spd` + `npx tauri build --no-bundle`:
#             writes the binaries to sign into -OutDir (default out/unsigned-binaries).
#   Bundle    takes the (signed) binaries from -BinariesDir, builds the NSIS and MSI installers from
#             exactly those files and writes them into -OutDir (default out/unsigned-installers).
#   Finalize  takes the (signed) installers from -InstallersDir and the CLI from -BinariesDir and writes
#             the release files + SHA256SUMS.txt + SBOM + licenses + notes into -OutDir (default out/release).
#
# Why the desktop binary is prepared twice: the Tauri bundler patches the bundle type
# (__TAURI_BUNDLE_TYPE_VAR_UNK -> NSS / MSI) into the main binary while bundling. Patching a signed
# binary breaks its signature, so Prepare writes one pre-patched copy per installer type. The bundler
# then finds no marker and leaves the file byte-for-byte unchanged (checked below). SecurityPassDetector
# does not use the Tauri updater, the only consumer of that marker.
#
# -RequireSignature makes Bundle and Finalize fail unless every binary / installer carries a valid
# Authenticode signature (used in CI when SignPath is configured).
param(
    [Parameter(Mandatory)][ValidateSet('Prepare', 'Bundle', 'Finalize')][string]$Step,
    [string]$OutDir,
    [string]$BinariesDir = 'out/signed-binaries',
    [string]$InstallersDir = 'out/signed-installers',
    [switch]$RequireSignature
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$product = 'SecurityPassDetector'
$tauriRelease = 'apps/desktop/src-tauri/target/release'
$desktopExe = "$tauriRelease/securitypassdetector-desktop.exe"
$cliExe = 'target/release/spd.exe'
$version = (Get-Content apps/desktop/src-tauri/tauri.conf.json -Raw | ConvertFrom-Json).version
$marker = '__TAURI_BUNDLE_TYPE_VAR_'

function New-CleanDir([string]$Path) {
    Remove-Item -Recurse -Force $Path -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force $Path | Out-Null
}

function Set-BundleType([string]$Source, [string]$Destination, [string]$Type) {
    $bytes = [IO.File]::ReadAllBytes((Resolve-Path $Source))
    $text = [Text.Encoding]::Latin1.GetString($bytes)   # 1 byte = 1 char, offsets stay equal
    $needle = "${marker}UNK"
    $first = $text.IndexOf($needle, [StringComparison]::Ordinal)
    if ($first -lt 0 -or $text.IndexOf($needle, $first + 1, [StringComparison]::Ordinal) -ge 0) {
        throw "$Source must contain '$needle' exactly once (Tauri bundle-type marker); was it already bundled?"
    }
    $patch = [Text.Encoding]::ASCII.GetBytes("$marker$Type")
    [Array]::Copy($patch, 0, $bytes, $first, $patch.Length)
    [IO.File]::WriteAllBytes((Join-Path (Get-Location) $Destination), $bytes)
}

function Assert-Metadata([string]$Path) {
    $vi = (Get-Item $Path).VersionInfo
    if ($vi.ProductName -ne $product -or $vi.ProductVersion -ne $version) {
        throw "$Path has ProductName '$($vi.ProductName)' / ProductVersion '$($vi.ProductVersion)'; expected $product / $version"
    }
}

function Assert-Signed([string]$Path) {
    if (-not $RequireSignature) { return }
    $sig = Get-AuthenticodeSignature $Path
    if ($sig.Status -ne 'Valid') { throw "$Path is not validly signed: $($sig.Status) $($sig.StatusMessage)" }
    Write-Host "signed: $(Split-Path -Leaf $Path) - $($sig.SignerCertificate.Subject)"
}

switch ($Step) {
    'Prepare' {
        if (-not $OutDir) { $OutDir = 'out/unsigned-binaries' }
        New-CleanDir $OutDir
        foreach ($f in $cliExe, $desktopExe) { if (-not (Test-Path $f)) { throw "missing $f - build first" } }
        Copy-Item $cliExe "$OutDir/spd.exe"
        Set-BundleType $desktopExe "$OutDir/securitypassdetector-desktop-nsis.exe" 'NSS'
        Set-BundleType $desktopExe "$OutDir/securitypassdetector-desktop-msi.exe" 'MSI'
        Get-ChildItem "$OutDir/*.exe" | ForEach-Object { Assert-Metadata $_.FullName }
        Get-ChildItem $OutDir | Format-Table Name, Length
    }
    'Bundle' {
        if (-not $OutDir) { $OutDir = 'out/unsigned-installers' }
        New-CleanDir $OutDir
        foreach ($f in "$BinariesDir/spd.exe", "$BinariesDir/securitypassdetector-desktop-nsis.exe", "$BinariesDir/securitypassdetector-desktop-msi.exe") {
            if (-not (Test-Path $f)) { throw "missing $f" }
            Assert-Metadata $f
            Assert-Signed $f
        }
        Remove-Item -Recurse -Force "$tauriRelease/bundle" -ErrorAction SilentlyContinue
        Push-Location apps/desktop
        try {
            foreach ($b in @(@{ Kind = 'nsis'; Exe = 'securitypassdetector-desktop-nsis.exe' }, @{ Kind = 'msi'; Exe = 'securitypassdetector-desktop-msi.exe' })) {
                Copy-Item (Join-Path $root "$BinariesDir/$($b.Exe)") (Join-Path $root $desktopExe) -Force
                $expected = (Get-FileHash (Join-Path $root $desktopExe)).Hash
                npx tauri bundle --bundles $b.Kind
                if ($LASTEXITCODE -ne 0) { throw "tauri bundle $($b.Kind) failed" }
                if ((Get-FileHash (Join-Path $root $desktopExe)).Hash -ne $expected) {
                    throw "the bundler modified securitypassdetector-desktop.exe ($($b.Kind)); its signature would be broken"
                }
            }
        } finally { Pop-Location }
        Get-ChildItem "$tauriRelease/bundle/nsis/*.exe", "$tauriRelease/bundle/msi/*.msi" | ForEach-Object {
            Copy-Item $_.FullName $OutDir
        }
        Get-ChildItem $OutDir | Format-Table Name, Length
    }
    'Finalize' {
        if (-not $OutDir) { $OutDir = 'out/release' }
        New-CleanDir $OutDir
        $setup = @(Get-ChildItem "$InstallersDir/*-setup.exe")
        $msi = @(Get-ChildItem "$InstallersDir/*.msi")
        if ($setup.Count -ne 1 -or $msi.Count -ne 1) { throw "expected one setup.exe and one .msi in $InstallersDir" }
        Assert-Metadata $setup[0].FullName
        foreach ($f in $setup[0], $msi[0]) { Assert-Signed $f.FullName; Copy-Item $f.FullName $OutDir }
        $cli = "$BinariesDir/spd.exe"
        Assert-Metadata $cli
        Assert-Signed $cli
        Copy-Item $cli "$OutDir/spd-$version-windows-x64.exe"
        & (Join-Path $PSScriptRoot 'release-metadata.ps1') -OutDir $OutDir -Version $version -Signed:$RequireSignature
        Get-ChildItem $OutDir | Format-Table Name, Length
        if (-not $RequireSignature) { Write-Warning 'Release files are NOT code-signed (SignPath not configured).' }
    }
}
