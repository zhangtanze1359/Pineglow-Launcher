# logs/open 404 修复验证（真实产物）
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Api = 'http://127.0.0.1:48123'
$Sandbox = 'D:/Projects/_worktrees/pg-logfix-sb'

if (Test-Path $Sandbox) { Remove-Item $Sandbox -Recurse -Force }
$RunDir = Join-Path $Sandbox 'run'; $DataDir = Join-Path $RunDir 'data'
New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
Copy-Item 'D:/Projects/_worktrees/pg-logfix/dev/PineglowLauncher/bin/Release/net10.0/win-x64/publish/Pineglow.Launcher.exe' (Join-Path $RunDir 'Pineglow.Launcher.exe') -Force
Set-Content -Path (Join-Path $RunDir 'portable.flag') -Value '' -NoNewline
Set-Content -Path (Join-Path $DataDir 'config.json') -Value (@{ gameDirectory = (Join-Path $DataDir '.minecraft') } | ConvertTo-Json -Compress) -Encoding utf8

$proc = Start-Process -FilePath (Join-Path $RunDir 'Pineglow.Launcher.exe') -WorkingDirectory $RunDir -PassThru
$ready = $false
for ($i = 0; $i -lt 60; $i++) { Start-Sleep -Milliseconds 500; try { $null = Invoke-RestMethod -Uri "$Api/api/health" -TimeoutSec 3; $ready = $true; break } catch {} }
if (-not $ready) { Write-Host 'API 未就绪'; exit 1 }
$html = (Invoke-WebRequest -Uri "$Api/" -UseBasicParsing -TimeoutSec 15).Content
$m = [regex]::Match($html, 'name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"')
$hdr = @{ 'X-Pineglow-Token' = $m.Groups[1].Value }

Write-Host '--- 修复前必 404 的端点 ---'
try {
    $r = Invoke-RestMethod -Uri "$Api/api/logs/open" -Method Post -Headers $hdr -ContentType 'application/json' -TimeoutSec 10 -Body '{}'
    Write-Host "POST /api/logs/open -> HTTP 200 ok=$($r.ok)  ← 已修复"
    Write-Host "VERDICT: PASS"
} catch {
    Write-Host "POST /api/logs/open -> 失败: $($_.Exception.Message)"
    Write-Host "VERDICT: FAIL"
}

if (-not $proc.HasExited) { try { $proc.Kill() } catch {} }
