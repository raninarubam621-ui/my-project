$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$settingsPath = Join-Path $env:LOCALAPPDATA "ACHAPOT\database.json"
$settings = if (Test-Path $settingsPath) {
  Get-Content -Raw $settingsPath | ConvertFrom-Json
} else {
  @{ smtp = @{ host = ""; port = 587; secure = $false; user = ""; password = ""; from = "" } }
}

if (-not $env:MONGODB_URI -and $settings.mongoUri) {
  $env:MONGODB_URI = $settings.mongoUri
}
if (-not $env:MONGODB_URI) {
  throw "MongoDB Atlas is not configured. Run setup-database.ps1 or set MONGODB_URI before starting locally."
}
if (-not $env:MONGODB_DATABASE) {
  $env:MONGODB_DATABASE = if ($settings.database) { $settings.database } else { "achapot" }
}

if (-not $settings.otpPepper -or $settings.otpPepper.Length -lt 43) {
  $otpBytes = New-Object byte[] 32
  $otpGenerator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $otpGenerator.GetBytes($otpBytes)
  $settings | Add-Member -MemberType NoteProperty -Name otpPepper -Value ([Convert]::ToBase64String($otpBytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")) -Force
  $otpGenerator.Dispose()
  $settings | ConvertTo-Json | Set-Content -Path $settingsPath -Encoding UTF8
}
$env:OTP_PEPPER = $settings.otpPepper
if ($settings.smtp) {
  if ($settings.smtp.host) { $env:SMTP_HOST = [string]$settings.smtp.host }
  if ($settings.smtp.port) { $env:SMTP_PORT = [string]$settings.smtp.port }
  if ($null -ne $settings.smtp.secure) { $env:SMTP_SECURE = $settings.smtp.secure.ToString().ToLowerInvariant() }
  if ($settings.smtp.user) { $env:SMTP_USER = [string]$settings.smtp.user }
  if ($settings.smtp.password) { $env:SMTP_PASSWORD = [string]$settings.smtp.password }
  if ($settings.smtp.from) { $env:SMTP_FROM = [string]$settings.smtp.from }
}

$nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
$nodePath = if ($nodeCommand) { $nodeCommand.Source } else { Join-Path $env:ProgramFiles "nodejs\node.exe" }
if (-not (Test-Path $nodePath)) {
  throw "Node.js was not found. Install Node.js 22.24.0 or newer, then run this script again."
}
$npmPath = Join-Path (Split-Path -Parent $nodePath) "npm.cmd"

if (-not (Test-Path (Join-Path $PSScriptRoot "node_modules\mongodb"))) {
  & $npmPath install
  if ($LASTEXITCODE -ne 0) {
    throw "Could not install the local server dependency."
  }
}

& $nodePath (Join-Path $PSScriptRoot "server.mjs")
if ($LASTEXITCODE -ne 0) {
  throw "The ACHAPOT local service stopped with an error."
}
