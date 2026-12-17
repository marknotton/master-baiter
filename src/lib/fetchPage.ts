import { clip, extractPage, parseFeed, parseReader, type Article } from "./extract"
import { isAndroid, webviewFetch } from "./platform"
import { withTimeout } from "./timeout"
import type { Fetched, Fetcher } from "./types"

// ── Getting the article text without spending a single AI token ────
// Every rung is plain HTTP + parsing in our own code:
//   1 the page itself            4 the real RSS/Atom feed (found from the page, then the section)
//   2 reader service, started    5 reader result (it has been running alongside 3 and 4)
//     now in the background      6 the Wayback Machine, a true last resort
//   2b Android only: the page in a hidden WebView (real browser engine) when 1 was walled
//   3 AMP / print versions       7 the page's own description (og:description, JSON-LD): a thin but honest answer
// Only if all of that fails do we ask the AI to search, and it must not guess.

export type Page = Article & { video?: boolean; via: "youtube" | "page" | "amp" | "feed" | "archive" | "reader" | "reddit" | "meta" }

const GOOD = 350 // fewer characters than this isn't an article
const META_MIN = 60 // a description shorter than this isn't worth answering from
const BROWSER: Record<string, string> = {
  "User-Agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-GB,en;q=0.9",
}

const BLOCKED =
  /captcha|enable javascript|access denied|just a moment|are you (a )?(human|robot)|unusual traffic|subscribe to (read|continue)/i

type Log = (line: string) => void
const STEP_MS = 9000

const short = (u: string) => (u.length > 70 ? `${u.slice(0, 67)}…` : u)

export async function get(fetcher: Fetcher, url: string, log: Log, extra?: Record<string, string>): Promise<Fetched | null> {
  const t0 = Date.now()
  try {
    const res = await withTimeout(fetcher(url, { ...BROWSER, ...extra }), STEP_MS, "The request")
    const note = res.url && res.url !== url ? ` (ended at ${short(res.url)})` : ""
    log(`GET ${short(url)} → ${res.status}, ${res.text.length.toLocaleString()} chars, ${Date.now() - t0}ms${note}`)
    return res.status < 400 ? res : null
  } catch (e) {
    log(`GET ${short(url)} failed: ${e instanceof Error ? e.message : String(e)} (${Date.now() - t0}ms)`)
    return null
  }
}

const usable = (a: Article | null) => !!a && a.text.length >= GOOD && !(a.text.length < 1500 && BLOCKED.test(a.text))

// A "fallback" that is really the same bot-wall page again tells us nothing
const sameShell = (shell: string | null, other: string) =>
  !!shell && Math.abs(shell.length - other.length) <= Math.max(40, shell.length * 0.02) && shell.slice(0, 300) === other.slice(0, 300)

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

// Feeds to try, most likely first. Guesses are cheap but only count if they really are feeds (see below).
function feedCandidates(url: string, advertised: string | null): string[] {
  const u = new URL(url)
  const [a, b] = u.pathname.split("/").filter(Boolean)
  const list = [advertised]
  if (a && b) list.push(`${u.origin}/${a}/${b}/index.rss`)
  if (a) list.push(`${u.origin}/${a}/index.rss`)
  list.push(`${u.origin}/feed/`, `${u.origin}/rss`, `${u.origin}/index.rss`, `${u.origin}/feed.xml`, `${u.origin}/rss.xml`)
  return [...new Set(list.filter(Boolean) as string[])].slice(0, 5)
}

const looksLikeFeed = (text: string) => /<(rss|feed|rdf:RDF)[\s>]/i.test(text.slice(0, 600))

