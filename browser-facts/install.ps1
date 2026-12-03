$ErrorActionPreference = "Stop"
$src = Split-Path -Parent $MyInvocation.MyCommand.Path
$pluginLink = "D:\AntigravityData\published-plugins\browser-facts"
$skillLink = Join-Path $env:USERPROFILE ".agents\skills\browser-facts"
$skillTarget = Join-Path $src "skills\browser-facts"
$backup = Join-Path $env:USERPROFILE ".dsh\backups\2026-12-03-browser-facts"
New-Item -ItemType Directory -Force -Path $backup | Out-Null

function Ensure-Junction([string]$link, [string]$target) {
    if (Test-Path -LiteralPath $link) {
        $item = Get-Item -LiteralPath $link -Force
        $existing = $item.Target
        if ($existing -is [array]) { $existing = $existing[0] }
        if ($existing -and ([IO.Path]::GetFullPath($existing).TrimEnd("\") -eq [IO.Path]::GetFullPath($target).TrimEnd("\"))) {
            Write-Output "junction ok: $link"
            return
        }
        throw "path exists and is not the expected junction: $link"
    }
    $out = cmd /c mklink /J "$link" "$target"
    if ($LASTEXITCODE -ne 0) { throw "mklink failed: $link -> $target`n$out" }
    Write-Output "junction created: $link"
}

Ensure-Junction $pluginLink $src
Ensure-Junction $skillLink $skillTarget

node (Join-Path $src "install-config.mjs")
if ($LASTEXITCODE -ne 0) { throw "config patch failed" }

powershell -NoProfile -ExecutionPolicy Bypass -File "D:\claude-plugins\skills-sync\skills-sync.ps1" -Apply
if ($LASTEXITCODE -ne 0) { throw "skills-sync failed" }
Write-Output "browser-facts installed. Restart Antigravity and DeepSeek Harness."
