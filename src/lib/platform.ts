// The ONLY file (plus tauri.ts) that knows which runtime we are in.
// Runtimes: Tauri (Android/desktop), Chrome extension, plain browser/PWA.
import type { Fetcher } from "./types"
import { DEFAULT_SETTINGS, sanitiseAppSettings } from "./settings"
import type { AppSettings } from "./types"
import { errorMessage, loadSettingsFile, saveSettingsFile } from "./tauri"

export const REPO_URL = "https://github.com/marknotton/master-baiter"
export const DOWNLOAD_URL = `${REPO_URL}/releases/latest`

export const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window
export const isExtension = typeof chrome !== "undefined" && !!chrome.runtime?.id

export const runtimeLabel = isExtension ? "Chrome extension" : isDesktop ? "Tauri app" : "Web"

const KEY = "master-baiter:settings"

// ── Fetching ────
// Tauri's HTTP plugin runs in Rust (no CORS, real final URL). The extension has host permissions,
// so plain fetch works. A normal web page can't read other sites, so the search fallback does the work.
// Logins: the extension sends Chrome's own cookies to Reddit/YouTube; the app sends a saved Reddit cookie.
const auth = { redditCookie: "", browserLogin: true }
export const setAuth = (a: Partial<typeof auth>) => Object.assign(auth, a)

const hostMatches = (url: string, re: RegExp) => {
  try {
    return re.test(new URL(url).hostname)
  } catch {
    return false
  }
}
const REDDIT = /(^|\.)reddit\.com$/
const YOUTUBE = /(^|\.)youtube\.com$/

export const fetcher: Fetcher = async (url, headers) => {
  let res: Response
  if (isDesktop) {
    const h = { ...headers }
    if (auth.redditCookie && hostMatches(url, REDDIT)) h.Cookie = auth.redditCookie
    // Skips the EU cookie-consent page that would otherwise replace the video page
    if (hostMatches(url, YOUTUBE)) h.Cookie = "CONSENT=YES+cb; SOCS=CAI"
    res = await (await import("@tauri-apps/plugin-http")).fetch(url, { headers: h, connectTimeout: 8000 })
  } else {
    const withLogin = isExtension && auth.browserLogin && (hostMatches(url, REDDIT) || hostMatches(url, YOUTUBE))
    res = await fetch(url, { headers, redirect: "follow", credentials: withLogin ? "include" : "same-origin" })
  }
  return {
    url: res.url || url,
    status: res.status,
    text: await res.text(),
    contentType: res.headers.get("content-type") ?? "",
  }
}

/** Extension: Reddit's cookies from Chrome as one Cookie header, to paste into the phone app */
export async function exportRedditLogin(): Promise<string> {
  if (!isExtension) return ""
  const all = await chrome.cookies.getAll({ domain: "reddit.com" })
  return all.map((c) => `${c.name}=${c.value}`).join("; ")
}

/** Extension: if the open tab is this YouTube video, read its transcript panel (opens it if needed) */
export async function tabTranscript(videoId: string): Promise<string | null> {
  if (!isExtension) return null
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id || !tab.url?.includes(videoId)) return null
  try {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: async () => {
        const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
        const read = () =>
          Array.from(
            document.querySelectorAll("ytd-transcript-segment-renderer .segment-text, ytd-transcript-segment-renderer yt-formatted-string"),
          )
            .map((e) => e.textContent?.trim() ?? "")
            .filter(Boolean)
            .join(" ")
        let text = read()
        if (text) return text
        ;(document.querySelector("#description-inline-expander #expand, tp-yt-paper-button#expand") as HTMLElement | null)?.click()
        await sleep(300)
        const btn = Array.from(document.querySelectorAll("button")).find((b) =>
          /show transcript/i.test(b.getAttribute("aria-label") ?? b.textContent ?? ""),
        )
        btn?.click()
        for (let i = 0; i < 20 && !text; i++) {
          await sleep(300)
          text = read()
        }
        return text
      },
    })
    return (out?.result as string) || null
  } catch {
    return null
  }
}

// ── Settings ────
export async function loadSettings(): Promise<AppSettings> {
  try {
    if (isDesktop) {
      const json = await loadSettingsFile()
      return sanitiseAppSettings(json ? JSON.parse(json) : null)
    }
    if (isExtension) return sanitiseAppSettings(await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS)))
    return sanitiseAppSettings(JSON.parse(localStorage.getItem(KEY) ?? "null"))
  } catch {
    return DEFAULT_SETTINGS
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  try {
    if (isDesktop) await saveSettingsFile(JSON.stringify(settings, null, 2))
    else if (isExtension) await chrome.storage.local.set(settings)
    else localStorage.setItem(KEY, JSON.stringify(settings))
  } catch (e) {
    console.error(errorMessage(e))
  }
}

// ── Extension: tell the page hooks which links are already beaten ────
export function shareBeaten(keys: string[]) {
  if (isExtension) chrome.storage.local.set({ beatenKeys: keys }).catch(() => {})
}

// ── Clipboard ────
export async function readClipboard(): Promise<string> {
  try {
    if (isDesktop) return (await (await import("@tauri-apps/plugin-clipboard-manager")).readText()) ?? ""
    return await navigator.clipboard.readText()
  } catch {
    return ""
  }
}

// ── Where does the link come from? ────
type ShareBridge = {
  consume: () => string
  wantsClipboard: () => boolean
  installApk?: (url: string) => void
  fetchHtml?: (id: string, url: string) => void
}

