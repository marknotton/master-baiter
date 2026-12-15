import type { Fetcher } from "./types"

export type Resolved = {
  url: string
  /** Set when the content is already known (e.g. a Reddit self post) */
  title?: string
  text?: string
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

async function resolveReddit(url: string, fetcher: Fetcher): Promise<Resolved> {
  // Short share links (/s/xxxx, redd.it/xxxx) redirect to the full post
  let postUrl = url
  if (/\/s\/|redd\.it/.test(url)) {
    const res = await fetcher(url, { Accept: "text/html" })
    postUrl = res.url
  }
  const u = new URL(postUrl)
  const json = `https://www.reddit.com${u.pathname.replace(/\/$/, "")}.json?raw_json=1`
  const res = await fetcher(json, { Accept: "application/json" })
  if (res.status >= 400) return { url: postUrl }

  try {
    const post = JSON.parse(res.text)?.[0]?.data?.children?.[0]?.data
    if (!post) return { url: postUrl }
    const dest: string | undefined = post.url_overridden_by_dest
    if (dest && !post.is_self && !isReddit(host(dest))) return { url: dest }
    return {
      url: postUrl,
      title: post.title,
      text: [post.title, post.selftext].filter(Boolean).join("\n"),
    }
  } catch {
    return { url: postUrl }
  }
}

export async function resolveUrl(input: string, fetcher: Fetcher): Promise<Resolved> {
  let url = extractUrl(input)
  if (!url) throw new Error("No link found")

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
      if (r.text || r.url === url) return r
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
      if (!next) return { url }
      url = next
      continue
    }

    return { url }
  }
  return { url }
}
