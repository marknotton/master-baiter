import { clip, listDigest } from "./extract"
import { fetchArticle, type Page } from "./fetchPage"
import { VIDEO_BUDGET, fetchYouTube, youtubeId } from "./youtube"
import { withTimeout } from "./timeout"
import { askBatch, askWithSearch } from "./openai"
import { extractUrl, resolveUrl, type Resolved } from "./resolve"
import type { AppSettings, Fetcher, Usage } from "./types"

export type Job = { id: string; original: string }

export type Outcome =
  | {
      id: string
      ok: true
      title: string
      answer: string
      source: string
      via: string
      text?: string
      usage?: Usage
      icon?: string
      image?: string
      reddit?: string
      video?: boolean
    }
  | { id: string; ok: false; error: string }

type Hooks = {
  settings: AppSettings
  fetcher: Fetcher
  onStep?: (id: string, step: string) => void
  /** Everything that happened, in plain English, for the Details panel */
  onLog?: (id: string, line: string) => void
  /** Called as soon as each link has its answer, so the UI can fill in while others are still running */
  onResult: (o: Outcome) => void
  /** Extension only: read the transcript panel of the open YouTube tab */
  tabTranscript?: (id: string) => Promise<string | null>
}

const FIRST_PASS_CHARS = 2800 // about 700 tokens: titles of this kind are answered near the top
const RETRY_CHARS = 9000
const LIST_CHARS = 9000 // list articles spread their items over the whole page, so they get the longer window straight away
const BATCH_SIZE = 8
const PARALLEL = 4
const JOB_MS = 40000 // after this we stop climbing the fallback ladder and use what we have
const HARD_MS = 50000 // and after this the link is marked failed, whatever is still running

// Does the headline imply a list of things? A count ("12 best…", "five ways…", "Top 5"), or list wording with no count
// ("things you need to know", "the best…", "reasons why…"). Not an age, price, percentage or date. The AI makes the final call;
// this only decides whether to send the whole list article (one line per item) instead of the first few paragraphs.
const WORD_NUMBERS = "two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|hundred"
const LIST_WORDS =
  "things|ways|reasons|ideas|tips|facts|signs|rules|steps|lessons|mistakes|myths|questions|secrets|hacks|features|changes|best|worst|top|biggest|greatest|must|ranked|ranking|every|all the|need to know|here(?:'|’)s what|list of"
export const isListTitle = (title: string) =>
  /\b([2-9]|[1-9]\d)\b(?![-\s]?(year|yr|%|percent|million|billion|k\b|st\b|nd\b|rd\b|th\b|am\b|pm\b|minutes?|hours?|days?|weeks?|months?))/i.test(title) ||
  new RegExp(`\\b(${WORD_NUMBERS})\\b\\s+(?!years?\\b|months?\\b|days?\\b|weeks?\\b)\\w+`, "i").test(title) ||
  new RegExp(`\\b(${LIST_WORDS})\\b`, "i").test(title)

// The text the AI reads: for list headlines, one heading + lead per item so no item is cut off
const asked = (p: { title: string; text: string; video?: boolean }) => (!p.video && isListTitle(p.title) ? (listDigest(p.text) ?? p.text) : p.text)

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "")
  } catch {
    return u
  }
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) await fn(items[next++])
    }),
  )
}

// Turns a log line into the short live status shown on a pending card
export function statusFromLog(line: string): string | null {
  if (/→ (401|403|429)\b/.test(line)) return `Blocked (${line.match(/→ (\d+)/)?.[1]}), trying another way…`
  if (/→ (404|410)\b/.test(line)) return "Not found (404), trying another way…"
  if (/→ 5\d\d\b/.test(line)) return "Site error, trying another way…"
  if (/took longer/.test(line)) return "Timed out, trying another way…"
  if (/ failed: /.test(line)) return "Couldn't connect, trying another way…"
  if (/too little to use/.test(line)) return "Partial response, trying another way…"
  if (/Nothing usable/.test(line)) return "Nothing readable on the site"
  return null
}

const roundUsage = (u?: Usage): Usage | undefined =>
  u ? { ...u, input: Math.round(u.input), output: Math.round(u.output), calls: Math.max(1, Math.round(u.calls)) } : undefined

type Got = { job: Job; source: string; page: Page | null; reddit?: string; image?: string }

