# verify-swap-live.ps1 -- real-machine check of the "swap whole directory" script (2026-12-28)
#
# The script under test is produced by the real generator:
#   dev/PineglowLauncher/Pineglow.Launcher.Services/UpdatePackageService.cs : BuildSwapScript
# (a temp project compiles that source file via <Compile Include>, so this is the shipped code.)
#
# Scenario A (applied)      : old install -> backup, staging -> install, main exe present, state=applied
# Scenario B (verify_failed): staging has no main exe -> rollback, old install restored, state=verify_failed
#
# Runs entirely under %TEMP%; never touches a real installation directory.

$ErrorActionPreference = 'Stop'

$root = Join-Path $env:TEMP 'pg-swap-live'
if (Test-Path $root) { Remove-Item $root -Recurse -Force }
New-Item -ItemType Directory -Force $root | Out-Null

$genProject = Join-Path $env:TEMP 'pg-swap-gen\Gen.csproj'
if (-not (Test-Path $genProject)) { throw "generator project missing: $genProject" }

$script:allChecks = @()
function Check([string]$name, [bool]$ok, [string]$detail) {
    $script:allChecks += [pscustomobject]@{ name = $name; ok = $ok; detail = $detail }
    if ($ok) { Write-Host ('[OK  ] ' + $name + ' :: ' + $detail) }
    else     { Write-Host ('[FAIL] ' + $name + ' :: ' + $detail) }
}

function Scenario([string]$name, [bool]$stagingHasExe) {
    $base    = Join-Path $root $name
    $install = Join-Path $base 'install'
    $work    = Join-Path $base 'install.update'
    $staging = Join-Path $work 'staging-9.9.9'
    $backup  = Join-Path $work 'backup-9.9.9'
    $updates = Join-Path $base 'updates'
    $state   = Join-Path $updates 'apply-state.json'
    $bat     = Join-Path $work 'apply-package.bat'

    New-Item -ItemType Directory -Force $install | Out-Null
    New-Item -ItemType Directory -Force $staging | Out-Null
    New-Item -ItemType Directory -Force $updates | Out-Null

    Set-Content (Join-Path $install 'PineglowLauncher.WinUI.exe') 'OLD-EXE'
    Set-Content (Join-Path $install 'Pineglow.Launcher.Core.dll') 'OLD-CORE'

    if ($stagingHasExe) { Set-Content (Join-Path $staging 'PineglowLauncher.WinUI.exe') 'NEW-EXE' }
    Set-Content (Join-Path $staging 'Pineglow.Launcher.Core.dll') 'NEW-CORE'
    Set-Content (Join-Path $staging 'resources.pri') 'NEW-PRI'
    New-Item -ItemType Directory -Force (Join-Path $staging 'zh-CN') | Out-Null
    Set-Content (Join-Path $staging 'zh-CN\Microsoft.UI.Xaml.dll') 'NEW-LOC'

    $spec = Join-Path $base 'swap-spec.json'
    [ordered]@{
        out     = $bat
        install = $install
        staging = $staging
        backup  = $backup
        state   = $state
        version = '9.9.9'
        exe     = 'PineglowLauncher.WinUI.exe'
        restart = 'echo RESTARTED'
    } | ConvertTo-Json | Set-Content $spec -Encoding utf8

    $genOut = & dotnet run --project $genProject -- $spec
    if ($LASTEXITCODE -ne 0) { throw "generator failed: $genOut" }
    if (-not (Test-Path $bat)) { throw "generator did not write script: $bat" }

    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $swapLog = (& cmd.exe /c $bat 2>&1 | Out-String)
    $ErrorActionPreference = $prevEap

    $stateJson = ''
    if (Test-Path $state) { $stateJson = (Get-Content $state -Raw).Trim() }
    $installedExe = '(missing)'
    if (Test-Path (Join-Path $install 'PineglowLauncher.WinUI.exe')) {
        $installedExe = (Get-Content (Join-Path $install 'PineglowLauncher.WinUI.exe') -Raw).Trim()
    }

    if ($stagingHasExe) {
        Check ($name + ': state=applied') ($stateJson -match '"result":"applied"') $stateJson
        Check ($name + ': install holds the new exe') ($installedExe -eq 'NEW-EXE') $installedExe
        Check ($name + ': locale subdir came along') (Test-Path (Join-Path $install 'zh-CN\Microsoft.UI.Xaml.dll')) 'zh-CN/Microsoft.UI.Xaml.dll'
        $oldInBackup = (Test-Path (Join-Path $backup 'PineglowLauncher.WinUI.exe'))
        if ($oldInBackup) { $oldInBackup = ((Get-Content (Join-Path $backup 'PineglowLauncher.WinUI.exe') -Raw).Trim() -eq 'OLD-EXE') }
        Check ($name + ': backup keeps the old tree') $oldInBackup 'old exe inside backup'
        Check ($name + ': staging was moved away') (-not (Test-Path $staging)) $staging
        Check ($name + ': restart command ran') ($swapLog -match 'RESTARTED') 'RESTARTED'
    }
    else {
        Check ($name + ': state=verify_failed') ($stateJson -match '"result":"verify_failed"') $stateJson
        Check ($name + ': old install restored in place') ($installedExe -eq 'OLD-EXE') $installedExe
        Check ($name + ': backup was moved back') (-not (Test-Path $backup)) $backup
        Check ($name + ': broken staging removed') (-not (Test-Path $staging)) $staging
    }
}

