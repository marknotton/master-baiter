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
}

export type Result = {
  heading: string
  answer: string
  sourceUrl: string
}

export type Status = "resolving" | "reading" | "asking" | "searching"
