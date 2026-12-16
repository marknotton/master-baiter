import { clip } from "./extract"
import type { Fetcher } from "./types"

// ── Reddit comments (only fetched when the "Summarise comments" button is pressed) ────
export type Comment = { author: string; score: number; text: string }

const BAD = /^\[(deleted|removed)\]$/i
const keep = (c: Comment) => c.text.length > 15 && !BAD.test(c.text.trim()) && c.author !== "AutoModerator"

export async function fetchComments(
  postUrl: string,
  fetcher: Fetcher,
  log: (l: string) => void,
): Promise<{ title: string; comments: Comment[] } | null> {
  const clean = postUrl.replace(/[?#].*$/, "").replace(/\/$/, "")

  // 1. JSON (works when signed in)
  try {
    const res = await fetcher(`${clean}.json?sort=top&limit=40&depth=1&raw_json=1`, { Accept: "application/json" })
    log(`GET comments .json → ${res.status}, ${res.text.length.toLocaleString()} chars`)
    if (res.status < 400) {
      const data = JSON.parse(res.text)
      const title: string = data?.[0]?.data?.children?.[0]?.data?.title ?? ""
      const comments = ((data?.[1]?.data?.children ?? []) as { kind: string; data: Record<string, unknown> }[])
        .filter((c) => c.kind === "t1" && !c.data.stickied)
        .map((c) => ({ author: String(c.data.author ?? ""), score: Number(c.data.score ?? 0), text: String(c.data.body ?? "") }))
        .filter(keep)
      if (comments.length) return { title, comments: top(comments) }
    }
  } catch (e) {
    log(`Comments .json failed: ${e instanceof Error ? e.message : String(e)}`)
  }

  // 2. The page's own HTML: top-level comments are rendered into it
  try {
    const res = await fetcher(clean, { Accept: "text/html" })
    log(`GET comments page → ${res.status}, ${res.text.length.toLocaleString()} chars`)
    if (res.status < 400) {
      const doc = new DOMParser().parseFromString(res.text, "text/html")
      const title = doc.querySelector("shreddit-post")?.getAttribute("post-title") ?? ""
      const comments = Array.from(doc.querySelectorAll("shreddit-comment"))
        .filter((el) => (el.getAttribute("depth") ?? "0") === "0")
        .map((el) => ({
          author: el.getAttribute("author") ?? "",
          score: Number(el.getAttribute("score") ?? 0),
          text: el.querySelector('[slot="comment"]')?.textContent?.replace(/\s+/g, " ").trim() ?? "",
        }))
        .filter(keep)
      if (comments.length) return { title, comments: top(comments) }
    }
  } catch (e) {
    log(`Comments page failed: ${e instanceof Error ? e.message : String(e)}`)
  }
  return null
}

// Best-scored first, a handful only, each cut short: this is what keeps the request cheap
const top = (list: Comment[]) =>
  [...list]
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((c) => ({ ...c, text: clip(c.text.replace(/\s+/g, " ").trim(), 300) }))

// ── Settings: "am I signed in?" ────
export async function checkRedditLogin(fetcher: Fetcher): Promise<string> {
  try {
    const res = await fetcher("https://www.reddit.com/api/me.json", { Accept: "application/json" })
    if (res.status === 403 || res.status === 429) return `Reddit blocked the request (${res.status}). Signing in may fix it.`
    if (res.status >= 400) return `Reddit answered ${res.status}.`
    const name = JSON.parse(res.text)?.data?.name
    return name ? `✓ Signed in as u/${name}` : "Reddit is reachable, but you're not signed in."
  } catch (e) {
    return `Couldn't reach Reddit (${e instanceof Error ? e.message : "network error"}).`
  }
}
