// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import { beatMany, type Outcome } from "./baiter"
import { cleanTitle, extractPage, parseFeed, parseReader } from "./extract"
import { fetchArticle } from "./fetchPage"
import { cleanSearchReply, parseLines } from "./openai"
import { extractUrl, resolveUrl } from "./resolve"
import { DEFAULT_SETTINGS } from "./settings"
import type { Fetcher } from "./types"
import { splitAnswer, splitList } from "../components/Prose"
import { normaliseUrl, parseUrls } from "./urls"
import { isListTitle } from "./baiter"
import { listDigest } from "./extract"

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
  it("keeps list answers as bullet lines", () => {
    const out = parseLines("1: Three things to know\n• One\n• Two\n• Three\n2: Plain answer", 2)
    expect(out[0]).toBe("Three things to know\n• One\n• Two\n• Three")
    expect(out[1]).toBe("Plain answer")
    expect(splitList(out[0])).toEqual({ lead: "Three things to know", items: ["One", "Two", "Three"] })
    expect(splitList("Just one. Not a list.")).toBeNull()
  })
  it("spots list titles but not ages or prices", () => {
    expect(isListTitle("12 popular international candy bars we need in the USA")).toBe(true)
    expect(isListTitle("Top 3 actors for the role")).toBe(true)
    expect(isListTitle("102-year-old lady has a secret")).toBe(false)
    expect(isListTitle("Shares fall 15% after the announcement")).toBe(false)
    expect(isListTitle("Five things you need to know before chapter 3")).toBe(true)
    expect(isListTitle("The best chocolates in the world")).toBe(true)
    expect(isListTitle("Two runners up for the casting")).toBe(true)
    expect(isListTitle("My top ten picks")).toBe(true)
    expect(isListTitle("Minister resigns after scandal")).toBe(false)
  })
  it("digests a list article into one heading and lead per item", () => {
    const body = "A long enough paragraph that describes the item in some detail for the reader here."
    const text = `Intro paragraph that is long enough to be body text, not a heading, and ends with a full stop.\nAlpha — UK\n${body}\nBeta — France\n${body}\nGamma — Japan\n${body}`
    const d = listDigest(text) ?? ""
    expect(d.split("\n").filter((l) => /—/.test(l))).toHaveLength(3)
    expect(listDigest("Just one paragraph that is long enough to be body text and nothing else at all.")).toBeNull()
  })
  it("turns self-numbered list items into a list starting at item one", () => {
    const out = parseLines("1: Banned from April.\n2: A criminal offence.\n3: No vending machines.", 1)
    expect(out[0]).toBe("• Banned from April.\n• A criminal offence.\n• No vending machines.")
    expect(splitList(out[0])?.items).toHaveLength(3)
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

describe("round 4 fixes", () => {
  const SHELL = `<html><head><meta property="og:title" content="Big story headline"><meta property="og:description" content="The publisher's own summary says the answer is forty-two pounds."></head><body><div id="app"></div></body></html>`

  it("ignores fallbacks that return the same shell, and uses the page description last", async () => {
    const f = mk({ "https://s.com/a": { text: SHELL }, "https://s.com/feed/": { text: SHELL }, "https://s.com/rss": { text: SHELL } })
    const p = await fetchArticle("https://s.com/a", f, { readerFallback: false })
    expect(p?.via).toBe("meta")
    expect(p?.text).toContain("forty-two pounds")
  })

  it("only asks the archive after the reader has had its chance", async () => {
    const order: string[] = []
    const f: Fetcher = async (url) => {
      order.push(url)
      return { url, status: 404, text: "", contentType: "" }
    }
    await fetchArticle("https://s.com/a", f, { readerFallback: true })
    expect(order.findIndex((u) => u.includes("r.jina.ai"))).toBeLessThan(order.findIndex((u) => u.includes("archive.org")))
  })

  it("treats 'unable to access' replies as failures and strips tracking", () => {
    expect(cleanSearchReply("I'm unable to access the specific article you've linked due to website restrictions.")).toBeNull()
    expect(cleanSearchReply("UNREADABLE")).toBeNull()
    expect(cleanSearchReply("It costs £5 ([site.com](https://site.com/a?ito=1&utm_source=openai)).")).toBe("It costs £5.")
    expect(cleanSearchReply("See [this](https://a.com/x?utm_source=openai)")).toBe("See [this](https://a.com/x)")
  })

  it("caps the headline sentence and keeps the rest as prose", () => {
    const long = "The company is expected to " + "keep adding detail, ".repeat(12) + "before it finally ends. Second sentence here."
    const { head, rest } = splitAnswer(long)
    expect(head.length).toBeLessThanOrEqual(145)
    expect(head.endsWith("…")).toBe(true)
    expect(rest.startsWith("…")).toBe(true)
    expect(splitAnswer("Short one. Then more.")).toEqual({ head: "Short one.", rest: "Then more." })
  })
})

// ── YouTube and Reddit helpers ────
import { chaptersFrom, playerResponse, sampleTranscript, youtubeId } from "./youtube"

describe("youtubeId", () => {
  it("reads every common URL shape", () => {
    const id = "dQw4w9WgXcQ"
    for (const u of [
      `https://www.youtube.com/watch?v=${id}`,
      `https://youtu.be/${id}?t=5`,
      `https://m.youtube.com/watch?v=${id}&list=x`,
      `https://www.youtube.com/shorts/${id}`,
      `https://www.youtube.com/embed/${id}`,
      `https://www.youtube.com/live/${id}`,
      `https://music.youtube.com/watch?v=${id}`,
    ])
      expect(youtubeId(u)).toBe(id)
    expect(youtubeId("https://example.com/watch?v=dQw4w9WgXcQ")).toBeNull()
  })
})

describe("playerResponse", () => {
  it("parses braces inside strings", () => {
    const html = `<script>var ytInitialPlayerResponse = {"a":"}{","videoDetails":{"title":"T"}};var x=1</script>`
    expect(playerResponse(html)?.videoDetails?.title).toBe("T")
  })
})

describe("sampleTranscript", () => {
  it("keeps short text and samples long text", () => {
    expect(sampleTranscript("short", 100)).toBe("short")
    expect(sampleTranscript("a".repeat(5000), 600).length).toBeLessThanOrEqual(700)
  })
})

describe("chaptersFrom", () => {
  it("finds timestamped lines", () => {
    expect(chaptersFrom("0:00 Intro\n1:30 Main bit\nnot a chapter")).toContain("Intro")
  })
})

// ── Site colour ────
import { dominantColour } from "./siteColour"

describe("dominantColour", () => {
  const px = (r: number, g: number, b: number, n = 50) => new Uint8ClampedArray(Array.from({ length: n }, () => [r, g, b, 255]).flat())
  it("picks a colourful shade", () => {
    expect(dominantColour(px(220, 30, 30))).toMatch(/^hsl\((35[0-9]|[0-9]|1[0-9]?) /)
  })
  it("ignores greys, black and white", () => {
    expect(dominantColour(px(128, 128, 128))).toBeNull()
    expect(dominantColour(px(0, 0, 0))).toBeNull()
    expect(dominantColour(px(255, 255, 255))).toBeNull()
  })
})

// ── Thumbnails and pasted text ────

describe("thumbnails and link picking", () => {
  it("reads og:image from the page", () => {
    const html = `<html><head><title>T</title><meta property="og:image" content="/img/a.jpg"></head><body><p>${"word ".repeat(80)}</p></body></html>`
    expect(extractPage(html, "https://example.com/post").image).toBe("https://example.com/img/a.jpg")
  })
  it("finds links in messy text and trims punctuation", () => {
    expect(parseUrls("Look (https://a.com/x), and https://b.com/y. Also https://a.com/x!\nhttps://c.com/z…")).toEqual([
      "https://a.com/x",
      "https://b.com/y",
      "https://c.com/z",
    ])
  })
})

// ── Already beaten ────
import { beatenKey, beatenKeys } from "./beaten"

describe("beatenKey", () => {
  it("treats every YouTube shape of one video as the same page", () => {
    const k = beatenKey("https://youtu.be/dQw4w9WgXcQ?t=5")
    expect(beatenKey("https://www.youtube.com/watch?v=dQw4w9WgXcQ&pp=abc&list=x")).toBe(k)
    expect(beatenKey("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe(k)
  })
  it("only mirrors finished cards", () => {
    expect(
      beatenKeys([
        { original: "https://a.com/x?utm_source=z", status: "done", source: "https://a.com/x" },
        { original: "https://b.com/y", status: "pending" },
      ]),
    ).toEqual(["a.com/x"])
  })
})

// ── Updater ────
import { isNewer, pickRelease } from "./updater"

describe("updater", () => {
  it("compares versions numerically", () => {
    expect(isNewer("0.4.10", "0.4.9")).toBe(true)
    expect(isNewer("v0.5.0", "0.4.9")).toBe(true)
    expect(isNewer("0.4.8", "0.4.8")).toBe(false)
    expect(isNewer("0.4.7", "0.4.8")).toBe(false)
  })
  it("finds the APK in a release", () => {
    const r = pickRelease({
      tag_name: "v0.4.8",
      body: "notes",
      assets: [
        { name: "master-baiter-extension.zip", browser_download_url: "https://github.com/x/e.zip" },
        { name: "master-baiter.apk", browser_download_url: "https://github.com/x/a.apk" },
      ],
    })
    expect(r).toEqual({ version: "0.4.8", apkUrl: "https://github.com/x/a.apk", notes: "notes" })
    expect(pickRelease({ tag_name: "v1", assets: [] })).toBeNull()
  })
})
