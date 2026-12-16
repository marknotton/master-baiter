import type { AppSettings, ThemeChoice } from "./types"

// ── Defaults and sanitising ────
export const DEFAULT_SETTINGS: AppSettings = {
  apiKey: "",
  model: "gpt-4.1-mini",
  theme: "system",
  readerFallback: true,
  autoFetchTab: false,
  autoComments: false,
  showThumbnails: true,
  redditButtons: false,
  youtubeButtons: false,
  useBrowserLogin: true,
  redditCookie: "",
}

const THEMES: ThemeChoice[] = ["system", "light", "dark"]

// Anything missing or invalid falls back to a default, so old or hand-edited files never break the app
export function sanitiseAppSettings(raw: unknown): AppSettings {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  return {
    apiKey: typeof o.apiKey === "string" ? o.apiKey.trim() : DEFAULT_SETTINGS.apiKey,
    model: typeof o.model === "string" && o.model.trim() ? o.model.trim() : DEFAULT_SETTINGS.model,
    theme: THEMES.includes(o.theme as ThemeChoice) ? (o.theme as ThemeChoice) : "system",
    readerFallback: typeof o.readerFallback === "boolean" ? o.readerFallback : true,
    autoFetchTab: o.autoFetchTab === true,
    autoComments: o.autoComments === true,
    showThumbnails: o.showThumbnails !== false,
    redditButtons: o.redditButtons === true,
    youtubeButtons: o.youtubeButtons === true,
    useBrowserLogin: o.useBrowserLogin !== false,
    redditCookie: typeof o.redditCookie === "string" ? o.redditCookie.trim() : "",
  }
}
