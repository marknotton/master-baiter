# Master Baiter

Give it a link, get only the answer the clickbait headline was teasing. Same core on a Chrome extension and an Android app, both calling OpenAI directly with your own key.

- `packages/core`: link resolving (Google share/redirect links, Reddit posts and share links), page extraction, OpenAI calls, shared React UI
- `apps/extension`: Chrome MV3 extension (popup, plus right-click "Beat this link / page")
- `apps/android`: Capacitor app. Shows in the share sheet, and reads the clipboard on open/resume

## Setup

```
yarn install
yarn test
```

### Chrome extension
```
yarn build:extension
```
Open `chrome://extensions`, enable Developer mode, "Load unpacked", pick `apps/extension/dist`. Open the popup, tap Settings, paste your OpenAI key.

### Android
Capacitor 9 needs Node 24+.
```
yarn build:android          # vite build + cap sync
cd apps/android/android && ./gradlew assembleDebug
```
Or run the "Android APK" GitHub Action and download the APK artifact. Sideload it, open Settings in the app, paste your key.

## How it answers
1. Resolve the link (unwrap Google redirects, follow Reddit link posts to their source).
2. Fetch the page, strip cookie banners/nav/ads, send the text to OpenAI with the Master Baiter Beater prompt (`packages/core/src/prompt.ts`).
3. If the page is empty/blocked/JS-only, fall back to OpenAI's web search tool on the URL.
