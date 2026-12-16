import { useCallback, useEffect, useRef, useState } from "react"
import { beatMany, type Job, type Outcome } from "../lib/baiter"
import { fetchArticle } from "../lib/fetchPage"
import { askConsensus, askDetail } from "../lib/openai"
import { loadHistory, newId, saveHistory, type Entry } from "../lib/history"
import { fetcher, runtimeLabel, shareBeaten, tabTranscript } from "../lib/platform"
import { fetchComments } from "../lib/reddit"
import type { AppSettings } from "../lib/types"
import { beatenKey, beatenKeys } from "../lib/beaten"
import { parseUrls } from "../lib/urls"

const WATCHDOG_MS = 120000 // nothing is allowed to sit on "working" longer than this
const LOG_MAX = 80

// ── History + queue ────
// Every link becomes a card straight away (pending), fills in when its answer lands, and is saved locally.
// Anything still pending when the app was closed is picked up again on the next launch.
export function useBaiter(settings: AppSettings, ready: boolean) {
  const [entries, setEntries] = useState<Entry[]>(loadHistory)
  // Always the latest list, so work can be started from it without waiting for React to run an updater
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const running = useRef(new Map<string, number>())
  const commentsRef = useRef<(e: Entry) => Promise<void>>(undefined)
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const patch = useCallback(
    (id: string, p: Partial<Entry>) => setEntries((list) => list.map((e) => (e.id === id ? { ...e, ...p } : e))),
    [],
  )

  // The popup and the full-screen tab share one history: a change made in the other window shows up here live.
  // That update must not be saved straight back, or the two windows would keep rewriting each other.
  const fromOtherWindow = useRef(false)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== "master-baiter:history") return
      fromOtherWindow.current = true
      setEntries(loadHistory())
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [])

  useEffect(() => {
    if (fromOtherWindow.current) {
      fromOtherWindow.current = false
      return
    }
    const t = setTimeout(() => {
      saveHistory(entries)
      shareBeaten(beatenKeys(entries))
    }, 250)
    return () => clearTimeout(t)
  }, [entries])

  const log = useCallback((id: string, line: string) => {
    const t0 = running.current.get(id) ?? Date.now()
    const stamp = `+${((Date.now() - t0) / 1000).toFixed(1)}s`
    setEntries((list) => list.map((e) => (e.id === id ? { ...e, log: [...(e.log ?? []), `${stamp}  ${line}`].slice(-LOG_MAX) } : e)))
  }, [])

  const run = useCallback(
    async (jobs: Job[]) => {
      jobs = jobs.filter((j) => !running.current.has(j.id))
      if (!jobs.length) return
      jobs.forEach((j) => running.current.set(j.id, Date.now()))
      jobs.forEach((j) => patch(j.id, { log: [`+0.0s  Started (${runtimeLabel}, ${settingsRef.current.model})`] }))

      const fail = (id: string, error: string) => {
        if (!running.current.has(id)) return
        log(id, `Failed: ${error}`)
        running.current.delete(id)
        patch(id, { status: "error", error, step: undefined })
      }
      const onResult = (o: Outcome) => {
        // A result that arrives after the watchdog gave up is ignored
        if (!running.current.has(o.id)) return
        if (!o.ok) return fail(o.id, o.error)
        log(o.id, `Answer: ${o.answer}`)
        running.current.delete(o.id)
        patch(o.id, {
          status: "done",
          title: o.title,
          answer: o.answer,
          source: o.source,
          via: o.via,
          text: o.text,
          usage: o.usage,
          icon: o.icon,
          image: o.image,
          reddit: o.reddit,
          video: o.video,
          comments: undefined,
          detail: undefined,
          step: undefined,
          error: undefined,
        })
        // Off by default because it costs a second AI call. The manual button on the card does the same thing.
        if (settingsRef.current.autoComments && o.reddit) {
          commentsRef
            .current?.({ id: o.id, reddit: o.reddit, title: o.title } as Entry)
            .catch((err) => log(o.id, `Comments: ${err instanceof Error ? err.message : "failed"}`))
        }
      }

      // Last line of defence against a card stuck on "working"
      const watchdog = setTimeout(
        () => jobs.forEach((j) => fail(j.id, `Gave up after ${WATCHDOG_MS / 1000}s with no answer.`)),
        WATCHDOG_MS,
      )
      try {
        await beatMany(jobs, {
          settings: settingsRef.current,
          fetcher,
          tabTranscript,
          onStep: (id, step) => running.current.has(id) && patch(id, { step }),
          onLog: log,
          onResult,
        })
      } catch (e) {
        jobs.forEach((j) => fail(j.id, e instanceof Error ? e.message : "Something unexpected went wrong."))
      } finally {
        clearTimeout(watchdog)
        // Anything that never reported shouldn't stay pending forever
        jobs.forEach((j) => fail(j.id, "Finished without an answer. Try that link again."))
      }
    },
    [patch, log],
  )

  /** Returns how many links were found */
  const submit = useCallback(
    (text: string): number => {
      const urls = parseUrls(text)
      if (!urls.length) return 0
      const current = entriesRef.current
      const fresh: Entry[] = []
      const reuse: Entry[] = []
      const rerun: Entry[] = []
      const seen = new Set<string>()
      for (const original of urls) {
        const key = beatenKey(original)
        if (seen.has(key)) continue
        seen.add(key)
        // Already checked (under any spelling, or as the page it led to)? Bring that card to the top instead of paying again
        const hit = current.find((e) => beatenKey(e.original) === key || (e.source && beatenKey(e.source) === key))
        if (hit) {
          reuse.push(hit)
          if (hit.status === "error") rerun.push(hit)
        } else fresh.push({ id: newId(), original, status: "pending", step: "Starting…", createdAt: Date.now() })
      }
      const next = [
        ...fresh,
        ...reuse.map((e) =>
          e.status === "error" ? { ...e, status: "pending" as const, error: undefined, step: "Starting…", log: [] } : e,
        ),
        ...current.filter((e) => !reuse.includes(e)),
      ]
      entriesRef.current = next
      setEntries(next)
      // Started right here, not from inside a state updater (React may not have run that yet)
      run([...fresh, ...rerun].map((e) => ({ id: e.id, original: e.original })))
      return urls.length
    },
    [run],
  )

  // Resume work interrupted by closing the app
  useEffect(() => {
    if (!ready || !settings.apiKey) return
    const stale = entriesRef.current.filter((e) => e.status === "pending")
    if (stale.length) run(stale.map((e) => ({ id: e.id, original: e.original })))
    // Once per launch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  const remove = useCallback((id: string) => setEntries((l) => l.filter((e) => e.id !== id)), [])
  const clear = useCallback(() => setEntries((l) => l.filter((e) => e.status === "pending")), [])
  const retry = useCallback(
    (e: Entry) => {
      patch(e.id, { status: "pending", error: undefined, step: "Starting…", log: [] })
      run([{ id: e.id, original: e.original }])
    },
    [patch, run],
  )

  // ── "Show more": a paragraph or two, asked for only when wanted ────
  const expand = useCallback(
    async (e: Entry) => {
      if (e.detail) return
      const note = (l: string) => log(e.id, l)
      let text = e.text
      if (!text) {
        note("Re-reading the page for more detail")
        const page = await fetchArticle(e.source ?? e.original, fetcher, {
          readerFallback: settingsRef.current.readerFallback,
          log: note,
          deadline: Date.now() + 30000,
        })
        text = page?.text
        if (!text) throw new Error("Couldn't read that page again. Open the link to see more.")
      }
      let spent = { input: 0, output: 0 }
      const detail = await askDetail(settingsRef.current, { title: e.title ?? "", text }, note, (u) => (spent = u))
      const prev = entriesRef.current.find((x) => x.id === e.id)?.usage
      const usage = {
        model: settingsRef.current.model,
        input: (prev?.input ?? 0) + spent.input,
        output: (prev?.output ?? 0) + spent.output,
        calls: (prev?.calls ?? 0) + 1,
      }
      if (!detail) throw new Error("The AI sent back nothing. Try again.")
      patch(e.id, { detail, text, usage })
    },
    [log, patch],
  )

  // ── "Summarise comments": Reddit comments, fetched and summarised only when asked ────
  const comments = useCallback(
    async (e: Entry) => {
      if (!e.reddit) throw new Error("This link didn't come from a Reddit post.")
      const note = (l: string) => log(e.id, l)
      const data = await fetchComments(e.reddit, fetcher, note)
      if (!data) throw new Error("Couldn't read the comments. Reddit may be blocking this device: check the Reddit login in Settings.")
      let spent = { input: 0, output: 0 }
      const text = await askConsensus(
        settingsRef.current,
        { title: data.title || e.title || "", comments: data.comments },
        note,
        (u) => (spent = u),
      )
      if (!text) throw new Error("The AI sent back nothing. Try again.")
      const prev = entriesRef.current.find((x) => x.id === e.id)?.usage
      patch(e.id, {
        comments: text,
        usage: {
          model: settingsRef.current.model,
          input: (prev?.input ?? 0) + spent.input,
          output: (prev?.output ?? 0) + spent.output,
          calls: (prev?.calls ?? 0) + 1,
        },
      })
    },
    [log, patch],
  )

  commentsRef.current = comments

  return { entries, submit, remove, clear, retry, expand, comments }
}
