# Volley Stats IA

Volleyball stats app for CS Hammam-Lif. You record the match on the phone, and the app writes a short report. The report model runs on the phone, so the app works without internet.

## Install on Android

1. Open the latest release on GitHub.
2. Download `VolleyStatsIA.apk`.
3. Open the file on the phone. Allow "install unknown apps" if Android asks.

## What is new in 1.1.0

- Court view: put the 6 players on the court for each set. Subs stay on the bench. The line-up turns when we win back the serve.
- Substitutions: tap a player on the court, tap "Changer", then tap the sub.
- Match report and player report as PDF files. The player report shows every skill: serve, reception, attack, block, defence and set.
- League club logos are shown next to the team names.
- The AI report is written in the app language (French, Arabic or English).
- Start screen, club green colours, and Lucide icons.
- Step-by-step guide on first start (French, Arabic, English). Open it again from Settings.

## What is new in 1.4.0

- Stats sheet, like the club's paper sheet: one row per player, with attack on reception, attack on defence, serve, reception, block and defence. It is in the Stats tab (by set or whole match) and in the match PDF.
- Attack on reception = our first attack in a rally where the opponent served. All other attacks count as attack on defence. The app finds this alone.
- The score comes from player actions. "+1 Opponent error" and "+1 Opponent point" are behind the "Point without player" button.

## What is new in 1.3.0

- New start screen: the real Mikasa ball spins in and lands on the net. The Android start screen matches it.
- Rotation analysis in Stats and in the match PDF: points won and lost in each rotation, side-out and break rates, best and weakest rotation.
- Run alert: when the opponent wins 3 points in a row, the app suggests a time-out.
- The screen stays on during a match.
- Score picture (1080 x 1350) to share on WhatsApp or Instagram, in French, Arabic or English.

## Folders

- `www/` - the built web app (copied from `VolleyStatsIA-website.zip`).
- `android/` - the Android project made with Capacitor 6.

The app source code is not in this repo. Only the built files are here.
The 1.1.0 changes are in `www/vs-extra.js`, `www/vs-theme.css`, `www/vs-icons.js` and `www/logos/`,
plus small hooks in `www/assets/index-Cv9O5NYM.js`.

Club logos belong to their clubs. The ball photo is the Mikasa ball picture from the club site. Icons: Lucide (ISC License), see `www/vendor/LUCIDE-LICENSE.txt`.

## Build the APK

You need Node.js, JDK 17 and the Android SDK.

```
npm install
npx cap sync android
cd android
./gradlew assembleDebug
```

The APK is in `android/app/build/outputs/apk/debug/app-debug.apk`.
