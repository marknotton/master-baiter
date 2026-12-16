import { useCallback, useEffect, useRef, useState } from "react"
import { AnswerCard } from "./components/AnswerCard"
import { Menu } from "./components/Menu"
import { SettingsDialog } from "./components/SettingsDialog"
import { useAppSettings } from "./hooks/useAppSettings"
import { useBaiter } from "./hooks/useBaiter"
import { initialInput, listenForInput } from "./lib/platform"
import { useTheme } from "./lib/theme"
import type { ThemeChoice } from "./lib/types"
import { parseUrls } from "./lib/urls"

export function App() {
  const { settings, update, loaded } = useAppSettings()
  useTheme(settings.theme)
  const { entries, submit, remove, clear, retry } = useBaiter(settings, loaded)

  const [input, setInput] = useState("")
  const [notice, setNotice] = useState("")
  const [showSettings, setShowSettings] = useState(false)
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

  const [latest, ...older] = entries
  const theme = (t: ThemeChoice, label: string) => ({
    label,
    checked: settings.theme === t,
    onSelect: () => update((s) => ({ ...s, theme: t })),
  })

  return (
    <main className="app">
      <div className="app__top">
        <Menu
          label="Menu"
          items={[
            { heading: "Theme" },
            theme("system", "System"),
            theme("light", "Light"),
            theme("dark", "Dark"),
            { divider: true },
            {
              label: `Clear all ${entries.length} history item${entries.length === 1 ? "" : "s"}`,
              danger: true,
              hidden: entries.length === 0,
              onSelect: clear,
            },
            { label: "Settings", onSelect: () => setShowSettings(true) },
          ]}
        />
      </div>

      <div className="feed">
        {notice && <p className="notice notice--error">{notice}</p>}

        {latest ? (
          <AnswerCard
            key={latest.id}
            entry={latest}
            model={settings.model}
            hero
            onDelete={() => remove(latest.id)}
            onRetry={() => retry(latest)}
          />
        ) : (
          <p className="empty text-2">Paste a link below, or share one to Master Baiter.</p>
        )}

        {older.length > 0 && (
          <>
            <hr className="divider" />
            <section className="history">
              {older.map((e) => (
                <AnswerCard key={e.id} entry={e} model={settings.model} onDelete={() => remove(e.id)} onRetry={() => retry(e)} />
              ))}
            </section>
          </>
        )}
      </div>

      <form
        className="footer"
        onSubmit={(e) => {
          e.preventDefault()
          go(input)
        }}
      >
        <input
          type="url"
          inputMode="url"
          value={input}
          placeholder="Paste a link"
          autoComplete="off"
          onChange={(e) => setInput(e.target.value)}
        />
        <button className="btn btn--primary">Beat</button>
      </form>

      {showSettings && <SettingsDialog settings={settings} update={update} onClose={() => setShowSettings(false)} />}
    </main>
  )
}
