import { useCallback, useEffect, useRef, useState } from "react"
import { AnswerCard } from "./components/AnswerCard"
import { SettingsDialog } from "./components/SettingsDialog"
import { useAppSettings } from "./hooks/useAppSettings"
import { useBaiter } from "./hooks/useBaiter"
import { GearIcon, Logo, PasteIcon } from "./icons"
import { initialInput, listenForInput, readClipboard } from "./lib/platform"
import { useTheme } from "./lib/theme"
import { parseUrls } from "./lib/urls"

export function App() {
  const { settings, update, loaded } = useAppSettings()
  useTheme(settings.theme)
  const { entries, submit, remove, clear, retry } = useBaiter(settings, loaded)

  const [input, setInput] = useState("")
  const [notice, setNotice] = useState("")
  const [showSettings, setShowSettings] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const go = useCallback(
    (value: string) => {
      if (!parseUrls(value).length) return setNotice("I couldn't find a link in that.")
      if (!settingsRef.current.apiKey) {
        setShowSettings(true)
        return setNotice("Add your OpenAI API key in settings, then try again.")
      }
      setNotice("")
      setInput("")
      submit(value)
    },
    [submit],
  )

  // ── Auto-run on open (shared links, clipboard, current tab) ────
  useEffect(() => {
    if (!loaded) return
    if (!settings.apiKey) setShowSettings(true)
    let gone = false
    initialInput().then((v) => {
      if (!gone && v) go(v)
    })
    const off = listenForInput((v) => go(v))
    return () => {
      gone = true
      off()
    }
    // Only when settings finish loading: later key edits must not re-run a link
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, go])

  if (!loaded) return null

  const pasteAndGo = async () => {
    const clip = await readClipboard()
    if (clip) go(clip)
    else setNotice("Nothing on the clipboard to paste.")
  }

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
        className="compose"
        onSubmit={(e) => {
          e.preventDefault()
          go(input)
        }}
      >
        <textarea
          rows={2}
          value={input}
          placeholder="Paste one or more links"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              go(input)
            }
          }}
        />
        <div className="compose__buttons">
          <button type="button" className="btn btn--secondary" onClick={pasteAndGo}>
            <PasteIcon /> Paste and beat
          </button>
          <button className="btn btn--primary">Beat</button>
        </div>
      </form>

      {notice && <p className="notice notice--error">{notice}</p>}

      {entries.length > 0 && (
        <section className="history">
          <div className="history__head">
            <h2 className="text-3">History ({entries.length})</h2>
            {confirmClear ? (
              <span className="row">
                <button
                  className="btn btn--sm btn--secondary"
                  onClick={() => {
                    clear()
                    setConfirmClear(false)
                  }}
                >
                  Yes, clear all
                </button>
                <button className="btn btn--sm" onClick={() => setConfirmClear(false)}>
                  Cancel
                </button>
              </span>
            ) : (
              <button className="btn btn--sm" onClick={() => setConfirmClear(true)}>
                Clear all
              </button>
            )}
          </div>
          {entries.map((e) => (
            <AnswerCard key={e.id} entry={e} onDelete={() => remove(e.id)} onRetry={() => retry(e)} />
          ))}
        </section>
      )}

      {showSettings && <SettingsDialog settings={settings} update={update} onClose={() => setShowSettings(false)} />}
    </main>
  )
}
