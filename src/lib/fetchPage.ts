import { clip, extractPage, parseFeed, parseReader, type Article } from "./extract"
import type { Fetched, Fetcher } from "./types"

// ── Getting the article text without spending a single AI token ────
// Ladder, cheapest and most direct first. Each rung is plain HTTP + parsing in our own code.
// 1 the page itself, 2 AMP/print versions it advertises, 3 its RSS/Atom feed,
// 4 the Wayback Machine copy, 5 a reader proxy (r.jina.ai). Only if all fail do we ask the AI to search.

export type Page = Article & { via: "page" | "amp" | "feed" | "archive" | "reader" | "reddit" }

const GOOD = 350 // fewer characters than this isn't an article
const BROWSER: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-GB,en;q=0.9",
}

const BLOCKED =
  /captcha|enable javascript|access denied|just a moment|are you (a )?(human|robot)|unusual traffic|subscribe to (read|continue)/i

const withTimeout = <T>(p: Promise<T>, ms = 12000) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))])

async function get(fetcher: Fetcher, url: string, extra?: Record<string, string>): Promise<Fetched | null> {
  try {
    const res = await withTimeout(fetcher(url, { ...BROWSER, ...extra }))
    return res.status < 400 ? res : null
  } catch {
    return null
  }
}

const usable = (a: Article | null) =>
  !!a && a.text.length >= GOOD && !(a.text.length < 1500 && BLOCKED.test(a.text))

function discovered(html: string, base: string) {
  const doc = new DOMParser().parseFromString(html, "text/html")
  const href = (sel: string) => {
    const h = doc.querySelector(sel)?.getAttribute("href")
    try {
      return h ? new URL(h, base).href : null
    } catch {
      return null
    }
  }
  return {
    amp: href('link[rel="amphtml"]'),
    print: href('link[rel="alternate"][media="print"]'),
    feed: href('link[rel="alternate"][type="application/rss+xml"], link[rel="alternate"][type="application/atom+xml"]'),
  }
}

export async function fetchArticle(
  url: string,
  fetcher: Fetcher,
  opts: { readerFallback: boolean; onStep?: (s: string) => void },
): Promise<Page | null> {
  const step = opts.onStep ?? (() => {})
  const origin = new URL(url).origin
  let links: ReturnType<typeof discovered> = { amp: null, print: null, feed: null }
  let best = null as Page | null

  // 1. The page itself
  step("Reading the page…")
  const direct = await get(fetcher, url)
  if (direct && /html|xml|text/.test(direct.contentType || "html")) {
    const a = extractPage(direct.text, direct.url)
    links = discovered(direct.text, direct.url)
    if (usable(a)) return { ...a, via: "page" }
    if (a.text.length > (best?.text.length ?? 0)) best = { ...a, via: "page" }
  }

  // 2. Lighter versions the page points to (AMP, print)
  for (const alt of [links.amp, links.print].filter(Boolean) as string[]) {
    step("Trying the simple version…")
    const res = await get(fetcher, alt)
    if (!res) continue
    const a = extractPage(res.text, res.url)
    if (usable(a)) return { ...a, title: a.title || best?.title || "", via: "amp" }
  }

  // 3. RSS / Atom feeds usually carry the full text and rarely sit behind bot walls
  step("Checking the feed…")
  const feedUrls = [links.feed, `${origin}/feed/`, `${origin}/rss`, `${origin}/feed.xml`, `${origin}/rss.xml`].filter(
    Boolean,
  ) as string[]
  const feeds = await Promise.all(
    [...new Set(feedUrls)]
      .slice(0, 4)
      .map((f) => get(fetcher, f, { Accept: "application/rss+xml,application/atom+xml,text/xml,*/*" })),
  )
  for (const f of feeds) {
    const a = f ? parseFeed(f.text, url) : null
    if (a && usable(a)) return { ...a, via: "feed" }
  }

  // 4. Wayback Machine: the /2id_/ form redirects to the nearest snapshot and returns the original HTML untouched
  step("Trying the archive…")
  const arch = await get(fetcher, `https://web.archive.org/web/2id_/${url}`)
  if (arch) {
    const a = extractPage(arch.text, url)
    if (usable(a)) return { ...a, title: a.title || best?.title || "", via: "archive" }
  }

  // 5. Reader proxy: renders JavaScript pages and works around most bot walls. Sends the URL to a third party, so it's a setting.
  if (opts.readerFallback) {
    step("Trying the reader service…")
    const res = await get(fetcher, `https://r.jina.ai/${url}`, { Accept: "text/plain", "X-Return-Format": "markdown" })
    if (res) {
      const a = parseReader(res.text)
      if (usable(a)) return { ...a, via: "reader" }
    }
  }

  // Take thin content over nothing when it at least has a title and a few lines
  return best && best.text.length > 120 ? best : null
}

export { clip }
