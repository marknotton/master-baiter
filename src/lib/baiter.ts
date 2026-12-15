import { extractPage } from "./extract"
import { askWithContent, askWithSearch } from "./openai"
import { extractUrl, resolveUrl, type Resolved } from "./resolve"
import type { AppSettings, Fetcher, Result, Status } from "./types"

export function parseAnswer(raw: string): { heading: string; answer: string } {
  const m = raw.trim().match(/^\*\*(.+?)\*\*\s*([\s\S]*)$/)
  return m ? { heading: m[1].trim(), answer: m[2].trim() } : { heading: "", answer: raw.trim() }
}

// ── The whole job: link in, answer out ────
export async function beat(
  input: string,
  opts: { settings: AppSettings; fetcher: Fetcher; onStatus?: (s: Status) => void },
): Promise<Result> {
  const { settings, fetcher, onStatus = () => {} } = opts

  onStatus("resolving")
  let resolved: Resolved
  try {
    resolved = await resolveUrl(input, fetcher)
  } catch (e) {
    // Can't traverse (e.g. blocked by the browser): carry on with the link as given
    const url = extractUrl(input)
    if (!url) throw e
    resolved = { url }
  }

  let page = resolved.text ? { title: resolved.title ?? "", text: resolved.text } : null
  if (!page) {
    onStatus("reading")
    try {
      const res = await fetcher(resolved.url, { Accept: "text/html,application/xhtml+xml" })
      if (res.status < 400) page = extractPage(res.text)
    } catch {
      // Fall through to search: some sites block direct reads
    }
  }

  let raw: string
  if (page && page.text.length > 300) {
    onStatus("asking")
    raw = await askWithContent(settings, { url: resolved.url, ...page })
  } else {
    onStatus("searching")
    raw = await askWithSearch(settings, resolved.url)
  }

  return { ...parseAnswer(raw), sourceUrl: resolved.url }
}
