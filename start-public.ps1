$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "Run this script in an Administrator PowerShell window. Tailscale Funnel requires administrator privileges on Windows."
}

$tailscalePath = Join-Path $env:ProgramFiles "Tailscale\tailscale.exe"
if (-not (Test-Path -LiteralPath $tailscalePath)) {
  throw "Tailscale is not installed. Install and sign in to Tailscale first."
}

$statusJson = & $tailscalePath status --json
if ($LASTEXITCODE -ne 0) {
  throw "Tailscale is not connected. Sign in to Tailscale, then run this script again."
}
$status = ($statusJson -join [Environment]::NewLine) | ConvertFrom-Json
$dnsName = ([string]$status.Self.DNSName).TrimEnd(".")
if ($status.BackendState -ne "Running" -or $dnsName -notmatch "^[A-Za-z0-9.-]+\.ts\.net$") {
  throw "Tailscale must be connected with HTTPS and MagicDNS enabled before Funnel can be started."
}

$env:APP_PUBLIC_URL = "https://$dnsName"
Write-Host "Enabling the public HTTPS endpoint at $env:APP_PUBLIC_URL"
& $tailscalePath funnel --bg 4170
if ($LASTEXITCODE -ne 0) {
  throw "Tailscale Funnel could not be enabled. Approve Funnel for this tailnet, then retry."
}

Write-Host "ACHAPOT will be public at $env:APP_PUBLIC_URL"
Write-Host "APK download: $env:APP_PUBLIC_URL/download/achapot.apk"
Write-Host "Keep this window and the laptop running for this local tunnel. Hosted deployments use Render and MongoDB Atlas instead."

$startLocal = Join-Path $PSScriptRoot "start-local.ps1"
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $startLocal
if ($LASTEXITCODE -ne 0) {
  throw "The ACHAPOT service stopped with an error."
}
