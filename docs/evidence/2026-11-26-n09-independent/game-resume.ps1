param([Parameter(Mandatory)][string]$Evidence)
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
$game = Join-Path $root '.qa/game'
$probe = Join-Path $root 'dev/PineglowLauncher.Tests/N09IndependentGameProbe.cs'
$marker = Join-Path $root 'dev/PineglowLauncher.Tests/bin/Release/net10.0/portable.flag'
if ((Test-Path -LiteralPath $probe) -or (Test-Path -LiteralPath $marker)) { throw 'Prior run still owns inputs' }
if (Get-NetTCPConnection -State Listen -LocalPort 48123 -ErrorAction SilentlyContinue) { throw 'Port 48123 is occupied' }
$trace = Join-Path $game 'journey.txt'
if (Test-Path -LiteralPath $trace) { Move-Item -LiteralPath $trace -Destination (Join-Path $Evidence 'game-retry-journey.txt') }
Copy-Item -LiteralPath (Join-Path $Evidence 'N09IndependentGameProbe.cs') -Destination $probe
New-Item -ItemType File -Path $marker | Out-Null
$env:TEMP = Join-Path $root '.qa/tmp'
$env:TMP = $env:TEMP
$env:APPDATA = Join-Path $root '.qa/roaming'
$env:LOCALAPPDATA = Join-Path $root '.qa/local'
$env:DOTNET_CLI_HOME = Join-Path $root '.qa/profile'
$env:NUGET_PACKAGES = 'C:/Users/Administrator/.nuget/packages'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:PINEGLOW_CURSEFORGE_BUILD_KEY = ''
$env:PINEGLOW_UI_DIR = Join-Path $root 'ui'
$env:N09_QA_GAME_ROOT = $game
$env:PATH = 'C:/Windows/System32;C:/Windows;' + $env:PATH
$env:DOTNET_CLI_UI_LANGUAGE = 'en-US'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
try {
    $begin = Get-Date
    $metadata = Join-Path $Evidence 'game-resume-meta.txt'
    "command=dotnet test dev/PineglowLauncher.Tests -c Release --filter FullyQualifiedName~N09IndependentGameProbe --logger console;verbosity=detailed --logger trx;LogFileName=n09-game-resume.trx --results-directory $Evidence" | Out-File -Encoding utf8 $metadata
    "cwd=$root; start=$($begin.ToString('o')); game=$game; resume existing partial assets" | Add-Content -Encoding utf8 $metadata
    $ErrorActionPreference = 'Continue'
    dotnet test dev/PineglowLauncher.Tests -c Release --filter 'FullyQualifiedName~N09IndependentGameProbe' --logger 'console;verbosity=detailed' --logger 'trx;LogFileName=n09-game-resume.trx' --results-directory $Evidence 2>&1 | Out-File -Encoding utf8 (Join-Path $Evidence 'game-resume-raw.txt')
    $code = $LASTEXITCODE
    "end=$((Get-Date).ToString('o')); elapsedSeconds=$(((Get-Date)-$begin).TotalSeconds); exit=$code" | Add-Content -Encoding utf8 $metadata
    if (Test-Path -LiteralPath $trace) { Copy-Item -LiteralPath $trace -Destination (Join-Path $Evidence 'game-resume-journey.txt') }
    Get-ChildItem -LiteralPath $game -File -Filter '*.log' | Copy-Item -Destination $Evidence
} finally {
    Remove-Item -LiteralPath $marker
    if ((Get-FileHash -LiteralPath $probe).Hash -eq (Get-FileHash -LiteralPath (Join-Path $Evidence 'N09IndependentGameProbe.cs')).Hash) { Remove-Item -LiteralPath $probe }
}
exit $code
