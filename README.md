**Master Baiter: skip the clickbait and get only the answer.**

Share or paste a link and it shows the headline and the one-line answer. No cookie banners, no waffle.

## Where it runs
| | What | How |
|---|---|---|
| Android | Tauri app. Share any link to it, paste from the clipboard, or long-press the icon and pick "Beat clipboard" | Releases > `master-baiter.apk`, sideload it |
| Chrome | Extension: popup beats the current tab, or paste a link. Right-click "Beat this link" too | Releases > `master-baiter-extension.zip`, unzip, `chrome://extensions` > Developer mode > Load unpacked |

Both are built by one workflow: Actions > Release > Run workflow. It publishes a GitHub Release with both files.

First launch: open Settings and paste your OpenAI API key. It stays on your device.

## How it works
1. Follows the link: unwraps Google share/redirect links, takes Reddit link posts to their source.
2. Reads the page, strips the junk, asks OpenAI using the rules in `src/lib/prompt.ts`.
3. If the page can't be read, OpenAI web search opens it instead.

## For developers
| Command | What |
|---|---|
| `yarn install` | Install (Yarn 4 via corepack) |
| `yarn dev` | Browser dev server on :1420 |
| `yarn tauri:dev` | Desktop app in dev |
| `yarn tauri:build` | Desktop bundle |
| `yarn build:web` | Pages build |
| `yarn build:extension` | Chrome extension into `dist-extension` |
| `yarn test` | Unit tests |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Rust tests |

Android: `yarn tauri android init`, then `node scripts/patch-android.mjs`, then `yarn tauri android dev` or `build`. Needs Android Studio SDK + NDK. Conventions are in `CLAUDE.md`.

Layout: `src/lib` logic, `src/components` UI, `src/hooks`, `src-tauri` Rust shell, `extension` Chrome bits, `scripts` Android patch.
