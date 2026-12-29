param(
  [string]$AppUrl = "http://localhost:4170/"
)

$ErrorActionPreference = "Stop"
$toolRoot = Join-Path $env:LOCALAPPDATA "ACHAPOT\android-build-tools"
$env:JAVA_HOME = Join-Path $toolRoot "jdk-17"
$env:ANDROID_SDK_ROOT = Join-Path $toolRoot "android-sdk"
$env:ANDROID_HOME = $env:ANDROID_SDK_ROOT
$env:PATH = "$(Join-Path $env:JAVA_HOME 'bin');$(Join-Path $env:ANDROID_SDK_ROOT 'platform-tools');$env:PATH"
$gradleWrapper = Join-Path $PSScriptRoot "gradlew.bat"
$parsedAppUrl = $null

if (-not [Uri]::TryCreate($AppUrl, [UriKind]::Absolute, [ref]$parsedAppUrl)) {
  throw "AppUrl must be an absolute URL."
}
$isLocalAppUrl = $parsedAppUrl.Scheme -eq "http" -and $parsedAppUrl.Host -eq "localhost" -and $parsedAppUrl.Port -eq 4170
$invalidAppUrl = (-not $isLocalAppUrl -and $parsedAppUrl.Scheme -ne "https") -or
  [bool]$parsedAppUrl.UserInfo -or
  [bool]$parsedAppUrl.Query -or
  [bool]$parsedAppUrl.Fragment -or
  $parsedAppUrl.AbsolutePath -ne "/"
if ($invalidAppUrl) {
  throw "AppUrl must be the local ACHAPOT URL or an HTTPS origin."
}
$normalizedAppUrl = $parsedAppUrl.GetLeftPart([System.UriPartial]::Authority) + "/"

if (-not (Test-Path -LiteralPath $gradleWrapper)) {
  throw "Gradle wrapper is missing. Run the Android setup instructions in README.md first."
}

Push-Location $PSScriptRoot
try {
  & $gradleWrapper --no-daemon assembleDebug "-PappUrl=$normalizedAppUrl"
  if ($LASTEXITCODE -ne 0) {
    throw "Gradle could not build the ACHAPOT APK."
  }

  $apkPath = Join-Path $PSScriptRoot "app\build\outputs\apk\debug\app-debug.apk"
  if (-not (Test-Path -LiteralPath $apkPath)) {
    throw "Gradle finished without creating the expected APK."
  }
  Write-Host "APK created: $apkPath"
} finally {
  Pop-Location
}
