import { useCallback, useEffect, useRef, useState } from 'react'
import { beat } from '../baiter'
import { extractUrl } from '../resolve'
import { DEFAULT_SETTINGS, type Platform, type Result, type Settings, type Status } from '../types'

const STATUS_TEXT: Record<Status, string> = {
  resolving: 'Following the link…',
  reading: 'Reading the page…',
  asking: 'Beating the bait…',
  searching: 'Page fought back, searching instead…',
}

export function MasterBaiter({ platform }: { platform: Platform }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [ready, setReady] = useState(false)
  const [input, setInput] = useState('')
  const [status, setStatus] = useState<Status | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [copied, setCopied] = useState(false)
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const run = useCallback(
    async (value: string) => {
      if (!extractUrl(value)) return
      setInput(value)
      setError('')
      setResult(null)
      setStatus('resolving')
      try {
        setResult(await beat(value, { settings: settingsRef.current, fetcher: platform.fetcher, onStatus: setStatus }))
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setStatus(null)
      }
    },
    [platform],
  )

  useEffect(() => {
    let off: (() => void) | undefined
    ;(async () => {
      const s = await platform.loadSettings()
      setSettings(s)
      settingsRef.current = s
      setReady(true)
      if (!s.apiKey) return setShowSettings(true)
      off = platform.onExternalInput?.((v) => run(v))
      const initial = await platform.initialInput()
      if (initial) run(initial)
    })()
    return () => off?.()
  }, [platform, run])

  const paste = async () => {
    const text = await platform.readClipboard?.()
    if (text) run(text)
  }

  const copy = async () => {
    if (!result) return
    await navigator.clipboard.writeText(`${result.heading}\n${result.answer}`)
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }

  const save = async (next: Settings) => {
    setSettings(next)
    settingsRef.current = next
    await platform.saveSettings(next)
  }

  if (!ready) return null

  return (
    <div className="mx-auto flex min-h-full max-w-xl flex-col gap-4 p-4">
      <header className="flex items-center justify-between">
        <h1 className="text-sm font-semibold tracking-wide text-amber-400 uppercase">Master Baiter</h1>
        <button className="text-sm text-neutral-400" onClick={() => setShowSettings((v) => !v)}>
          {showSettings ? 'Close' : 'Settings'}
        </button>
      </header>

      {showSettings && (
        <section className="flex flex-col gap-3 rounded-xl bg-neutral-900 p-4">
          <label className="flex flex-col gap-1 text-sm">
            OpenAI API key
            <input
              type="password"
              className="rounded-lg bg-neutral-800 p-2"
              value={settings.apiKey}
              placeholder="sk-..."
              onChange={(e) => save({ ...settings, apiKey: e.target.value.trim() })}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Model
            <input
              className="rounded-lg bg-neutral-800 p-2"
              value={settings.model}
              onChange={(e) => save({ ...settings, model: e.target.value.trim() })}
            />
          </label>
          <p className="text-xs text-neutral-500">Stored on this device only. Requests go straight to OpenAI.</p>
        </section>
      )}

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          run(input)
        }}
      >
        <input
          className="min-w-0 flex-1 rounded-lg bg-neutral-900 p-3 text-sm"
          value={input}
          placeholder="Paste a link"
          onChange={(e) => setInput(e.target.value)}
        />
        {platform.readClipboard && (
          <button type="button" className="rounded-lg bg-neutral-800 px-3 text-sm" onClick={paste}>
            Paste
          </button>
        )}
        <button className="rounded-lg bg-amber-400 px-4 text-sm font-semibold text-black" disabled={!!status}>
          Beat
        </button>
      </form>

      {status && <p className="animate-pulse text-sm text-neutral-400">{STATUS_TEXT[status]}</p>}
      {error && <p className="rounded-lg bg-red-950 p-3 text-sm text-red-300">{error}</p>}

      {result && (
        <article className="flex flex-col gap-3 rounded-xl bg-neutral-900 p-5">
          {result.heading && <h2 className="text-base font-bold leading-snug">{result.heading}</h2>}
          <p className="text-2xl leading-snug whitespace-pre-wrap">{result.answer}</p>
          <div className="flex items-center justify-between text-xs text-neutral-500">
            <a className="truncate underline" href={result.sourceUrl} target="_blank" rel="noreferrer">
              {new URL(result.sourceUrl).hostname.replace(/^www\./, '')}
            </a>
            <button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
          </div>
        </article>
      )}
    </div>
  )
}
