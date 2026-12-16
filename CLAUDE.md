# Master Baiter

Give it a link, get only the answer the clickbait headline was teasing. Ships as an Android app (Tauri v2 mobile, sideloaded) and a Chrome extension, both published on GitHub Releases by `release.yml`. No Mac/Windows desktop release wanted. One React codebase (a web/PWA build still works but isn't deployed).

## Stack and conventions
- Tauri v2 (Rust shell) + React 19 + TypeScript strict + Vite + Yarn 4 (node-modules linker). Plain CSS with custom-property tokens in `src/styles.css`. No UI framework, no Tailwind, inline SVG icons (`src/icons.tsx`).
- Code style: NO semicolons, double quotes, 2-space indent (Prettier config in `.prettierrc`). Small files in `src/lib` (logic), `src/components`, `src/hooks`. Section banner comments like `// ── Title ────`. Comments explain why.
- UI copy: British English, sentence case, plain and friendly. Errors say what happened and what to do.
- Rust only does what the webview can't (settings file). Everything else is TypeScript so web and extension get it too.
- `src/lib/platform.ts` and `src/lib/tauri.ts` are the only files that know the runtime (Tauri / extension / browser).
- Version lives in `package.json` (tauri.conf.json points at it). Bump `src-tauri/Cargo.toml` to match.
- Commit straight to main in the owner's workflow. Tell the human to `yarn install` after pulling a commit that adds dependencies.

## How the answer works (keep it lean on tokens)
`src/lib/baiter.ts` `beatMany`: for each link, `resolve.ts` (Google redirects, Reddit link/share URLs) then `fetchPage.ts` reads it IN CODE with this ladder: page -> AMP/print version -> real RSS/Atom feed (shells and non-feeds are rejected) -> r.jina.ai reader (setting `readerFallback`, started in parallel right after the page fails) -> Wayback (true last resort) -> page description (og:description / JSON-LD) -> AI search (must reply UNREADABLE rather than guess; refusals become failed cards). `extract.ts` does the reader-style extraction (JSON-LD, Mozilla Readability, paragraph scrape). Only title + first ~2800 chars go to the model, all links in ONE request (`openai.ts` `askBatch`, tiny prompt in `prompt.ts`, replies `N: answer`). Unanswered items are re-asked once with more text. AI web search is used only when a page couldn't be read at all. History (`history.ts`, localStorage, max 200) is shown as cards; pending cards resume on next launch; an already-answered link is reused, not re-asked.

## YouTube and Reddit special cases
- `youtube.ts`: video links (all URL shapes) skip the article ladder. Reads watch-page `ytInitialPlayerResponse` (title, description, chapters), tries captions, falls back to the open tab's transcript panel (extension only, `platform.tabTranscript`) then oEmbed. Captions usually need a PoToken, so a login does not help.
- `reddit.ts`: comments are fetched ONLY when the user presses "Summarise the Reddit comments" on a card (saves tokens). Logged-out `.json` is blocked, so login is used: extension sends Chrome cookies (`useBrowserLogin`), the app uses a pasted Cookie header (`redditCookie`, Settings, can be removed). Tauri http needs the `unsafe-headers` feature to send `Cookie`.
- Extension permissions now include `cookies` and `scripting`. None of this is live-tested (sandbox can't reach YouTube/Reddit).

## Page buttons and auto comments
- `extension/content.ts` is a standalone content script (no imports, own build entry). With `redditButtons` / `youtubeButtons` on (default off, read from `chrome.storage.local`, live via `onChanged`) it injects a shadow-DOM hook after each `shreddit-post` timestamp and on YouTube thumbnails/Shorts. A click messages `background.ts`, which stores `pendingUrl` in session storage and tries `chrome.action.openPopup()`, falling back to a small popup window (focused and reused if open). The popup listens to `storage.onChanged` so it updates live. YouTube hooks are always visible (hover was unreliable). Hooks turn amber when the link is already beaten: the app mirrors `beatenKeys` (`src/lib/beaten.ts`) to `chrome.storage.local`, and `content.ts` keeps a copy of the key rule (`keyOf`, YouTube ids as `yt:ID`); clicking one just brings the existing card to the top via the normal duplicate check. Untested on the real sites.
- `autoComments` (default off) makes `useBaiter` run the Reddit comment summary straight after a Reddit post is answered (extra tokens). YouTube comments are not implemented.

## Menus, settings entry, card colours
- `Menu.tsx` renders its list in a fixed portal on `<body>`, measured and clamped inside the window (never clipped).
- No top "…" menu. Extension: right-click icon > Options opens `popup.html?options=1` (manifest `options_ui`, `is-options` class, App renders only SettingsDialog). Other runtimes: a gear. "Clear history" lives in Settings.
- Hooks on Reddit always send the post permalink (not `content-href`), so `resolve.ts` follows to the article AND keeps `reddit` for comments.
- `siteColour.ts` samples the favicon on a canvas (fetched as a blob to avoid CORS taint), caches per host, null = brand teal; used as the stripe of done cards only.

## Thumbnails, full screen, pasted text
- Card thumbnail (`image` on Entry, setting `showThumbnails`, default on): YouTube `i.ytimg.com/vi/ID/hqdefault.jpg`, else og:image/twitter:image from the already-fetched HTML (`extract.ts pageImage`), else the Reddit post's preview (`resolve.ts`). Costs no tokens. Hidden on load error.
- Full screen: `popup.html?full=1` in a tab (toolbar-icon right-click "Open full screen", or the expand button in the popup). A header (logo, name, search by keyword or site, settings) and a CSS-columns masonry of cards; the page scrolls on the window (html overflow auto, body MUST stay overflow visible or sticky bars stick to body; overscroll-behavior must not be none or Chrome ignores the wheel in the extension tab: both found by running the built extension in headless Chromium with --load-extension). No expand icon in the popup; popup and tab sync through the `storage` event on the history key. Only the visible window consumes `pendingUrl`.
- The link box is a textarea: any pasted text, links picked out by `parseUrls`.

## Android self-update
- `updater.ts` + `useUpdate.ts` + `UpdateBanner.tsx`: on launch (Android only) the app reads GitHub's latest release, and if newer shows a banner. Update calls `window.MasterBaiterShare.installApk(url)` (Kotlin, added by `patch-android.mjs`): downloads to cache, then opens the system installer through our own `UpdateFileProvider` (authority `<applicationId>.updates`). Progress comes back as `mb-update` events. Needs `REQUEST_INSTALL_PACKAGES` (the user must allow "install unknown apps" once).
- Android only installs an update signed with the SAME key. CI machines invent a new debug key each run, so `scripts/android-debug.keystore` (standard debug key, password `android`, committed on purpose) is copied over `~/.android/debug.keystore` by the patch script. The first build with this is the first that can be updated in place; older installs must be uninstalled once. Never regenerate that keystore.
- UNTESTED on a device (no Android SDK in the sandbox).

## Android share target
`src-tauri/gen` is generated and gitignored. After `yarn tauri android init`, run `node scripts/patch-android.mjs` to add the share intent, the long-press "Beat from clipboard" launcher shortcut (registered dynamically in MainActivity; the earlier static shortcuts.xml never appeared on a real phone) and the `window.MasterBaiterShare` bridge. UNTESTED on a device so far. The APK is a debug build because debug-signed APKs install without a keystore.

## Gotchas
- `release.yml` must NEVER run on tags (double build = broken updater signatures if an updater is added later).
- `mainBinaryName` must be set or the bundle uses the lowercase crate name.
- Unsigned Mac app: `xattr -dr com.apple.quarantine "/Applications/Master Baiter.app"`.
- localStorage can throw: always try/catch.
- Vite base for Pages must match the repo name (`build:web`).
- Cloud/AI containers: corepack behind a proxy needs `NODE_USE_ENV_PROXY=1 COREPACK_NPM_REGISTRY=https://registry.npmjs.org`. They can't push tags, publish releases or set secrets.
- Release tags must be new: bump `package.json` + `src-tauri/Cargo.toml` + `extension/static/manifest.json` before running the Release workflow (the extension build also rewrites the dist manifest version from package.json, so they cannot drift).
- Never start async work from inside a React state updater (it may not have run yet): that caused the "Waiting…" hang. Every network step needs a timeout (`src/lib/timeout.ts`).
- Vite 8 minifies with oxc: don't set `minify: "esbuild"`.
