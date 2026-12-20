import { Readability } from "@mozilla/readability"

export type Article = { title: string; text: string; description?: string; icon?: string; image?: string }

// ── Reader-style extraction, done in code so the model only ever sees the article ────
// Order: JSON-LD article body (cleanest) -> Readability -> plain paragraph scrape

const compact = (s: string) =>
  s
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 1)
    .join("\n")

// "Why do cats purr? | The Daily Whatever" -> "Why do cats purr?"
export function cleanTitle(raw: string): string {
  const t = raw.replace(/\s+/g, " ").trim()
  const parts = t.split(/\s+[|–—·»]\s+|\s+-\s+(?=[^-]{1,28}$)/)
  return parts.length > 1 && parts[0].length > 12 ? parts[0].trim() : t
}

function fromJsonLd(doc: Document): string {
  for (const s of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      const walk = (n: unknown): string => {
        if (Array.isArray(n)) return n.map(walk).find(Boolean) ?? ""
        if (n && typeof n === "object") {
          const o = n as Record<string, unknown>
          if (typeof o.articleBody === "string" && o.articleBody.length > 200) return o.articleBody
          return walk(o["@graph"]) || ""
        }
        return ""
      }
      const body = walk(JSON.parse(s.textContent ?? ""))
      if (body) return body
    } catch {
      // Malformed JSON-LD is common, just move on
    }
  }
  return ""
}

// Headline-level facts from structured data: often enough to answer when the body is walled off
function jsonLdDescription(doc: Document): string {
  for (const s of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      const walk = (n: unknown): string => {
        if (Array.isArray(n)) return n.map(walk).find(Boolean) ?? ""
        if (n && typeof n === "object") {
          const o = n as Record<string, unknown>
          if (typeof o.description === "string" && o.description.length > 40) return o.description
          return walk(o["@graph"]) || ""
        }
        return ""
      }
      const d = walk(JSON.parse(s.textContent ?? ""))
      if (d) return d
    } catch {
      // Malformed JSON-LD, ignore
    }
  }
  return ""
}

// The page's preview picture (og:image / twitter:image), from the HTML already fetched so it costs nothing
function pageImage(doc: Document, base: string): string | undefined {
  const href =
    [
      'meta[property="og:image:secure_url"]',
      'meta[property="og:image"]',
      'meta[name="twitter:image"]',
      'meta[name="twitter:image:src"]',
      'meta[property="twitter:image"]',
    ]
      .map((q) => doc.querySelector(q)?.getAttribute("content"))
      .find(Boolean) ?? doc.querySelector('link[rel="image_src"][href]')?.getAttribute("href")
  if (!href) return undefined
  try {
    const u = new URL(href, base)
    return u.protocol === "https:" ? u.href : undefined
  } catch {
    return undefined
  }
}

// The site's own icon, taken from the page so no third party is needed
function pageIcon(doc: Document, base: string): string | undefined {
  const href =
    doc.querySelector('link[rel~="icon"][href]')?.getAttribute("href") ??
    doc.querySelector('link[rel="apple-touch-icon"][href]')?.getAttribute("href") ??
    doc.querySelector('link[rel="shortcut icon"][href]')?.getAttribute("href")
  if (!href) return undefined
  try {
    const u = new URL(href, base)
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : undefined
  } catch {
    return undefined
  }
}

