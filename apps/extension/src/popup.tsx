import '@mb/core/src/ui/styles.css'
import { DEFAULT_SETTINGS, MasterBaiter, type Fetcher, type Platform } from '@mb/core'
import { createRoot } from 'react-dom/client'

const fetcher: Fetcher = async (url, headers) => {
  const res = await fetch(url, { headers, redirect: 'follow' })
  return { url: res.url || url, status: res.status, text: await res.text(), contentType: res.headers.get('content-type') ?? '' }
}

const platform: Platform = {
  fetcher,
  loadSettings: async () => ({ ...DEFAULT_SETTINGS, ...(await chrome.storage.local.get(['apiKey', 'model'])) }),
  saveSettings: async (s) => {
    await chrome.storage.local.set(s)
  },
  initialInput: async () => {
    // Context menu opens this page with ?url=, otherwise use the active tab
    const fromQuery = new URLSearchParams(location.search).get('url')
    if (fromQuery) return fromQuery
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    return tab?.url?.startsWith('http') ? tab.url : null
  },
  readClipboard: () => navigator.clipboard.readText(),
}

createRoot(document.getElementById('root')!).render(<MasterBaiter platform={platform} />)
