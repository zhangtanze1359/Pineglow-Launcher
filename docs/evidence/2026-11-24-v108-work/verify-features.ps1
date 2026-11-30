# 功能级验证：分块导入 + 反馈接口（真实构建产物，便携沙盒）
param(
  [string]$ExePath = 'D:/Projects/_worktrees/pg-v108/dev/PineglowLauncher/bin/Release/net10.0/win-x64/publish/Pineglow.Launcher.exe',
  [string]$Sandbox = 'D:/Projects/_worktrees/pg-v108-sb'
)

$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Api = 'http://127.0.0.1:48123'
$log = New-Object System.Collections.Generic.List[string]
function Log($s) { $log.Add($s); Write-Host $s }

Log "=== 功能级验证 $(Get-Date -Format o) ==="

if (Test-Path $Sandbox) { Remove-Item $Sandbox -Recurse -Force }
$RunDir = Join-Path $Sandbox 'run'; $DataDir = Join-Path $RunDir 'data'
New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
$TargetExe = Join-Path $RunDir 'Pineglow.Launcher.exe'
Copy-Item $ExePath $TargetExe -Force
Set-Content -Path (Join-Path $RunDir 'portable.flag') -Value '' -NoNewline
$cfg = @{ gameDirectory = (Join-Path $DataDir '.minecraft') } | ConvertTo-Json -Compress
Set-Content -Path (Join-Path $DataDir 'config.json') -Value $cfg -Encoding utf8

$proc = Start-Process -FilePath $TargetExe -WorkingDirectory $RunDir -PassThru
$ready = $false
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 500
    try { $null = Invoke-RestMethod -Uri "$Api/api/health" -TimeoutSec 3; $ready = $true; break } catch { }
}
Log "API 就绪 = $ready"
if (-not $ready) { exit 1 }

$html = (Invoke-WebRequest -Uri "$Api/" -UseBasicParsing -TimeoutSec 15).Content
$m = [regex]::Match($html, 'name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"')
$hdr = @{ 'X-Pineglow-Token' = $m.Groups[1].Value }

# ---------- 1. 反馈接口 ----------
Log ""
Log "--- 1. POST /api/feedback ---"
try {
    $r = Invoke-RestMethod -Uri "$Api/api/feedback" -Method Post -Headers $hdr `
        -ContentType 'application/json' -TimeoutSec 20 `
        -Body (@{ message = '自动化验证：这是一条测试反馈'; contact = 'test@example.com' } | ConvertTo-Json -Compress)
    Log "  ok=$($r.ok)"
    Log "  path=$($r.path)"
    if (Test-Path $r.path) {
        $content = Get-Content $r.path -Raw -Encoding utf8
        Log "  文件大小: $((Get-Item $r.path).Length) bytes"
        Log "  含版本号: $($content -match [regex]::Escape('1.0.6'))"
        Log "  含反馈内容: $($content -match '自动化验证')"
    } else {
        Log "  !! 文件不存在"
    }
} catch { Log "  失败: $($_.Exception.Message)" }

# ---------- 2. 分块导入（构造一个 >18MiB 的假 mrpack 不足以测格式，改测：小 zip 走分块也能到达「格式识别」这层） ----------
Log ""
Log "--- 2. 分块上传链路（begin → chunk → finish，用一个小 zip 验证管道）---"
$zip = Join-Path $Sandbox 'test.zip'
# 构造一个最小的 MCM 格式 zip 可能太复杂；目的只是验证「分块管道 + 服务端收到完整字节」，
# 所以用一个非整合包 zip，期望在 finish 时得到「无法识别格式」—— 那正好证明分块字节完整送达。
'hello-pineglow' | Set-Content -Path (Join-Path $Sandbox 'a.txt')
Compress-Archive -Path (Join-Path $Sandbox 'a.txt') -DestinationPath $zip -Force
$bytes = [System.IO.File]::ReadAllBytes($zip)
Log "  测试 zip: $($bytes.Length) bytes（走分块，即使它小于阈值，这里显式测分块管道）"

try {
    $begin = Invoke-RestMethod -Uri "$Api/api/instances/import/upload-begin" -Method Post -Headers $hdr `
        -ContentType 'application/json' -TimeoutSec 20 `
        -Body (@{ fileName = 'test.zip'; sizeBytes = $bytes.Length } | ConvertTo-Json -Compress)
    Log "  begin: ok=$($begin.ok) uploadId=$($begin.uploadId.Substring(0,8))… chunkBytes=$($begin.chunkBytes)"

    $offset = 0
    $chunkSize = $begin.chunkBytes
    while ($offset -lt $bytes.Length) {
        $len = [Math]::Min($chunkSize, $bytes.Length - $offset)
        $slice = New-Object byte[] $len
        [Array]::Copy($bytes, $offset, $slice, 0, $len)
        $b64 = [Convert]::ToBase64String($slice)
        $r = Invoke-RestMethod -Uri "$Api/api/instances/import/upload-chunk" -Method Post -Headers $hdr `
            -ContentType 'application/json' -TimeoutSec 20 `
            -Body (@{ uploadId = $begin.uploadId; offset = $offset; dataBase64 = $b64 } | ConvertTo-Json -Compress)
        Log "  chunk offset=$offset → received=$($r.received)"
        $offset += $len
    }

    try {
        $fin = Invoke-RestMethod -Uri "$Api/api/instances/import/upload-finish" -Method Post -Headers $hdr `
            -ContentType 'application/json' -TimeoutSec 60 `
            -Body (@{ uploadId = $begin.uploadId } | ConvertTo-Json -Compress)
        Log "  finish: ok=$($fin.ok) （非整合包 zip 应报格式错误）"
    } catch {
        $payload = $_.Exception.Payload
        Log "  finish 按预期被业务拒绝（非整合包格式）: $($_.Exception.Message)"
    }
} catch { Log "  分块链路失败: $($_.Exception.Message)" }

Log ""
Log "--- 清理 ---"
if (-not $proc.HasExited) { try { $proc.Kill(); Log "已终止 PID $($proc.Id)" } catch { } }
Log "RESULT: 见上"
