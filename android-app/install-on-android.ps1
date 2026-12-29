$ErrorActionPreference = "Stop"
$toolRoot = Join-Path $env:LOCALAPPDATA "ACHAPOT\android-build-tools"
$adb = Join-Path $toolRoot "android-sdk\platform-tools\adb.exe"
$apkPath = Join-Path $PSScriptRoot "app\build\outputs\apk\debug\app-debug.apk"

if (-not (Test-Path -LiteralPath $adb)) {
  throw "Android platform-tools are missing. Install the Android build tools first."
}
if (-not (Test-Path -LiteralPath $apkPath)) {
  throw "APK not found. Run build-apk.ps1 first."
}
if (-not (Test-NetConnection -ComputerName 127.0.0.1 -Port 4170 -InformationLevel Quiet)) {
  throw "Start the ACHAPOT service with start-local.ps1 before opening the Android app."
}

$deviceLines = & $adb devices | Select-String "^\S+\s+device$"
if ($LASTEXITCODE -ne 0 -or $deviceLines.Count -ne 1) {
  throw "Connect exactly one Android device with USB debugging enabled, or start one emulator."
}
$serial = ($deviceLines[0].Line -split "\s+")[0]

& $adb -s $serial reverse tcp:4170 tcp:4170
if ($LASTEXITCODE -ne 0) {
  throw "Could not forward the laptop's ACHAPOT service to the Android device."
}
& $adb -s $serial install -r $apkPath
if ($LASTEXITCODE -ne 0) {
  throw "Could not install the ACHAPOT APK."
}
& $adb -s $serial shell am start -n com.achapot.app/.MainActivity
if ($LASTEXITCODE -ne 0) {
  throw "Could not launch ACHAPOT on the Android device."
}
