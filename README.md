# Volley Stats IA

Volleyball stats app for CS Hammam-Lif. You record the match on the phone, and the app writes a short report. The report model runs on the phone, so the app works without internet.

## Install on Android

1. Open the latest release on GitHub.
2. Download `VolleyStatsIA.apk`.
3. Open the file on the phone. Allow "install unknown apps" if Android asks.

## Folders

- `www/` - the built web app (copied from `VolleyStatsIA-website.zip`).
- `android/` - the Android project made with Capacitor 6.

The app source code is not in this repo. Only the built files are here.

## Build the APK

You need Node.js, JDK 17 and the Android SDK.

```
npm install
npx cap sync android
cd android
./gradlew assembleDebug
```

The APK is in `android/app/build/outputs/apk/debug/app-debug.apk`.