Scenario 'A-applied' $true
Scenario 'B-verify-failed' $false

# 场景 C：安装目录被别的进程当成 cwd（真实用户从资源管理器启动时的情形）→ rename 必然失败，
# 脚本必须转入 xcopy 兜底并写 applied_copy，而不是判死。
function ScenarioLocked() {
    $base    = Join-Path $root 'C-cwd-locked'
    $install = Join-Path $base 'install'
    $work    = Join-Path $base 'install.update'
    $staging = Join-Path $work 'staging-9.9.9'
    $backup  = Join-Path $work 'backup-9.9.9'
    $updates = Join-Path $base 'updates'
    $state   = Join-Path $updates 'apply-state.json'
    $bat     = Join-Path $work 'apply-package.bat'

    New-Item -ItemType Directory -Force $install | Out-Null
    New-Item -ItemType Directory -Force $staging | Out-Null
    New-Item -ItemType Directory -Force $updates | Out-Null
    Set-Content (Join-Path $install 'PineglowLauncher.WinUI.exe') 'OLD-EXE'
    Set-Content (Join-Path $install 'Pineglow.Launcher.Core.dll') 'OLD-CORE'
    Set-Content (Join-Path $staging 'PineglowLauncher.WinUI.exe') 'NEW-EXE'
    Set-Content (Join-Path $staging 'Pineglow.Launcher.Core.dll') 'NEW-CORE'

    # 确定性锁：在安装目录内持一个**独占**文件句柄。目录里有独占句柄时 rename 必然失败
    # （比"某个进程 cwd 在这"更可靠 —— 实测 cwd 锁在本机并不阻止 rename）。
    $lockPath = Join-Path $install 'locked.bin'
    [IO.File]::WriteAllText($lockPath, 'lock')
    $lock = [IO.File]::Open($lockPath, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)

    $spec = Join-Path $base 'swap-spec.json'
    [ordered]@{
        out = $bat; install = $install; staging = $staging; backup = $backup
        state = $state; version = '9.9.9'; exe = 'PineglowLauncher.WinUI.exe'; restart = 'echo RESTARTED'
    } | ConvertTo-Json | Set-Content $spec -Encoding utf8
    $genOut = & dotnet run --project $genProject -- $spec
    if ($LASTEXITCODE -ne 0) { throw "generator failed: $genOut" }

    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $swapLog = (& cmd.exe /c $bat 2>&1 | Out-String)
    $ErrorActionPreference = $prevEap
    if ($lock) { $lock.Dispose() }
    try { Remove-Item $lockPath -Force -ErrorAction SilentlyContinue } catch { }

    $stateJson = if (Test-Path $state) { (Get-Content $state -Raw).Trim() } else { '' }
    $installedExe = if (Test-Path (Join-Path $install 'PineglowLauncher.WinUI.exe')) { (Get-Content (Join-Path $install 'PineglowLauncher.WinUI.exe') -Raw).Trim() } else { '(missing)' }

    Check 'C-cwd-locked: state=applied_copy（兜底生效）' ($stateJson -match '"result":"applied_copy"') $stateJson
    Check 'C-cwd-locked: 安装位已换成新主 exe（原地覆盖）' ($installedExe -eq 'NEW-EXE') $installedExe
    Check 'C-cwd-locked: Core dll 同步更新' ((Get-Content (Join-Path $install 'Pineglow.Launcher.Core.dll') -Raw).Trim() -eq 'NEW-CORE') 'core'
    Check 'C-cwd-locked: 目录仍在原位（没有被迫改名）' (Test-Path $install) $install
}

ScenarioLocked

$passed = @($script:allChecks | Where-Object { $_.ok }).Count
$total  = @($script:allChecks).Count
$verdict = 'FAIL'
if ($total -gt 0 -and $passed -eq $total) { $verdict = 'PASS' }

Write-Host ''
Write-Host ('SWAP-LIVE RESULT=' + $verdict + ' passed=' + $passed + '/' + $total)
@($script:allChecks | Where-Object { -not $_.ok }) | ForEach-Object { Write-Host ('  - ' + $_.name + ' :: ' + $_.detail) }

$ev = Join-Path $root 'swap-live.json'
[pscustomobject]@{
    generatedAt = (Get-Date).ToString('o')
    generator   = $genProject
    sourceFile  = 'dev/PineglowLauncher/Pineglow.Launcher.Services/UpdatePackageService.cs'
    checks      = $script:allChecks
    verdict     = $verdict
    passed      = $passed
    total       = $total
} | ConvertTo-Json -Depth 6 | Set-Content $ev -Encoding utf8
Write-Host ('evidence=' + $ev)

if ($verdict -ne 'PASS') { exit 1 }