// ── Link(s) in, answer(s) out ────
// 1 follow each link and read it in code (in parallel), 2 send all the text in ONE AI request,
// 3 re-ask only the unanswered ones with more text, 4 AI web search only for pages we could not read at all.
export async function beatMany(jobs: Job[], hooks: Hooks): Promise<void> {
  const { settings, onStep = () => {}, onLog = () => {}, onResult } = hooks
  // Every network call is time-limited, including the link-following ones
  const fetcher: Fetcher = (u, h) => withTimeout(hooks.fetcher(u, h), 10000, "The request")
  const got: Got[] = []
  const usage = new Map<string, Usage>()
  // Batched requests are shared out evenly between their links
  const addUsage = (ids: string[], u: { input: number; output: number }) =>
    ids.forEach((id) => {
      const prev = usage.get(id) ?? { model: settings.model, input: 0, output: 0, calls: 0 }
      usage.set(id, {
        ...prev,
        input: prev.input + u.input / ids.length,
        output: prev.output + u.output / ids.length,
        calls: prev.calls + 1 / ids.length,
      })
    })

  await pool(jobs, PARALLEL, async (job) => {
    const log = (line: string) => {
      onLog(job.id, line)
      const status = statusFromLog(line)
      if (status) onStep(job.id, status)
    }
    try {
      log(`Link: ${job.original}`)
      onStep(job.id, "Looking up the link…")
      let resolved: Resolved
      try {
        resolved = await resolveUrl(job.original, fetcher)
        if (resolved.url !== extractUrl(job.original)) log(`Followed it to ${resolved.url}`)
        if (resolved.text) log("Got the text straight from the Reddit post")
      } catch (e) {
        // Can't traverse (blocked, offline): carry on with the link as given
        log(`Couldn't follow the link (${e instanceof Error ? e.message : "unknown"}), using it as given`)
        resolved = { url: extractUrl(job.original) ?? job.original }
      }
      const page: Page | null = resolved.text
        ? { title: resolved.title ?? "", text: resolved.text, via: "reddit" }
        : youtubeId(resolved.url)
          ? await withTimeout(
              fetchYouTube(youtubeId(resolved.url)!, fetcher, log, { tabTranscript: hooks.tabTranscript }),
              HARD_MS,
              "Reading the video page",
            )
          : await withTimeout(
              fetchArticle(resolved.url, fetcher, {
                readerFallback: settings.readerFallback,
                onStep: (s) => onStep(job.id, s),
                log,
                deadline: Date.now() + JOB_MS,
              }),
              HARD_MS,
              "Reading the page",
            )
      if (page) log(`Using ${page.via} text (${page.text.length.toLocaleString()} chars), title: ${page.title || "none"}`)
      // YouTube's own thumbnail, else the page's preview picture, else the Reddit post's
      const ytId = youtubeId(resolved.url)
      const image = ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : (page?.image ?? resolved.image)
      got.push({ job, source: resolved.url, page, reddit: resolved.reddit, image })
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e)
      onResult({ id: job.id, ok: false, error })
    }
  })

  const readable = got.filter((g) => g.page)
  const unreadable = got.filter((g) => !g.page)

  const finish = (g: Got, answer: string) => {
    if (!answer.trim()) return onResult({ id: g.job.id, ok: false, error: "The AI sent back an empty answer. Try again." })
    onResult({
      id: g.job.id,
      ok: true,
      title: g.page?.title || hostOf(g.source),
      answer,
      source: g.source,
      via: g.page?.via ?? "search",
      text: g.page ? clip(g.page.text, 3500) : undefined,
      usage: roundUsage(usage.get(g.job.id)),
      icon: g.page?.icon,
      image: g.image,
      reddit: g.reddit,
      video: g.page?.video,
    })
  }

  // 2 + 3: batched questions
  for (let i = 0; i < readable.length; i += BATCH_SIZE) {
    const chunk = readable.slice(i, i + BATCH_SIZE)
    chunk.forEach((g) => onStep(g.job.id, "Asking the AI…"))
    try {
      const blog = (l: string) => chunk.forEach((g) => onLog(g.job.id, l))
      const answers = await askBatch(
        settings,
        chunk.map((g) => ({
          title: g.page!.title,
          text: asked(g.page!),
          video: g.page!.video,
          max: g.page!.video ? VIDEO_BUDGET : isListTitle(g.page!.title) ? LIST_CHARS : undefined,
        })),
        FIRST_PASS_CHARS,
        blog,
        (u) =>
          addUsage(
            chunk.map((g) => g.job.id),
            u,
          ),
      )
      const retry: number[] = []
      answers.forEach((a, n) => (!a || a === "?" ? retry.push(n) : finish(chunk[n], a)))

      if (retry.length) {
        // Only re-ask items that were actually cut short; the rest genuinely don't say
        const longer = retry.filter((n) => !chunk[n].page!.video && chunk[n].page!.text.length > FIRST_PASS_CHARS)
        const second = longer.length
          ? await askBatch(
              settings,
              longer.map((n) => ({ title: chunk[n].page!.title, text: asked(chunk[n].page!) })),
              RETRY_CHARS,
              blog,
              (u) =>
                addUsage(
                  longer.map((n) => chunk[n].job.id),
                  u,
                ),
            )
          : []
        retry.forEach((n) => {
          const a = second[longer.indexOf(n)]
          finish(chunk[n], a && a !== "?" ? a : "Not stated on the page")
        })
      }
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e)
      chunk.forEach((g) => {
        onResult({ id: g.job.id, ok: false, error })
      })
    }
  }

  // 4: nothing readable, so let OpenAI browse. This is the expensive path.
  for (const g of unreadable) {
    onStep(g.job.id, "Page fought back, searching instead…")
    try {
      const answer = await askWithSearch(
        settings,
        g.source,
        (l) => onLog(g.job.id, l),
        (u) => addUsage([g.job.id], u),
      )
      if (!answer) {
        onResult({
          id: g.job.id,
          ok: false,
          error: "Couldn't read that page, and the AI couldn't open it either. Open the link to read it yourself.",
        })
        continue
      }
      finish(g, answer)
    } catch (e) {
      const why = e instanceof Error ? e.message : ""
      onResult({ id: g.job.id, ok: false, error: `Couldn't read that page. ${why}`.trim() })
    }
  }
}
