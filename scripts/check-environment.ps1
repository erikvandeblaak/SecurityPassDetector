# Checks the SecurityPassDetector development environment and reports what is missing.
# It never installs or changes anything.
#   pwsh scripts/check-environment.ps1
$ErrorActionPreference = 'Continue'
$ok = $true

function Report([string]$name, [bool]$good, [string]$detail, [string]$hint = '') {
    $sym = if ($good) { '[OK]  ' } else { '[MISS]' }
    $color = if ($good) { 'Green' } else { 'Yellow' }
    Write-Host ("{0} {1,-28} {2}" -f $sym, $name, $detail) -ForegroundColor $color
    if (-not $good -and $hint) { Write-Host ("       -> {0}" -f $hint) -ForegroundColor DarkGray }
    if (-not $good) { $script:ok = $false }
}

function Version-Of([string]$cmd, [string]$arg = '--version') {
    $c = Get-Command $cmd -ErrorAction SilentlyContinue
    if (-not $c) { return $null }
    try { return (& $cmd $arg 2>$null | Select-Object -First 1) } catch { return 'found' }
}

Write-Host "SecurityPassDetector — development environment check`n" -ForegroundColor Cyan

$rustc = Version-Of rustc
Report 'Rust (rustc)' ($null -ne $rustc) ($rustc ?? 'not found') 'Install rustup from https://rustup.rs (stable, MSVC toolchain)'
$cargo = Version-Of cargo
Report 'Cargo' ($null -ne $cargo) ($cargo ?? 'not found') 'Comes with rustup'
if ($IsWindows -or $env:OS -eq 'Windows_NT') {
    $host_triple = (rustc -vV 2>$null | Select-String 'host:').ToString()
    Report 'MSVC toolchain' ($host_triple -match 'msvc') ($host_triple.Trim()) 'rustup default stable-x86_64-pc-windows-msvc'
    $vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
    $vc = $null
    if (Test-Path $vswhere) { $vc = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property displayName }
    Report 'C++ Build Tools' ([bool]$vc) ($vc ?? 'not found') 'Install "Desktop development with C++" (Visual Studio Build Tools)'
    $sdk = Test-Path "${env:ProgramFiles(x86)}\Windows Kits\10\Include"
    Report 'Windows SDK' $sdk ($(if ($sdk) { 'found' } else { 'not found' })) 'Part of the C++ Build Tools workload'
    $wv = Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' -ErrorAction SilentlyContinue
    if (-not $wv) { $wv = Get-ItemProperty 'HKCU:\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' -ErrorAction SilentlyContinue }
    Report 'WebView2 runtime' ([bool]$wv) ($(if ($wv) { $wv.pv } else { 'not found' })) 'https://developer.microsoft.com/microsoft-edge/webview2/'
}
$node = Version-Of node
$nodeOk = $node -and ([int]($node.TrimStart('v').Split('.')[0]) -ge 20)
Report 'Node.js (LTS >= 20)' ([bool]$nodeOk) ($node ?? 'not found') 'Install Node.js LTS from https://nodejs.org'
$npm = Version-Of npm
Report 'npm' ($null -ne $npm) ($npm ?? 'not found') 'Comes with Node.js'
$git = Version-Of git
Report 'Git' ($null -ne $git) ($git ?? 'not found') 'https://git-scm.com'
$deny = Version-Of cargo-deny
Report 'cargo-deny (optional)' ($null -ne $deny) ($deny ?? 'not found') 'cargo install cargo-deny --locked'
$nm = Test-Path (Join-Path $PSScriptRoot '..\apps\desktop\node_modules')
Report 'Frontend dependencies' $nm ($(if ($nm) { 'installed' } else { 'not installed' })) 'cd apps/desktop; npm ci'

Write-Host ''
if ($ok) { Write-Host 'Everything needed is present.' -ForegroundColor Green; exit 0 }
Write-Host 'Some components are missing (see hints above). Nothing was installed or changed.' -ForegroundColor Yellow
exit 1
