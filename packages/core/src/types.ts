export type Fetched = {
  url: string
  status: number
  text: string
  contentType: string
}

export type Fetcher = (url: string, headers?: Record<string, string>) => Promise<Fetched>

export type Settings = {
  apiKey: string
  model: string
}

export type Result = {
  heading: string
  answer: string
  sourceUrl: string
}

export type Status = 'resolving' | 'reading' | 'asking' | 'searching'

export type Platform = {
  fetcher: Fetcher
  loadSettings: () => Promise<Settings>
  saveSettings: (settings: Settings) => Promise<void>
  /** Whatever should run on open: current tab, shared text, clipboard... */
  initialInput: () => Promise<string | null>
  /** Subscribe to input arriving while the UI is already open (e.g. Android share) */
  onExternalInput?: (cb: (input: string) => void) => () => void
  readClipboard?: () => Promise<string>
}

export const DEFAULT_SETTINGS: Settings = { apiKey: '', model: 'gpt-4.1-mini' }
