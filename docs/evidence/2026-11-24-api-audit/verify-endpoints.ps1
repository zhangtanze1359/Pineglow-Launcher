# 前后端对应审计：真实产物实测可疑端点
param(
  [string]$ExePath = 'D:/Projects/_worktrees/pg-audit/dev/PineglowLauncher/bin/Release/net10.0/win-x64/publish/Pineglow.Launcher.exe',
  [string]$Sandbox = 'D:/Projects/_worktrees/pg-audit-sb'
)
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Api = 'http://127.0.0.1:48123'

if (Test-Path $Sandbox) { Remove-Item $Sandbox -Recurse -Force }
$RunDir = Join-Path $Sandbox 'run'; $DataDir = Join-Path $RunDir 'data'
New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
Copy-Item $ExePath (Join-Path $RunDir 'Pineglow.Launcher.exe') -Force
Set-Content -Path (Join-Path $RunDir 'portable.flag') -Value '' -NoNewline
Set-Content -Path (Join-Path $DataDir 'config.json') -Value (@{ gameDirectory = (Join-Path $DataDir '.minecraft') } | ConvertTo-Json -Compress) -Encoding utf8

$proc = Start-Process -FilePath (Join-Path $RunDir 'Pineglow.Launcher.exe') -WorkingDirectory $RunDir -PassThru
$ready = $false
for ($i = 0; $i -lt 60; $i++) { Start-Sleep -Milliseconds 500; try { $null = Invoke-RestMethod -Uri "$Api/api/health" -TimeoutSec 3; $ready = $true; break } catch {} }
if (-not $ready) { Write-Host 'API 未就绪'; exit 1 }
$html = (Invoke-WebRequest -Uri "$Api/" -UseBasicParsing -TimeoutSec 15).Content
$m = [regex]::Match($html, 'name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"')
$hdr = @{ 'X-Pineglow-Token' = $m.Groups[1].Value }

Write-Host '=== 实测可疑端点 ==='
Write-Host ''

# 1. /api/logs/open（审计发现：前端 3 段，后端只注册 2 段）
Write-Host '--- 1. POST /api/logs/open（前端实际调用）---'
try {
    $r = Invoke-RestMethod -Uri "$Api/api/logs/open" -Method Post -Headers $hdr -ContentType 'application/json' -TimeoutSec 10 -Body '{}'
    Write-Host "  HTTP 200 ok=$($r.ok)"
} catch { Write-Host "  失败: $($_.Exception.Message)" }
Write-Host '--- 1b. POST /api/logs（后端注册的）---'
try {
    $r = Invoke-RestMethod -Uri "$Api/api/logs" -Method Post -Headers $hdr -ContentType 'application/json' -TimeoutSec 10 -Body '{}'
    Write-Host "  HTTP 200 ok=$($r.ok)"
} catch { Write-Host "  失败: $($_.Exception.Message)" }

# 2. 新分块路由
Write-Host ''
Write-Host '--- 2. POST /api/instances/import/upload-begin（新）---'
try {
    $r = Invoke-RestMethod -Uri "$Api/api/instances/import/upload-begin" -Method Post -Headers $hdr -ContentType 'application/json' -TimeoutSec 10 -Body (@{fileName='t.zip';sizeBytes=1}|ConvertTo-Json -Compress)
    Write-Host "  HTTP 200 ok=$($r.ok)"
} catch { Write-Host "  失败: $($_.Exception.Message)" }

# 3. 反馈路由
Write-Host ''
Write-Host '--- 3. GET /api/feedback/last（新）---'
try {
    $r = Invoke-RestMethod -Uri "$Api/api/feedback/last" -Headers $hdr -TimeoutSec 10
    Write-Host "  HTTP 200 ok=$($r.ok) path=$($r.path)"
} catch { Write-Host "  失败: $($_.Exception.Message)" }

# 4. GET /api/instances/shaderpacks（后端有、前端未见引用）
Write-Host ''
Write-Host '--- 4. GET /api/instances/{id}/shaderpacks（后端有、前端未引用）---'
try {
    $state = Invoke-RestMethod -Uri "$Api/api/state" -Headers $hdr -TimeoutSec 10
    $iid = $state.config.selectedInstanceId
    if (-not $iid) { $iid = $state.instances[0].id }
    $r = Invoke-RestMethod -Uri "$Api/api/instances/$iid/shaderpacks" -Headers $hdr -TimeoutSec 10
    Write-Host "  HTTP 200（返回 $($r.Count) 项）"
} catch { Write-Host "  失败: $($_.Exception.Message)" }

if (-not $proc.HasExited) { try { $proc.Kill() } catch {} }
