import { useCallback, useEffect, useRef, useState } from "react"
import { beatMany, type Job, type Outcome } from "../lib/baiter"
import { loadHistory, newId, saveHistory, type Entry } from "../lib/history"
import { fetcher, runtimeLabel } from "../lib/platform"
import type { AppSettings } from "../lib/types"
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
        patch(o.id, { status: "done", title: o.title, answer: o.answer, source: o.source, via: o.via, step: undefined, error: undefined })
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
      for (const original of urls) {
        // Same link already answered: bring it to the top instead of paying for it again
        const hit = current.find((e) => e.original === original && e.status === "done")
        if (hit) reuse.push(hit)
        else fresh.push({ id: newId(), original, status: "pending", step: "Starting…", createdAt: Date.now() })
      }
      const next = [...fresh, ...reuse, ...current.filter((e) => !reuse.includes(e))]
      entriesRef.current = next
      setEntries(next)
      // Started right here, not from inside a state updater (React may not have run that yet)
      run(fresh.map((e) => ({ id: e.id, original: e.original })))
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

  return { entries, submit, remove, clear, retry }
}
