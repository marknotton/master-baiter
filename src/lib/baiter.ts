import { fetchArticle, type Page } from "./fetchPage"
import { askBatch, askWithSearch } from "./openai"
import { extractUrl, resolveUrl, type Resolved } from "./resolve"
import type { AppSettings, Fetcher } from "./types"

export type Job = { id: string; original: string }

export type Outcome =
  | { id: string; ok: true; title: string; answer: string; source: string; via: string }
  | { id: string; ok: false; error: string }

type Hooks = {
  settings: AppSettings
  fetcher: Fetcher
  onStep?: (id: string, step: string) => void
  /** Called as soon as each link has its answer, so the UI can fill in while others are still running */
  onResult: (o: Outcome) => void
}

const FIRST_PASS_CHARS = 2800 // about 700 tokens: titles of this kind are answered near the top
const RETRY_CHARS = 9000
const BATCH_SIZE = 8
const PARALLEL = 4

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

type Got = { job: Job; source: string; page: Page | null }

// ── Link(s) in, answer(s) out ────
// 1 follow each link and read it in code (in parallel), 2 send all the text in ONE AI request,
// 3 re-ask only the unanswered ones with more text, 4 AI web search only for pages we could not read at all.
export async function beatMany(jobs: Job[], hooks: Hooks): Promise<void> {
  const { settings, fetcher, onStep = () => {}, onResult } = hooks
  const got: Got[] = []

  await pool(jobs, PARALLEL, async (job) => {
    try {
      onStep(job.id, "Following the link…")
      let resolved: Resolved
      try {
        resolved = await resolveUrl(job.original, fetcher)
      } catch {
        // Can't traverse (blocked, offline): carry on with the link as given
        resolved = { url: extractUrl(job.original) ?? job.original }
      }
      const page: Page | null = resolved.text
        ? { title: resolved.title ?? "", text: resolved.text, via: "reddit" }
        : await fetchArticle(resolved.url, fetcher, {
            readerFallback: settings.readerFallback,
            onStep: (s) => onStep(job.id, s),
          })
      got.push({ job, source: resolved.url, page })
    } catch (e) {
      onResult({ id: job.id, ok: false, error: e instanceof Error ? e.message : String(e) })
    }
  })

  const readable = got.filter((g) => g.page)
  const unreadable = got.filter((g) => !g.page)

  const finish = (g: Got, answer: string) =>
    onResult({
      id: g.job.id,
      ok: true,
      title: g.page?.title || hostOf(g.source),
      answer,
      source: g.source,
      via: g.page?.via ?? "search",
    })

  // 2 + 3: batched questions
  for (let i = 0; i < readable.length; i += BATCH_SIZE) {
    const chunk = readable.slice(i, i + BATCH_SIZE)
    chunk.forEach((g) => onStep(g.job.id, "Beating the bait…"))
    try {
      const answers = await askBatch(
        settings,
        chunk.map((g) => ({ title: g.page!.title, text: g.page!.text })),
        FIRST_PASS_CHARS,
      )
      const retry: number[] = []
      answers.forEach((a, n) => (!a || a === "?" ? retry.push(n) : finish(chunk[n], a)))

      if (retry.length) {
        // Only re-ask items that were actually cut short; the rest genuinely don't say
        const longer = retry.filter((n) => chunk[n].page!.text.length > FIRST_PASS_CHARS)
        const second = longer.length
          ? await askBatch(
              settings,
              longer.map((n) => ({ title: chunk[n].page!.title, text: chunk[n].page!.text })),
              RETRY_CHARS,
            )
          : []
        retry.forEach((n) => {
          const a = second[longer.indexOf(n)]
          finish(chunk[n], a && a !== "?" ? a : "Not stated on the page")
        })
      }
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e)
      chunk.forEach((g) => onResult({ id: g.job.id, ok: false, error }))
    }
  }

  // 4: nothing readable, so let OpenAI browse. This is the expensive path.
  for (const g of unreadable) {
    onStep(g.job.id, "Page fought back, searching instead…")
    try {
      finish(g, await askWithSearch(settings, g.source))
    } catch (e) {
      const why = e instanceof Error ? e.message : ""
      onResult({ id: g.job.id, ok: false, error: `Couldn't read that page. ${why}`.trim() })
    }
  }
}
