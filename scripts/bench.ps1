# Runs the synthetic scan benchmark and reports throughput plus peak memory (working set).
#   pwsh scripts/bench.ps1 -SizesMB 10,100,1024
param(
    [int[]]$SizesMB = @(10, 100),
    [int]$Threads = 0
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    cargo build --release -p spd-core --example bench | Out-Host
    $exe = Join-Path $root 'target\release\examples\bench.exe'
    foreach ($mb in $SizesMB) {
        Write-Host "`n=== $mb MB ===" -ForegroundColor Cyan
        $out = [System.IO.Path]::GetTempFileName()
        $p = Start-Process -FilePath $exe -ArgumentList @("$mb", "$([Math]::Max(1, [int]($mb / 4)))", "$Threads") -NoNewWindow -PassThru -RedirectStandardOutput $out
        $peak = 0
        while (-not $p.HasExited) {
            try { $p.Refresh(); if ($p.PeakWorkingSet64 -gt $peak) { $peak = $p.PeakWorkingSet64 } } catch {}
            Start-Sleep -Milliseconds 100
        }
        Get-Content $out | Write-Host
        Remove-Item $out -ErrorAction SilentlyContinue
        Write-Host ("peak memory  : {0:N0} MB (working set, includes test-data generation)" -f ($peak / 1MB))
        if ($p.ExitCode -ne 0) { throw "benchmark failed for $mb MB" }
    }
} finally {
    Pop-Location
}
