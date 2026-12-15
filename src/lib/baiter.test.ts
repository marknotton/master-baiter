// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import { parseAnswer } from "./baiter"
import { extractPage } from "./extract"
import { extractUrl, resolveUrl } from "./resolve"
import type { Fetcher } from "./types"

const mk =
  (map: Record<string, { url?: string; text?: string; status?: number }>): Fetcher =>
  async (url) => {
    const hit = map[url]
    if (!hit) throw new Error("unexpected fetch " + url)
    return { url: hit.url ?? url, status: hit.status ?? 200, text: hit.text ?? "", contentType: "" }
  }

describe("resolveUrl", () => {
  it("pulls a url out of shared text", () => {
    expect(extractUrl("Cool story https://example.com/a?b=1.")).toBe("https://example.com/a?b=1")
  })

  it("unwraps google.com/url", async () => {
    const r = await resolveUrl("https://www.google.com/url?q=https%3A%2F%2Fexample.com%2Fx&sa=U", mk({}))
    expect(r.url).toBe("https://example.com/x")
  })

  it("follows share.google redirects", async () => {
    const r = await resolveUrl(
      "https://share.google/abc",
      mk({ "https://share.google/abc": { url: "https://site.com/story" } }),
    )
    expect(r.url).toBe("https://site.com/story")
  })

  it("follows a reddit link post to its source", async () => {
    const json = JSON.stringify([
      { data: { children: [{ data: { url_overridden_by_dest: "https://news.com/a", is_self: false } }] } },
    ])
    const r = await resolveUrl(
      "https://www.reddit.com/r/x/comments/1/title/",
      mk({ "https://www.reddit.com/r/x/comments/1/title.json?raw_json=1": { text: json } }),
    )
    expect(r.url).toBe("https://news.com/a")
  })

  it("uses reddit self post text directly", async () => {
    const json = JSON.stringify([{ data: { children: [{ data: { title: "T", selftext: "Body", is_self: true } }] } }])
    const r = await resolveUrl(
      "https://www.reddit.com/r/x/comments/1/title/",
      mk({ "https://www.reddit.com/r/x/comments/1/title.json?raw_json=1": { text: json } }),
    )
    expect(r.text).toContain("Body")
  })
})

describe("extract + parse", () => {
  it("strips cookie junk", () => {
    const { title, text } = extractPage(
      '<html><head><meta property="og:title" content="Why?"></head><body><div class="cookie-banner"><p>Accept all the cookies please thanks</p></div><article><p>The answer is forty-two, obviously.</p></article></body></html>',
    )
    expect(title).toBe("Why?")
    expect(text).toContain("forty-two")
    expect(text).not.toContain("cookies")
  })

  it("splits heading and answer", () => {
    expect(parseAnswer("**Why?**\n42")).toEqual({ heading: "Why?", answer: "42" })
  })
})
