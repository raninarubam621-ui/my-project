$ErrorActionPreference = "Stop"

$tailscalePath = Join-Path $env:ProgramFiles "Tailscale\tailscale.exe"
if (-not (Test-Path -LiteralPath $tailscalePath)) {
  throw "Tailscale is not installed."
}

$statusJson = & $tailscalePath status --json
if ($LASTEXITCODE -ne 0) {
  throw "Sign in to Tailscale before building the internet-connected APK."
}
$status = ($statusJson -join [Environment]::NewLine) | ConvertFrom-Json
$dnsName = ([string]$status.Self.DNSName).TrimEnd(".")
if ($status.BackendState -ne "Running" -or $dnsName -notmatch "^[A-Za-z0-9.-]+\.ts\.net$") {
  throw "Tailscale must be connected with HTTPS and MagicDNS enabled."
}

$appUrl = "https://$dnsName/"
$buildScript = Join-Path $PSScriptRoot "build-apk.ps1"
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $buildScript -AppUrl $appUrl
if ($LASTEXITCODE -ne 0) {
  throw "Could not build the internet-connected APK."
}
Write-Host "Install the APK from: $($appUrl)download/achapot.apk"
