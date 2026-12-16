// ── Shared types ────
export type Fetched = {
  url: string
  status: number
  text: string
  contentType: string
}

export type Fetcher = (url: string, headers?: Record<string, string>) => Promise<Fetched>

export type ThemeChoice = "system" | "light" | "dark"

export type AppSettings = {
  apiKey: string
  model: string
  theme: ThemeChoice
  /** Last-ditch page reader (r.jina.ai). Sends the link to a third party, so it can be turned off */
  readerFallback: boolean
  /** Extension only: beat the current tab as soon as the popup opens (off: just fill in the box) */
  autoFetchTab: boolean
  autoComments: boolean
  showThumbnails: boolean
  redditButtons: boolean
  youtubeButtons: boolean
  /** Extension: send Chrome's own Reddit/YouTube login with requests to those sites */
  useBrowserLogin: boolean
  /** App: a saved Reddit login (a Cookie header copied from the extension). Never leaves the device except to Reddit. */
  redditCookie: string
}

/** What the AI part of a card cost. Batched requests are split evenly between their links. */
export type Usage = { model: string; input: number; output: number; calls: number }
