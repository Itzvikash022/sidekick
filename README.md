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

## Cleaner module (Android only)

The **Clean** tab helps free storage locally with no cloud uploads and no automatic deletions:

- **Swipe cleaner (`src/screens/Clean.js`, `src/screens/CleanDeck.js`, `src/screens/CleanQueue.js`)**: swipe photos, videos (muted tap-to-play), screenshots, screen recordings, downloads, messaging media (when present), and audio. Left queues for deletion, right keeps, Undo reverses the last decision. Confirm deletion from the Review queue to trigger Android's single system dialog via `expo-media-library`.
- **Clutter finder (`src/screens/CleanClutter.js`, `src/screens/CleanQuarantine.js`, `modules/sidekick-storage`)**: background Kotlin scanner over shared storage (`/storage/emulated/0`) that finds largest files, old downloads, installers/archives, unexpected media, exact SHA-256 duplicates, cache-like folders, empty folders, and a folder size explorer. Removed items move via same-volume rename into `.sidekick_quarantine/` for 30 days with Restore and auto-purge on app start.
- **Database**: migrates `PRAGMA user_version` to `3` with `clean_reviewed` (included in backups), `clean_queue`, `clean_quarantine`, and `clean_stats`. Existing v1/v2 data is preserved.

### Permissions

- Part 1 (Swipe cleaner): `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, `READ_MEDIA_AUDIO`, `READ_MEDIA_VISUAL_USER_SELECTED` (Android 14+ partial access), and `READ_EXTERNAL_STORAGE` (`maxSdkVersion="32"`). Works without All files access.
- Part 2 (Clutter finder): `MANAGE_EXTERNAL_STORAGE` (requested only when opening Clutter finder, after an explanation screen). Always skips `Android/data`, `Android/obb`, system folders, and the app's own data.

### Build & bundle check

```
npm install
npx expo export --platform android
npx expo prebuild --platform android --clean --no-install
```

### Manual test checklist

- Media permission denied state and granted state (including Android 14 partial access notice).
- All files access denied state keeps Part 1 working.
- Swipe left (queue delete), swipe right (keep), explicit buttons, Undo, and reduced motion.
- Review queue: select all/none, unmark, cancel on Android system delete dialog (queue stays intact), confirm delete (single system dialog, space freed updated).
- Large library (10,000+ items): smooth cursor pagination and thumbnail grid.
- Clutter finder: start scan, live progress updates, cancel scan mid-walk, review each category, verify nothing is pre-selected, app-folder warnings appear.
- Quarantine: move item, restore item, delete permanently, empty quarantine, auto-purge expired row on app start.
- Upgrade from an existing v1/v2 database: money, goals, notes, health, coach, and backups remain intact.

