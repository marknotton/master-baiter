import type { Fetcher } from "./types"

export type Resolved = {
  url: string
  /** Set when the content is already known (e.g. a Reddit self post) */
  title?: string
  text?: string
  /** The Reddit post this link came from, if any (used to fetch comments on request) */
  reddit?: string
  /** The post's own picture, used as the card thumbnail when the article has none */
  image?: string
}

const URL_RE = /https?:\/\/[^\s<>"')\]]+/i
const host = (u: string) => new URL(u).hostname.replace(/^www\./, "")
const isReddit = (h: string) => /(^|\.)(reddit\.com|redd\.it)$/.test(h)
const isGoogleRedirector = (h: string) =>
  /^(share\.google|g\.co|goo\.gl|news\.google\.com|google\.[a-z.]+|app\.goo\.gl)$/.test(h) || h.endsWith(".page.link")

export function extractUrl(input: string): string | null {
  return input.match(URL_RE)?.[0]?.replace(/[.,;]+$/, "") ?? null
}

/** google.com/url?q=<target> style wrappers */
function unwrapGoogle(u: URL): string | null {
  if (!/google\./.test(u.hostname) || u.pathname !== "/url") return null
  return u.searchParams.get("q") ?? u.searchParams.get("url")
}

// ── Reddit ────
// Logged-out .json is blocked now, so: try .json (works with a login), then read the post's HTML page.
// Either way we remember the post's own address so "Summarise comments" can use it later.
async function resolveReddit(url: string, fetcher: Fetcher): Promise<Resolved> {
  // Short share links (/s/xxxx, redd.it/xxxx) redirect to the full post
  let postUrl = url
  if (/\/s\/|redd\.it/.test(url)) {
    const res = await fetcher(url, { Accept: "text/html" })
    postUrl = res.url
  }
  const u = new URL(postUrl)
  if (!/\/comments\//.test(u.pathname)) return { url: postUrl }
  const clean = `https://www.reddit.com${u.pathname.replace(/\/$/, "")}`

  let post: { title?: string; selftext?: string; dest?: string; isSelf?: boolean; image?: string } | null = null
  try {
    const res = await fetcher(`${clean}.json?raw_json=1`, { Accept: "application/json" })
    if (res.status < 400) {
      const d = JSON.parse(res.text)?.[0]?.data?.children?.[0]?.data
      if (d) {
        const preview = d.preview?.images?.[0]?.source?.url as string | undefined
        const thumb = typeof d.thumbnail === "string" && d.thumbnail.startsWith("http") ? d.thumbnail : undefined
        post = { title: d.title, selftext: d.selftext, dest: d.url_overridden_by_dest, isSelf: d.is_self, image: preview ?? thumb }
      }
    }
  } catch {
    // Blocked or not JSON: try the page itself
  }
  if (!post) {
    try {
      const res = await fetcher(clean, { Accept: "text/html" })
      if (res.status < 400) {
        const doc = new DOMParser().parseFromString(res.text, "text/html")
        const el = doc.querySelector("shreddit-post")
        if (el) {
          post = {
            title: el.getAttribute("post-title") ?? undefined,
            selftext: doc.querySelector('shreddit-post [slot="text-body"]')?.textContent?.trim(),
            dest: el.getAttribute("content-href") ?? undefined,
            isSelf: el.getAttribute("post-type") === "text",
            image: doc.querySelector('meta[property="og:image"]')?.getAttribute("content") ?? undefined,
          }
        }
      }
    } catch {
      // Nothing more to try here
    }
  }
  if (!post) return { url: postUrl, reddit: clean }

  const dest = post.dest
  if (dest && !post.isSelf && /^https?:/.test(dest) && !isReddit(host(dest))) return { url: dest, reddit: clean, image: post.image }
  return { url: clean, reddit: clean, image: post.image, title: post.title, text: [post.title, post.selftext].filter(Boolean).join("\n") }
}

export async function resolveUrl(input: string, fetcher: Fetcher): Promise<Resolved> {
  let url = extractUrl(input)
  if (!url) throw new Error("No link found")
  let reddit: string | undefined
  let image: string | undefined

  for (let hop = 0; hop < 6; hop++) {
    const u = new URL(url)
    const h = host(url)

    const unwrapped = unwrapGoogle(u)
    if (unwrapped) {
      url = unwrapped
      continue
    }

    if (isReddit(h)) {
      const r = await resolveReddit(url, fetcher)
      reddit = r.reddit ?? reddit
      image = r.image ?? image
      if (r.text || r.url === url) return { ...r, reddit, image }
      url = r.url
      continue
    }

    if (isGoogleRedirector(h)) {
      const res = await fetcher(url, { Accept: "text/html" })
      if (res.url !== url && !isGoogleRedirector(host(res.url))) {
        url = res.url
        continue
      }
      // Fall back to a meta refresh, canonical link or the first external anchor
      const doc = new DOMParser().parseFromString(res.text, "text/html")
      const refresh = doc
        .querySelector('meta[http-equiv="refresh" i]')
        ?.getAttribute("content")
        ?.match(/url=(.+)$/i)?.[1]
      const canonical = doc.querySelector("link[rel=canonical]")?.getAttribute("href")
      const anchor = Array.from(doc.querySelectorAll('a[href^="http"]'))
        .map((a) => a.getAttribute("href")!)
        .find((href) => !isGoogleRedirector(host(href)))
      const next = [refresh, canonical, anchor].find((c) => c && !isGoogleRedirector(host(c)))
      if (!next) return { url, reddit, image }
      url = next
      continue
    }

    return { url, reddit, image }
  }
  return { url, reddit, image }
}
