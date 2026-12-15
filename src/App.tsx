import { useCallback, useEffect, useRef, useState } from "react"
import { AnswerCard } from "./components/AnswerCard"
import { SettingsDialog } from "./components/SettingsDialog"
import { useAppSettings } from "./hooks/useAppSettings"
import { GearIcon, Logo, PasteIcon } from "./icons"
import { beat } from "./lib/baiter"
import { fetcher, initialInput, listenForInput, readClipboard } from "./lib/platform"
import { extractUrl } from "./lib/resolve"
import { errorMessage } from "./lib/tauri"
import { useTheme } from "./lib/theme"
import type { Result, Status } from "./lib/types"

const STATUS_TEXT: Record<Status, string> = {
  resolving: "Following the link…",
  reading: "Reading the page…",
  asking: "Beating the bait…",
  searching: "That page fought back, searching instead…",
}

export function App() {
  const { settings, update, loaded } = useAppSettings()
  useTheme(settings.theme)

  const [input, setInput] = useState("")
  const [status, setStatus] = useState<Status | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState("")
  const [showSettings, setShowSettings] = useState(false)
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const run = useCallback(async (value: string) => {
    if (!extractUrl(value)) return
    if (!settingsRef.current.apiKey) {
      setShowSettings(true)
      return setError("Add your OpenAI API key in settings, then try again.")
    }
    setInput(value)
    setError("")
    setResult(null)
    setStatus("resolving")
    try {
      setResult(await beat(value, { settings: settingsRef.current, fetcher, onStatus: setStatus }))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setStatus(null)
    }
  }, [])

  // ── Auto-run on open (shared link, clipboard, current tab) ────
  useEffect(() => {
    if (!loaded) return
    if (!settings.apiKey) setShowSettings(true)
    let gone = false
    initialInput().then((v) => {
      if (!gone && v) run(v)
    })
    const off = listenForInput((v) => run(v))
    return () => {
      gone = true
      off()
    }
    // Only when settings finish loading: later key edits must not re-run the link
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, run])

  if (!loaded) return null

  return (
    <main className="app">
      <header className="app__head">
        <div className="brand">
          <Logo /> <span>Master Baiter</span>
        </div>
        <button className="btn btn--icon" onClick={() => setShowSettings(true)} aria-label="Settings">
          <GearIcon />
        </button>
      </header>

      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          run(input)
        }}
      >
        <input className="grow" value={input} placeholder="Paste a link" onChange={(e) => setInput(e.target.value)} />
        <button
          type="button"
          className="btn btn--secondary btn--icon"
          aria-label="Paste from clipboard"
          onClick={async () => run(await readClipboard())}
        >
          <PasteIcon />
        </button>
        <button className="btn btn--primary" disabled={!!status}>
          Beat
        </button>
      </form>

      {status && <p className="text-2 pulse">{STATUS_TEXT[status]}</p>}
      {error && <p className="notice notice--error">{error}</p>}
      {result && <AnswerCard result={result} />}

      {showSettings && <SettingsDialog settings={settings} update={update} onClose={() => setShowSettings(false)} />}
    </main>
  )
}