export function extractPage(html: string, url = "https://example.com/"): Article {
  const doc = new DOMParser().parseFromString(html, "text/html")
  const meta = (p: string) => doc.querySelector(`meta[property="${p}"],meta[name="${p}"]`)?.getAttribute("content")?.trim() ?? ""
  const description = meta("og:description") || meta("description") || meta("twitter:description") || jsonLdDescription(doc)
  const metaTitle = meta("og:title") || meta("twitter:title")

  // Readability edits the document, so give it a clone and keep the original for JSON-LD
  let title = ""
  let text = fromJsonLd(doc)
  if (text.length < 400) {
    try {
      const clone = doc.cloneNode(true) as Document
      const base = clone.createElement("base")
      base.href = url
      clone.head?.prepend(base)
      const art = new Readability(clone).parse()
      title = art?.title ?? ""
      text = art?.textContent ?? ""
    } catch {
      text = ""
    }
  }
  if (text.length < 400) {
    doc.querySelectorAll("script,style,noscript,svg,iframe,nav,footer,aside,form,header").forEach((e) => e.remove())
    text = Array.from(doc.querySelectorAll("h1,h2,h3,p,li,blockquote"))
      .map((e) => e.textContent ?? "")
      .filter((t) => t.trim().length > 30)
      .join("\n")
  }

  const h1 = doc.querySelector("h1")?.textContent ?? ""
  const best = cleanTitle(metaTitle || title || h1 || doc.title || "")
  text = compact(text)
  // A meta description is often the answer itself, so keep it when the body doesn't repeat it
  if (description && !text.includes(description.slice(0, 40))) text = `${description}\n${text}`
  return { title: best, text, description, icon: pageIcon(doc, url), image: pageImage(doc, url) }
}

/** Trim to a budget without cutting mid-sentence if we can help it */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("\n"))
  return end > max * 0.6 ? cut.slice(0, end + 1) : cut
}

// ── Other formats we may be handed ────
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html")
  return compact(
    Array.from(doc.body?.querySelectorAll("p,li,h2,h3,blockquote") ?? [])
      .map((e) => e.textContent ?? "")
      .join("\n") ||
      doc.body?.textContent ||
      "",
  )
}

// r.jina.ai answers with "Title: …\n\nURL Source: …\n\nMarkdown Content:\n…"
export function parseReader(raw: string): Article {
  const title = raw.match(/^Title:\s*(.+)$/m)?.[1] ?? ""
  const body = raw.split(/Markdown Content:\s*/)[1] ?? raw
  const text = body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_`>]+/g, "")
  return { title: cleanTitle(title), text: compact(text) }
}

// RSS or Atom: find the entry for this page and return its content
export function parseFeed(xml: string, pageUrl: string): Article | null {
  const doc = new DOMParser().parseFromString(xml, "text/xml")
  const norm = (u: string) => {
    try {
      const x = new URL(u)
      return x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/$/, "")
    } catch {
      return u
    }
  }
  const want = norm(pageUrl)
  for (const item of Array.from(doc.querySelectorAll("item, entry"))) {
    const links = [
      item.querySelector("link")?.textContent,
      item.querySelector("link")?.getAttribute("href"),
      item.querySelector("guid")?.textContent,
      item.querySelector("id")?.textContent,
    ].filter(Boolean) as string[]
    if (!links.some((l) => norm(l.trim()) === want)) continue
    const body =
      item.getElementsByTagName("content:encoded")[0]?.textContent ||
      item.querySelector("content")?.textContent ||
      item.querySelector("description")?.textContent ||
      item.querySelector("summary")?.textContent ||
      ""
    const text = htmlToText(body)
    if (text) return { title: cleanTitle(item.querySelector("title")?.textContent ?? ""), text }
  }
  return null
}

// ── List articles: one heading plus the start of its paragraph per item ────
// A "12 best…" article spreads its items over thousands of characters, so a plain cut-off would lose the later ones.
// Headings are short lines that don't end like a sentence. Null when there aren't enough to look like a list.
export function listDigest(text: string): string | null {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean)
  const isHeading = (l: string) => l.length >= 4 && l.length <= 90 && !/[.!?:,;]$/.test(l) && !/commission|getty|images?$|shutterstock|photo/i.test(l)
  const out: string[] = []
  let count = 0
  for (let i = 0; i < lines.length; i++) {
    if (!isHeading(lines[i])) continue
    const body = lines.slice(i + 1).find((l) => !isHeading(l) && l.length > 60)
    out.push(body ? `${lines[i]}\n${body.slice(0, 180)}` : lines[i])
    count++
  }
  return count >= 3 ? out.join("\n") : null
}
