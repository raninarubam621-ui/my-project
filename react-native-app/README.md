# ACHAPOT React Native Android app

This is a native React Native Android client for the ACHAPOT PWA in the parent folder. It does not embed the PWA in a WebView. The original PWA and hosted Node/MongoDB Atlas service remain available.

## Included flows

- Customer menu, search, categories, restaurant details, cart, and checkout
- Customer and rider login/registration with the existing API
- Customer email OTP verification
- Delivery address form, MapLibre/OpenStreetMap pin selection, GPS, and photo selection
- UPI payment handoff
- Rider orders, earnings, GPS distance tracking, and seven-day shift booking
- Persistent cart, delivery details, session token, and rider preferences through AsyncStorage

## Free Render hosting

The parent folder contains `render.yaml`, which defines a free Render web service named `achapot-api` for the PWA and Node API. The API uses MongoDB Atlas as its hosted database; no database is created by Render.

To deploy:

1. Push the project to a Git repository available to Render.
2. In Render, choose **New > Blueprint** and select that repository.
3. Review the blueprint and deploy the web service.
4. In the Render dashboard, add `MONGODB_URI` as a secret environment variable using your Atlas connection string. Set `MONGODB_DATABASE` to `achapot` if it is not already present.
5. Allow Render's outbound addresses in MongoDB Atlas Network Access. If Atlas requires it, use `0.0.0.0/0` only with a strong database user password.
6. Add the Brevo SMTP environment variables required for signup email verification and daily reports. See `.env.example` and `EMAIL_SETUP.md` for the available settings.
7. Open the deployed HTTPS URL. The PWA and API use the same origin, so no separate Cloudflare configuration is required.

The React Native default is `https://achapot-api-76l7.onrender.com`, matching the deployed Blueprint service. If Render assigns a different URL, update `API_URL` in `src/config.ts` before building the APK.

Hosted product links:

- PWA and API: `https://achapot-api-76l7.onrender.com`
- Native APK: `https://github.com/raninarubam621-ui/my-project/releases/download/v1.0.0/ACHAPOT.apk`
- Render APK route: `https://achapot-api-76l7.onrender.com/download/achapot.apk`

Render's free tier can sleep and cold-start; it is not a guaranteed always-on server. Use a paid plan if continuous availability is required.

## Optional local development

The deployed app uses Render and MongoDB Atlas, not your laptop. For local development only, run `setup-database.ps1` in the parent project to configure an Atlas connection string, then start the service with `start-local.ps1`. To connect an Android emulator to that local service, set `API_URL` in `src/config.ts` to `http://10.0.2.2:4170` and rebuild.

## Install and run

Use Node.js 22.24.0 or newer, a compatible JDK, and the Android SDK.

```powershell
npm install
npm start
```

In another terminal, with an Android device or emulator connected:

```powershell
npm run android
```

## Build a debug APK

```powershell
cd android
./gradlew assembleDebug
```

On Windows, use `gradlew.bat assembleDebug`. The APK is generated at `android/app/build/outputs/apk/debug/app-debug.apk`.

For a production APK, set `ACHAPOT_KEYSTORE_PATH` and `ACHAPOT_KEYSTORE_PASSWORD` in the build environment, then run `gradlew.bat assembleRelease`. `ACHAPOT_KEY_ALIAS` and `ACHAPOT_KEY_PASSWORD` can be set separately when your keystore uses different values. Keep these credentials out of git and chat. The release APK is generated at `android/app/build/outputs/apk/release/app-release.apk`.

The app requests location permission for GPS features. Map tiles and remote dish images require internet access. UPI and Google Maps links open through Android intents.

## iOS release prerequisites

Download `GoogleService-Info.plist` from the Firebase project named `achapot` and add it to the `ios/Achapot` target in Xcode. The Android `google-services.json` is already present. Building and signing iOS requires macOS, Xcode, and an Apple Developer signing team; no iOS IPA has been produced on this Windows laptop.

## API session compatibility

The server supports the PWA's HttpOnly cookie session. Login and registration also return a `sessionToken`; the native app stores it and sends it as a Bearer token for `/api/me`, `/api/logout`, and order creation.