// Android: the share sheet hands text to MainActivity (see scripts/patch-android.mjs), which exposes it here
const bridge = () => (window as unknown as { MasterBaiterShare?: ShareBridge }).MasterBaiterShare

function takeShared(): string | null {
  return bridge()?.consume() || null
}

export const isAndroid = isDesktop && /Android/i.test(typeof navigator === "undefined" ? "" : navigator.userAgent)

/** Android: download this APK and open the system installer. Progress arrives as 'mb-update' events. False if the bridge is missing (an older build). */
export function installApk(url: string): boolean {
  const b = bridge()
  if (!b?.installApk) return false
  b.installApk(url)
  return true
}

// The launcher shortcut "Beat clipboard" asks for the clipboard explicitly
// The text goes on to the normal link finder, so a clipboard with no link gets the usual friendly "couldn't find a link" message.
// The app may not have window focus for the first instants after launch, and Android hides the clipboard until it does, so retry briefly.
async function takeShortcutClipboard(): Promise<string | null> {
  if (!bridge()?.wantsClipboard()) return null
  for (let i = 0; i < 5; i++) {
    const clip = await readClipboard()
    if (clip.trim()) return clip
    await new Promise((r) => setTimeout(r, 300))
  }
  return "(the clipboard is empty)"
}

/** Extension only: the link of the tab you are looking at */
export async function currentTabUrl(): Promise<string | null> {
  if (!isExtension) return null
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  return tab?.url?.startsWith("http") ? tab.url : null
}

export type Start = { text: string; run: boolean }

/** What to do on open: `run` starts it straight away, otherwise the text just fills the input box */
export async function initialInput(autoFetchTab: boolean): Promise<Start | null> {
  // The extension popup opens with ?url= from the context menu, otherwise the active tab
  if (isExtension) {
    chrome.action.setBadgeText({ text: "" })
    // The right-click menu leaves the link here, then opens the popup
    const stash = await chrome.storage.session.get("pendingUrl")
    if (stash.pendingUrl) {
      await chrome.storage.session.remove("pendingUrl")
      return { text: stash.pendingUrl as string, run: true }
    }
    const fromQuery = new URLSearchParams(location.search).get("url")
    if (fromQuery) return { text: fromQuery, run: true }
    // Every time the popup opens, look at the tab you are on. It only runs by itself if you turned that on.
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    return tab?.url?.startsWith("http") ? { text: tab.url, run: autoFetchTab } : null
  }
  const shared = takeShared() ?? (await takeShortcutClipboard())
  if (shared) return { text: shared, run: true }
  // Otherwise whatever link is on the clipboard (Tauri only: browsers prompt for permission)
  if (isDesktop) {
    const clip = await readClipboard()
    return /https?:\/\//i.test(clip) ? { text: clip, run: true } : null
  }
  const fromQuery = new URLSearchParams(location.search).get("url") ?? new URLSearchParams(location.search).get("text")
  return fromQuery ? { text: fromQuery, run: true } : null
}

// Fires when a link is shared while the app is already open, or the app is brought back to the front
export function listenForInput(fn: (input: string) => void): () => void {
  const onShare = async () => {
    const shared = takeShared() ?? (await takeShortcutClipboard())
    if (shared) fn(shared)
  }
  const onVisible = async () => {
    if (document.visibilityState !== "visible") return
    const shared = takeShared()
    if (shared) return fn(shared)
    if (!isDesktop) return
    const clip = await readClipboard()
    if (/https?:\/\//i.test(clip)) fn(clip)
  }
  window.addEventListener("mb-share", onShare)
  // Extension popup already open when a new link arrives (right-click menu, page hooks): update live
  const onStash = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    const url = changes.pendingUrl?.newValue
    if (area !== "session" || typeof url !== "string") return
    // Only the window being looked at takes it, so a popup and a full-screen tab never both beat the same link
    if (document.visibilityState !== "visible") return
    chrome.storage.session.remove("pendingUrl")
    fn(url)
  }
  if (isExtension) chrome.storage.onChanged.addListener(onStash)
  document.addEventListener("visibilitychange", onVisible)
  return () => {
    window.removeEventListener("mb-share", onShare)
    document.removeEventListener("visibilitychange", onVisible)
    if (isExtension) chrome.storage.onChanged.removeListener(onStash)
  }
}

export const openExternal = async (url: string) => {
  if (isDesktop) await (await import("@tauri-apps/plugin-opener")).openUrl(url)
  else window.open(url, "_blank", "noopener")
}

// ── Android: load a page like a browser ────
/** Loads the page in a hidden Android WebView (real browser engine, runs the bot-check script). Null on other runtimes, on failure, or on timeout. */
export function webviewFetch(url: string, ms = 16000): Promise<string | null> {
  const b = bridge()
  if (!b?.fetchHtml) return Promise.resolve(null)
  const id = Math.random().toString(36).slice(2)
  return new Promise((resolve) => {
    const done = (html: string | null) => {
      window.removeEventListener("mb-fetch", onFetch)
      clearTimeout(timer)
      resolve(html)
    }
    const onFetch = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; html: string }>).detail
      if (d?.id === id) done(d.html || null)
    }
    const timer = setTimeout(() => done(null), ms)
    window.addEventListener("mb-fetch", onFetch)
    b.fetchHtml!(id, url)
  })
}
