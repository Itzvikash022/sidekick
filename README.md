# Sidekick

Private, offline-first personal app for money, tasks and goals, and health habits. Local SQLite only, PIN and biometric lock, optional on-demand Gemini coach. Built with Expo (React Native).

## Get the APK automatically

1. Create a GitHub repository and push this folder to the `main` branch.
2. Open the **Actions** tab. The **Build APK** workflow runs on every push (about 10 to 15 minutes the first time).
3. When it finishes, the APK is attached to a new GitHub Release. Direct link, always the newest build:

   `https://github.com/<your-user>/<your-repo>/releases/latest/download/sidekick.apk`

   (Repository must be public for that link to work without signing in. For a private repo, open the Release page while logged in.)
4. On your phone, open the link, download, and allow "install unknown apps" for your browser. Later builds install over the old one and keep your data.

No secrets are needed. Release builds are signed with the standard Expo debug key, which is fine for personal sideloading.

## Run locally

```
npm install
npx expo prebuild --platform android
npx expo run:android      # needs Android Studio / a device
```

## What is inside

- `src/db.js` SQLite schema (versioned with `PRAGMA user_version`), queries, bill threshold logic
- `src/screens/` Today, Money (wallets, split payments, bills, dues), Goals (tasks and goals), Health, Coach, Settings, Lock
- `src/ai.js` builds compact summaries per request and calls Gemini (`x-goog-api-key` header, model editable in Settings)
- `src/backup.js` export to a versioned JSON file via the share sheet (send to Gmail or Drive), import with automatic safety copy
- `src/notify.js` local notifications for flagged bills and balance shortfall
- `.github/workflows/build-apk.yml` the pipeline

## Notes

- The PIN and Gemini key live in the device secure store and are never exported.
- Bill alerts are evaluated when data changes and when the app opens; due-date reminders are scheduled locally. There is no background polling.
- Dates are typed as `YYYY-MM-DD` and times as `HH:mm`, with Today and Yesterday shortcuts.
- Gemini model default is `gemini-2.5-flash`; change it in Settings if Google retires it.
"# sidekick" 
