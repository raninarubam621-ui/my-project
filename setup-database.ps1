$ErrorActionPreference = "Stop"

$uri = $env:MONGODB_URI
if ($uri) {
  $uriPointer = [IntPtr]::Zero
} else {
  $secureUri = Read-Host "Enter your MongoDB Atlas connection string" -AsSecureString
  $uriPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureUri)
  $uri = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($uriPointer)
}

try {
  if (-not $uri.StartsWith("mongodb://") -and -not $uri.StartsWith("mongodb+srv://")) {
    throw "The Atlas connection string must start with mongodb:// or mongodb+srv://."
  }

  $configDirectory = Join-Path $env:LOCALAPPDATA "ACHAPOT"
  New-Item -ItemType Directory -Force -Path $configDirectory | Out-Null
  $configPath = Join-Path $configDirectory "database.json"
  $settings = if (Test-Path $configPath) {
    Get-Content -Raw $configPath | ConvertFrom-Json
  } else {
    @{ smtp = @{ host = ""; port = 587; secure = $false; user = ""; password = ""; from = "" } }
  }

  $settings | Add-Member -MemberType NoteProperty -Name mongoUri -Value $uri -Force
  $settings | Add-Member -MemberType NoteProperty -Name database -Value "achapot" -Force
  if (-not $settings.otpPepper -or $settings.otpPepper.Length -lt 43) {
    $otpBytes = New-Object byte[] 32
    $otpGenerator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $otpGenerator.GetBytes($otpBytes)
    $otpPepper = [Convert]::ToBase64String($otpBytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")
    $otpGenerator.Dispose()
    $settings | Add-Member -MemberType NoteProperty -Name otpPepper -Value $otpPepper -Force
  }
  $settings | ConvertTo-Json | Set-Content -Path $configPath -Encoding UTF8
  Write-Output "MongoDB Atlas configured locally. Start the app with start-local.ps1."
} finally {
  if ($uriPointer -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($uriPointer)
  }
}