async function ladder(
  url: string,
  fetcher: Fetcher,
  opts: { readerFallback: boolean; onStep?: (s: string) => void; log?: Log; deadline?: number },
  seen: { icon?: string; image?: string },
): Promise<Page | null> {
  const step = opts.onStep ?? (() => {})
  const log = opts.log ?? (() => {})
  const late = () => Date.now() > (opts.deadline ?? Infinity)
  let links: ReturnType<typeof discovered> = { amp: null, print: null, feed: null }
  let shell: string | null = null
  let meta: Page | null = null

  // 1. The page itself
  step("Fetching the page…")
  const direct = await get(fetcher, url, log)
  if (direct && /html|xml|text/.test(direct.contentType || "html")) {
    const a = extractPage(direct.text, direct.url)
    links = discovered(direct.text, direct.url)
    seen.icon = a.icon
    seen.image = a.image
    log(`Extracted ${a.text.length.toLocaleString()} chars from the page${a.text.length < GOOD ? " (too little to use)" : ""}`)
    if (usable(a)) return { ...a, via: "page" }
    shell = direct.text
    const d = a.description?.trim() ?? ""
    if (a.title && d.length >= META_MIN) {
      meta = { title: a.title, text: d, via: "meta" }
      log(`Page description found (${d.length} chars), keeping it as a fallback`)
    }
  }

  // A 202 (bot-check holding page) or a tiny "verify you are human" page means a whole-site challenge (a plain 403 can still be worth a feed).
  // Guessing at RSS addresses on that same site only collects more refusals, so those rungs are skipped.
  const blocked = !!direct && (direct.status === 202 || (direct.text.length < 6000 && BLOCKED.test(direct.text)))
  if (blocked) log("The site is blocking plain requests, skipping its AMP and RSS guesses")

  // 2. Reader service starts now and runs alongside everything else, so its wait overlaps ours
  const reader = opts.readerFallback
    ? get(fetcher, `https://r.jina.ai/${url}`, log, { Accept: "text/plain", "X-Return-Format": "markdown" })
    : null

  // 2b. Android: the plain request failed or was walled, so load it in the phone's own browser engine, which bot checks usually allow
  if (isAndroid && !late() && (!direct || blocked || !usable(extractPage(direct.text, direct.url)))) {
    step("Opening it like a browser…")
    const t0 = Date.now()
    const html = await webviewFetch(url)
    if (html) {
      const a = extractPage(html, url)
      log(`Browser view returned ${html.length.toLocaleString()} chars, ${a.text.length.toLocaleString()} readable (${Date.now() - t0}ms)`)
      seen.icon = seen.icon ?? a.icon
      seen.image = seen.image ?? a.image
      if (usable(a)) return { ...a, via: "page" }
    } else if (isAndroid) log(`Browser view gave nothing (${Date.now() - t0}ms)`)
  }

  // 3. Lighter versions the page points to (AMP, print)
  for (const alt of blocked ? [] : ([links.amp, links.print].filter(Boolean) as string[])) {
    if (late()) break
    step("Trying the simple version…")
    const res = await get(fetcher, alt, log)
    if (!res || sameShell(shell, res.text)) continue
    const a = extractPage(res.text, res.url)
    log(`Extracted ${a.text.length.toLocaleString()} chars from the simple version`)
    if (usable(a)) return { ...a, title: a.title || meta?.title || "", via: "amp" }
  }

  // 4. RSS / Atom: the one the page advertises first, then the section's, then common spots. Anything that isn't a feed is thrown away.
  if (!late() && !blocked) {
    step("Trying the site’s RSS feed…")
    const feeds = await Promise.all(
      feedCandidates(url, links.feed).map((f) => get(fetcher, f, log, { Accept: "application/rss+xml,application/atom+xml,text/xml,*/*" })),
    )
    for (const f of feeds) {
      if (!f) continue
      if (!looksLikeFeed(f.text) || sameShell(shell, f.text)) {
        log(`Ignored ${short(f.url)}: not a feed`)
        continue
      }
      const a = parseFeed(f.text, url)
      if (a && usable(a)) return { ...a, via: "feed" }
    }
  }

  // 5. The reader result, which has had the whole time above to finish
  if (reader) {
    step("Checking the reader service…")
    const res = await reader
    if (res) {
      const a = parseReader(res.text)
      log(`Reader returned ${a.text.length.toLocaleString()} chars`)
      if (usable(a)) return { ...a, title: a.title || meta?.title || "", via: "reader" }
    }
  }

  // 6. Wayback Machine: slow and often missing, so only now. /2id_/ redirects to the nearest snapshot and returns the original HTML.
  if (!late()) {
    step("Trying the web archive…")
    const arch = await get(fetcher, `https://web.archive.org/web/2id_/${url}`, log)
    if (arch && !sameShell(shell, arch.text)) {
      const a = extractPage(arch.text, url)
      log(`Extracted ${a.text.length.toLocaleString()} chars from the archive copy`)
      if (usable(a)) return { ...a, title: a.title || meta?.title || "", via: "archive" }
    }
  }

  // 7. Just the page's own summary. Thin, but it's the publisher's words rather than a guess.
  if (meta) {
    log("Using the page description only (the full article wasn't reachable)")
    return meta
  }
  log("Nothing usable from any source")
  return null
}

// Whichever rung wins, the card still gets the site's icon if the page itself told us where it is
export async function fetchArticle(url: string, fetcher: Fetcher, opts: Parameters<typeof ladder>[2]): Promise<Page | null> {
  const seen: { icon?: string; image?: string } = {}
  const page = await ladder(url, fetcher, opts, seen)
  return page ? { ...page, icon: page.icon ?? seen.icon, image: page.image ?? seen.image } : null
}

export { clip }
