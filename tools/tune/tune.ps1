# Tunes Clips "Search deeper with AI" with your own AI key.
#
# Safe with the key:
#  - You type the key. The screen shows only stars.
#  - It can keep the key in $HOME\.clips-tune\<service>.key, locked to your Windows account (DPAPI).
#    No other account and no other computer can read that file.
#  - It gives the key only to the tuner process, then wipes it. It never prints it or writes it in a report.
#
# Run from the repo folder:   powershell -ExecutionPolicy Bypass -File tools\tune\tune.ps1
param(
	[ValidateSet("deepseek", "openrouter")] [string]$Service = "",
	[string]$Model = "",
	[double]$Budget = 2,
	[int]$Repeats = 2,
	[string]$Compare = "",
	[switch]$ForgetKey
)
$ErrorActionPreference = "Stop"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$dir = Join-Path $HOME ".clips-tune"
New-Item -ItemType Directory -Force $dir | Out-Null

foreach ($f in "clips.json", "cases.json") {
	if (-not (Test-Path (Join-Path $dir $f))) { Write-Host "Missing $dir\$f. See tools\tune\README.md." -ForegroundColor Red; exit 1 }
}

if (-not $Service) {
	Write-Host "Which AI service?"
	Write-Host "  1  DeepSeek    (deepseek-chat, very cheap)"
	Write-Host "  2  OpenRouter  (many models; default google/gemini-2.5-flash-lite)"
	$Service = if ((Read-Host "1 or 2") -eq "2") { "openrouter" } else { "deepseek" }
}
$keyFile = Join-Path $dir "$Service.key"
if ($ForgetKey -and (Test-Path $keyFile)) { Remove-Item $keyFile; Write-Host "Removed the saved key." }

$secure = $null
if (Test-Path $keyFile) {
	try { $secure = Get-Content $keyFile | ConvertTo-SecureString } catch { $secure = $null }
	if ($secure) { Write-Host "Using your saved $Service key. (Add -ForgetKey to type a new one.)" }
}
if (-not $secure) {
	$secure = Read-Host "Paste your $Service API key (it shows as stars)" -AsSecureString
	if ($secure.Length -lt 10) { Write-Host "That key looks too short." -ForegroundColor Red; exit 1 }
	if ((Read-Host "Keep it locked to your Windows account for next time? y/n") -eq "y") {
		$secure | ConvertFrom-SecureString | Set-Content $keyFile
		Write-Host "Saved, locked: $keyFile"
	}
}

if (-not $PSBoundParameters.ContainsKey("Budget")) {
	$b = Read-Host "Most money to spend, in US dollars (Enter = $Budget)"
	if ($b) { $Budget = [double]$b }
}

Push-Location $repo
try {
	node tools/tune/build.mjs
	if ($LASTEXITCODE -ne 0) { throw "Build failed." }
	$nodeArgs = @("tools/tune/out/tune.mjs", "--dir", $dir, "--provider", $Service, "--budget", $Budget, "--repeats", $Repeats)
	if ($Model) { $nodeArgs += @("--model", $Model) }
	if ($Compare) { $nodeArgs += @("--compare", $Compare) }
	# The key goes into this process's environment only for the moment node starts, then it is wiped.
	$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
	try {
		$env:CLIPS_TUNE_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
		& node @nodeArgs
	} finally {
		Remove-Item Env:CLIPS_TUNE_KEY -ErrorAction SilentlyContinue
		[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
	}
} finally {
	Pop-Location
}
