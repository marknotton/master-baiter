import { estimateCost, formatCost } from "./pricing"
import type { Usage } from "./types"

// ── Local history ────
// Stored on the device (localStorage) and capped so it never grows without limit.
export type EntryStatus = "pending" | "done" | "error"

export type Entry = {
  id: string
  /** The link as it was pasted or shared */
  original: string
  /** The page the answer really came from (after Google/Reddit hops) */
  source?: string
  title?: string
  answer?: string
  /** A few paragraphs of extra detail, fetched only when "Show more" is tapped */
  detail?: string
  /** The article text the answer came from, kept for recent cards so "Show more" needs no re-fetch */
  text?: string
  via?: string
  usage?: Usage
  /** The site's own icon, found on its page (the card falls back to a lookup service, then a letter) */
  icon?: string
  /** Preview picture shown across the top of the card */
  image?: string
  /** The Reddit post this came from, so comments can be summarised on request */
  reddit?: string
  /** AI summary of the top Reddit comments (only fetched when asked) */
  comments?: string
  video?: boolean
  status: EntryStatus
  step?: string
  error?: string
  /** Human-readable trail of what happened, for the Details panel */
  log?: string[]
  createdAt: number
}

const KEY = "master-baiter:history"
const MAX = 200

export function loadHistory(): Entry[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]")
    return Array.isArray(list) ? list.filter((e) => e && typeof e.id === "string" && typeof e.original === "string") : []
  } catch {
    return []
  }
}

export function saveHistory(entries: Entry[]) {
  try {
    // Don't store transient progress text
    // Only recent cards keep their article text and log, so storage stays small
    const clean = entries
      .slice(0, MAX)
      .map(({ step: _step, ...rest }, i) =>
        i < 30 ? rest : { ...rest, text: undefined, log: rest.status === "error" ? rest.log : undefined },
      )
    localStorage.setItem(KEY, JSON.stringify(clean))
  } catch {
    // Storage full or blocked: history is a nicety, never break the app over it
  }
}

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

// ── Debug report: plain text a person can read and paste to someone who can help ────
export function debugReport(e: Entry, ctx: { version: string; runtime: string; model: string }): string {
  return [
    "Master Baiter debug report",
    `Version ${ctx.version} · ${ctx.runtime} · model ${ctx.model}`,
    `Device: ${typeof navigator === "undefined" ? "unknown" : navigator.userAgent}`,
    `When: ${new Date(e.createdAt).toLocaleString("en-GB")}`,
    "",
    `Link: ${e.original}`,
    e.source && e.source !== e.original ? `Resolved to: ${e.source}` : "",
    `Result: ${e.status === "error" ? `failed: ${e.error}` : e.status === "done" ? `answered via ${e.via}` : "still working"}`,
    usageLine(e.usage),
    "",
    "What happened:",
    ...(e.log?.length ? e.log : ["(no log was recorded)"]),
  ]
    .filter((l, i, a) => l !== "" || a[i - 1] !== "")
    .join("\n")
}

export function usageLine(u?: Usage): string {
  if (!u) return "AI: not used (no tokens spent)"
  return `AI: ${u.model}, ${u.calls} request${u.calls === 1 ? "" : "s"}, ${u.input.toLocaleString()} tokens in, ${u.output.toLocaleString()} out, estimated cost ${formatCost(estimateCost(u.model, u.input, u.output))} (links sent together share one request)`
}

// ── "Copy AI prompt": everything known about a link, phrased so it can be pasted into any AI chat ────
export function aiPrompt(e: Entry): string {
  const link = e.source ?? e.original.match(/https?:\/\/\S+/)?.[0] ?? e.original
  const parts = [
    "I used a tool to skip the clickbait on a link and want to know more about it. Here is what it found.",
    "",
    `Title: ${e.title ?? "(unknown)"}`,
    `Link: ${link}`,
    e.reddit && e.reddit !== link ? `Reddit post: ${e.reddit}` : "",
    "",
    "Short answer:",
    e.answer ?? "(none)",
  ]
  if (e.detail) parts.push("", "More detail:", e.detail)
  if (e.comments) parts.push("", "What the top Reddit comments say:", e.comments)
  // The article text is only kept for recent cards, and a short excerpt keeps the prompt cheap to paste
  if (e.text) parts.push("", "Excerpt from the page:", e.text.slice(0, 1500))
  parts.push(
    "",
    "Please tell me more about this: give useful background, say whether the claim holds up, and point out anything the summary may have missed.",
  )
  return parts.filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n")
}
