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
export const fetcher: Fetcher = async (url, headers) => {
  const res = isDesktop
    ? await (await import("@tauri-apps/plugin-http")).fetch(url, { headers, connectTimeout: 8000 })
    : await fetch(url, { headers, redirect: "follow" })
  return {
    url: res.url || url,
    status: res.status,
    text: await res.text(),
    contentType: res.headers.get("content-type") ?? "",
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
type ShareBridge = { consume: () => string; wantsClipboard: () => boolean }

// Android: the share sheet hands text to MainActivity (see scripts/patch-android.mjs), which exposes it here
const bridge = () => (window as unknown as { MasterBaiterShare?: ShareBridge }).MasterBaiterShare

function takeShared(): string | null {
  return bridge()?.consume() || null
}

// The launcher shortcut "Beat clipboard" asks for the clipboard explicitly
async function takeShortcutClipboard(): Promise<string | null> {
  if (!bridge()?.wantsClipboard()) return null
  const clip = await readClipboard()
  return /https?:\/\//i.test(clip) ? clip : null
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
  document.addEventListener("visibilitychange", onVisible)
  return () => {
    window.removeEventListener("mb-share", onShare)
    document.removeEventListener("visibilitychange", onVisible)
  }
}

export const openExternal = async (url: string) => {
  if (isDesktop) await (await import("@tauri-apps/plugin-opener")).openUrl(url)
  else window.open(url, "_blank", "noopener")
}
