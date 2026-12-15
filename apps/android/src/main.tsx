import '@mb/core/src/ui/styles.css'
import { DEFAULT_SETTINGS, MasterBaiter, type Fetcher, type Platform } from '@mb/core'
import { App } from '@capacitor/app'
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core'
import { Clipboard } from '@capacitor/clipboard'
import { createRoot } from 'react-dom/client'

type ShareIntentPlugin = {
  getPending: () => Promise<{ text?: string }>
  addListener: (event: 'shared', cb: (data: { text: string }) => void) => Promise<{ remove: () => void }>
}
const ShareIntent = registerPlugin<ShareIntentPlugin>('ShareIntent')

const KEY = 'master-baiter-settings'
const native = Capacitor.isNativePlatform()

// Native HTTP: no CORS, and `url` is the final URL after redirects
const fetcher: Fetcher = async (url, headers) => {
  const res = await CapacitorHttp.get({
    url,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36',
      ...headers,
    },
    responseType: 'text',
  })
  return {
    url: res.url || url,
    status: res.status,
    text: typeof res.data === 'string' ? res.data : JSON.stringify(res.data),
    contentType: String(res.headers?.['Content-Type'] ?? res.headers?.['content-type'] ?? ''),
  }
}

const looksLikeLink = (s: string) => /https?:\/\//i.test(s)

const readClipboard = async () => {
  if (!native) return navigator.clipboard.readText()
  return (await Clipboard.read()).value ?? ''
}

const platform: Platform = {
  fetcher,
  loadSettings: async () => ({ ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }),
  saveSettings: async (s) => localStorage.setItem(KEY, JSON.stringify(s)),
  initialInput: async () => {
    // 1. Link arrived via the Android share sheet
    if (native) {
      const { text } = await ShareIntent.getPending()
      if (text) return text
    }
    // 2. Otherwise grab whatever is on the clipboard
    try {
      const clip = await readClipboard()
      return looksLikeLink(clip) ? clip : null
    } catch {
      return null
    }
  },
  onExternalInput: (cb) => {
    if (!native) return () => {}
    const subs: Promise<{ remove: () => void }>[] = [
      // Shared while the app was already open
      ShareIntent.addListener('shared', ({ text }) => cb(text)),
      // Brought back to the foreground: check the clipboard
      App.addListener('resume', async () => {
        const { text } = await ShareIntent.getPending()
        if (text) return cb(text)
        try {
          const clip = await readClipboard()
          if (looksLikeLink(clip)) cb(clip)
        } catch {}
      }),
    ]
    return () => subs.forEach((p) => p.then((s) => s.remove()))
  },
  readClipboard,
}

createRoot(document.getElementById('root')!).render(<MasterBaiter platform={platform} />)
