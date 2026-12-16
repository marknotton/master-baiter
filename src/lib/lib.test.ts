// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import { beatMany, type Outcome } from "./baiter"
import { cleanTitle, extractPage, parseFeed, parseReader } from "./extract"
import { fetchArticle } from "./fetchPage"
import { parseLines } from "./openai"
import { extractUrl, resolveUrl } from "./resolve"
import { DEFAULT_SETTINGS } from "./settings"
import type { Fetcher } from "./types"
import { normaliseUrl, parseUrls } from "./urls"

const mk =
  (map: Record<string, { url?: string; text?: string; status?: number }>): Fetcher =>
  async (url) => {
    const hit = map[url]
    if (!hit) return { url, status: 404, text: "", contentType: "" }
    return { url: hit.url ?? url, status: hit.status ?? 200, text: hit.text ?? "", contentType: "text/html" }
  }

const BODY = "<p>" + "The answer is forty-two, and here is a long enough paragraph to count as an article body. ".repeat(8) + "</p>"
const page = (title: string) =>
  `<html><head><meta property="og:title" content="${title}"></head><body><article>${BODY}</article></body></html>`

describe("urls", () => {
  it("splits on spaces, commas and new lines, and dedupes", () => {
    expect(parseUrls("https://a.com/x, https://b.com/y\nhttps://a.com/x https://c.com.")).toEqual([
      "https://a.com/x",
      "https://b.com/y",
      "https://c.com",
    ])
  })
  it("finds a link inside share text", () => {
    expect(extractUrl("Cool story https://example.com/a?b=1.")).toBe("https://example.com/a?b=1")
  })
})

describe("normaliseUrl", () => {
  it("ignores tracking, www, fragments and trailing slashes", () => {
    const a = normaliseUrl("https://www.dailymail.com/news/article-1/x.html?ito=1490&ns_campaign=a#comments")
    expect(a).toBe(normaliseUrl("http://dailymail.com/news/article-1/x.html/"))
    expect(normaliseUrl("https://a.com/p?id=1")).not.toBe(normaliseUrl("https://a.com/p?id=2"))
  })
})

describe("resolveUrl", () => {
  it("unwraps google.com/url", async () => {
    const r = await resolveUrl("https://www.google.com/url?q=https%3A%2F%2Fexample.com%2Fx&sa=U", mk({}))
    expect(r.url).toBe("https://example.com/x")
  })
  it("follows share.google redirects", async () => {
    const r = await resolveUrl("https://share.google/abc", mk({ "https://share.google/abc": { url: "https://site.com/story" } }))
    expect(r.url).toBe("https://site.com/story")
  })
  it("follows a reddit link post to its source", async () => {
    const json = JSON.stringify([{ data: { children: [{ data: { url_overridden_by_dest: "https://news.com/a", is_self: false } }] } }])
    const r = await resolveUrl(
      "https://www.reddit.com/r/x/comments/1/title/",
      mk({ "https://www.reddit.com/r/x/comments/1/title.json?raw_json=1": { text: json } }),
    )
    expect(r.url).toBe("https://news.com/a")
  })
})

describe("extraction", () => {
  it("cleans titles and strips cookie junk", () => {
    expect(cleanTitle("Why do cats purr? | The Daily Paper")).toBe("Why do cats purr?")
    const a = extractPage(page("Why?"))
    expect(a.title).toBe("Why?")
    expect(a.text).toContain("forty-two")
  })
  it("parses reader output", () => {
    const a = parseReader("Title: Hello | Site\n\nURL Source: x\n\nMarkdown Content:\n# Hi\nSee [this](http://a.b) now")
    expect(a.text).toContain("See this now")
  })
  it("finds the matching entry in an RSS feed", () => {
    const xml = `<rss><channel><item><title>T</title><link>https://s.com/p/1/</link><description>&lt;p&gt;Body text&lt;/p&gt;</description></item></channel></rss>`
    expect(parseFeed(xml, "https://www.s.com/p/1")?.text).toBe("Body text")
  })
  it("parses numbered answers", () => {
    expect(parseLines("1: Forty-two\n2: A thing\n   that wraps\n3: ?", 3)).toEqual(["Forty-two", "A thing that wraps", "?"])
  })
})

describe("fetch ladder", () => {
  it("falls back to the archive when the site blocks us", async () => {
    const f = mk({
      "https://blocked.com/a": { status: 403 },
      "https://web.archive.org/web/2id_/https://blocked.com/a": { text: page("Archived") },
    })
    const p = await fetchArticle("https://blocked.com/a", f, { readerFallback: false })
    expect(p?.via).toBe("archive")
  })
  it("uses a feed entry when the page is blocked", async () => {
    const xml = `<rss><channel><item><title>T</title><link>https://b.com/a</link><description>${BODY.replace(/</g, "&lt;")}</description></item></channel></rss>`
    const p = await fetchArticle("https://b.com/a", mk({ "https://b.com/a": { status: 403 }, "https://b.com/feed/": { text: xml } }), {
      readerFallback: false,
    })
    expect(p?.via).toBe("feed")
  })
  it("uses the reader service last", async () => {
    const p = await fetchArticle(
      "https://b.com/a",
      mk({ "https://r.jina.ai/https://b.com/a": { text: `Title: T\n\nMarkdown Content:\n${"Long body sentence here. ".repeat(30)}` } }),
      { readerFallback: true },
    )
    expect(p?.via).toBe("reader")
  })
  it("returns null when everything fails", async () => {
    expect(await fetchArticle("https://x.com/a", mk({}), { readerFallback: true })).toBeNull()
  })
})

describe("beatMany", () => {
  it("sends several links in ONE AI request", async () => {
    const calls: string[] = []
    const realFetch = globalThis.fetch
    globalThis.fetch = (async (_u: string, init: RequestInit) => {
      calls.push(String(init.body))
      return new Response(JSON.stringify({ choices: [{ message: { content: "1: Forty-two\n2: Blue" } }] }), { status: 200 })
    }) as typeof fetch
    const out: Outcome[] = []
    await beatMany(
      [
        { id: "a", original: "https://one.com/a" },
        { id: "b", original: "https://two.com/b" },
      ],
      {
        settings: { ...DEFAULT_SETTINGS, apiKey: "sk-test" },
        fetcher: mk({ "https://one.com/a": { text: page("One?") }, "https://two.com/b": { text: page("Two?") } }),
        onResult: (o) => out.push(o),
      },
    )
    globalThis.fetch = realFetch
    expect(calls).toHaveLength(1)
    expect(out.map((o) => (o.ok ? o.answer : o.error)).sort()).toEqual(["Blue", "Forty-two"])
    expect(calls[0].length).toBeLessThan(3500)
  })
})
