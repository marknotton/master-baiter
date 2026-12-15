import { extractPage } from './extract'
import { askWithContent, askWithSearch } from './openai'
import { resolveUrl } from './resolve'
import type { Fetcher, Result, Settings, Status } from './types'

export function parseAnswer(raw: string): { heading: string; answer: string } {
  const m = raw.trim().match(/^\*\*(.+?)\*\*\s*([\s\S]*)$/)
  return m ? { heading: m[1].trim(), answer: m[2].trim() } : { heading: '', answer: raw.trim() }
}

export async function beat(
  input: string,
  opts: { settings: Settings; fetcher: Fetcher; onStatus?: (s: Status) => void },
): Promise<Result> {
  const { settings, fetcher, onStatus = () => {} } = opts

  onStatus('resolving')
  const resolved = await resolveUrl(input, fetcher)

  let page = resolved.text ? { title: resolved.title ?? '', text: resolved.text } : null
  if (!page) {
    onStatus('reading')
    try {
      const res = await fetcher(resolved.url, { Accept: 'text/html,application/xhtml+xml' })
      if (res.status < 400) page = extractPage(res.text)
    } catch {
      // fall through to search
    }
  }

  let raw: string
  if (page && page.text.length > 300) {
    onStatus('asking')
    raw = await askWithContent(settings, { url: resolved.url, ...page })
  } else {
    onStatus('searching')
    raw = await askWithSearch(settings, resolved.url)
  }

  return { ...parseAnswer(raw), sourceUrl: resolved.url }
}
