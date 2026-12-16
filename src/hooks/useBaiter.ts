import { useCallback, useEffect, useRef, useState } from "react"
import { beatMany, type Job, type Outcome } from "../lib/baiter"
import { loadHistory, newId, saveHistory, type Entry } from "../lib/history"
import { fetcher } from "../lib/platform"
import type { AppSettings } from "../lib/types"
import { parseUrls } from "../lib/urls"

// ── History + queue ────
// Every link becomes a card straight away (pending), fills in when its answer lands, and is saved locally.
// Anything still pending when the app was closed is picked up again on the next launch.
export function useBaiter(settings: AppSettings, ready: boolean) {
  const [entries, setEntries] = useState<Entry[]>(loadHistory)
  const running = useRef(new Set<string>())
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const patch = useCallback(
    (id: string, p: Partial<Entry>) => setEntries((list) => list.map((e) => (e.id === id ? { ...e, ...p } : e))),
    [],
  )

  useEffect(() => {
    const t = setTimeout(() => saveHistory(entries), 250)
    return () => clearTimeout(t)
  }, [entries])

  const run = useCallback(
    async (jobs: Job[]) => {
      jobs = jobs.filter((j) => !running.current.has(j.id))
      jobs.forEach((j) => running.current.add(j.id))
      const onResult = (o: Outcome) => {
        running.current.delete(o.id)
        patch(
          o.id,
          o.ok
            ? {
                status: "done",
                title: o.title,
                answer: o.answer,
                source: o.source,
                via: o.via,
                step: undefined,
                error: undefined,
              }
            : { status: "error", error: o.error, step: undefined },
        )
      }
      try {
        await beatMany(jobs, {
          settings: settingsRef.current,
          fetcher,
          onStep: (id, step) => patch(id, { step }),
          onResult,
        })
      } finally {
        // Anything that never reported (unexpected crash) shouldn't stay pending forever
        jobs.forEach((j) => {
          if (running.current.delete(j.id))
            patch(j.id, { status: "error", error: "Something went wrong. Try that link again.", step: undefined })
        })
      }
    },
    [patch],
  )

  /** Returns how many links were found */
  const submit = useCallback(
    (text: string): number => {
      const urls = parseUrls(text)
      if (!urls.length) return 0
      const fresh: Entry[] = []
      const jobs: Job[] = []
      const reuse = new Set<string>()
      setEntries((list) => {
        const kept = [...list]
        for (const original of urls) {
          // Same link already answered: bring it to the top instead of paying for it again
          const hit = kept.find((e) => e.original === original && e.status === "done")
          if (hit) reuse.add(hit.id)
          else {
            const e: Entry = { id: newId(), original, status: "pending", step: "Waiting…", createdAt: Date.now() }
            fresh.push(e)
            jobs.push({ id: e.id, original })
          }
        }
        return [...fresh, ...kept.filter((e) => reuse.has(e.id)), ...kept.filter((e) => !reuse.has(e.id))]
      })
      // setState updaters can run twice in StrictMode, so start the work from what we collected once
      queueMicrotask(() => jobs.length && run(jobs))
      return urls.length
    },
    [run],
  )

  // Resume work interrupted by closing the app
  useEffect(() => {
    if (!ready || !settings.apiKey) return
    const stale = loadHistory().filter((e) => e.status === "pending")
    if (stale.length) run(stale.map((e) => ({ id: e.id, original: e.original })))
    // Once per launch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  const remove = useCallback((id: string) => setEntries((l) => l.filter((e) => e.id !== id)), [])
  const clear = useCallback(() => setEntries((l) => l.filter((e) => e.status === "pending")), [])
  const retry = useCallback(
    (e: Entry) => {
      patch(e.id, { status: "pending", error: undefined, step: "Waiting…" })
      run([{ id: e.id, original: e.original }])
    },
    [patch, run],
  )

  return { entries, submit, remove, clear, retry }
}
