# ACHAPOT Android APK

The APK is a thin WebView wrapper around the editable ACHAPOT files in the parent folder. The development APK loads `http://localhost:4170/`; an internet APK can load the laptop's public Tailscale HTTPS URL.

## Internet use without USB debugging

Tailscale Funnel provides public HTTPS without buying a domain or configuring router port forwarding. Anyone with the URL can reach ACHAPOT. For this legacy laptop-hosted workflow, the laptop must remain awake and connected to the internet, and its ACHAPOT service must be configured with MongoDB Atlas. For a laptop-independent deployment, use the Render service instead.

1. Sign in to Tailscale on the laptop and enable HTTPS/MagicDNS for the tailnet.
2. Run `powershell -NoProfile -ExecutionPolicy Bypass -File .\android-app\build-public-apk.ps1`.
3. Open **Administrator PowerShell** in the project folder and run `powershell -NoProfile -ExecutionPolicy Bypass -File .\start-public.ps1`. Approve Funnel in the browser if prompted; leave this window open.
4. On the Android phone, open the printed `https://…ts.net/download/achapot.apk` link, download the APK, and install it. Android may ask you to allow installs from that browser.

No USB debugging or ADB connection is needed. The APK is built with the current Tailscale URL. Rebuild it if the laptop's Tailscale URL changes.

## Local development install

1. Start the laptop service with `powershell -NoProfile -ExecutionPolicy Bypass -File ..\start-local.ps1`.
2. Connect an Android device by USB, enable USB debugging, and approve the laptop prompt.
3. Run `powershell -NoProfile -ExecutionPolicy Bypass -File .\build-apk.ps1`, then `powershell -NoProfile -ExecutionPolicy Bypass -File .\install-on-android.ps1`.

This development workflow uses ADB reverse forwarding. Keep the device connected and the laptop service running while using the local APK.

## Editing

Edit `..\index.html`, `..\manifest.webmanifest`, or `..\service-worker.js` on the laptop, then refresh ACHAPOT on Android. These web changes do not require rebuilding the APK. Restart the running server after changing `..\server.mjs`. Rebuild the APK after changing the Android wrapper or its Gradle configuration.

The current native Android app is in `..\react-native-app`. This directory is retained only for the legacy WebView wrapper; rider assignments and payment status come from the hosted ACHAPOT API.

Android build tools are installed under `%LOCALAPPDATA%\ACHAPOT\android-build-tools`; the generated debug APK is `app\build\outputs\apk\debug\app-debug.apk`.
