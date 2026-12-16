import { useCallback, useEffect, useRef, useState } from "react"
import { AnswerCard } from "./components/AnswerCard"
import { GearIcon, Logo } from "./icons"
import { SettingsDialog } from "./components/SettingsDialog"
import { useAppSettings } from "./hooks/useAppSettings"
import { useBaiter } from "./hooks/useBaiter"
import { currentTabUrl, initialInput, isExtension, listenForInput, setAuth } from "./lib/platform"
import { useTheme } from "./lib/theme"
import { parseUrls } from "./lib/urls"

const optionsPage = isExtension && location.search.includes("options=1")

export function App() {
  const { settings, update, loaded } = useAppSettings()
  useTheme(settings.theme)
  const { entries, submit, remove, clear, retry, expand, comments } = useBaiter(settings, loaded)
  // Logins are read at fetch time, so keep them current before any request goes out
  setAuth({ redditCookie: settings.redditCookie, browserLogin: settings.useBrowserLogin })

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
    if (!loaded || optionsPage) return
    if (!settings.apiKey) setShowSettings(true)
    let gone = false
    initialInput(settingsRef.current.autoFetchTab).then((start) => {
      if (gone || !start) return
      if (start.run) go(start.text)
      else setInput(start.text)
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

  const settingsDialog = (
    <SettingsDialog
      settings={settings}
      update={update}
      historyCount={entries.length}
      onClear={clear}
      onClose={() => (optionsPage ? window.close() : setShowSettings(false))}
    />
  )
  if (optionsPage) return settingsDialog

  const [latest, ...older] = entries

  return (
    <main className="app">
      {/* The extension opens settings from its right-click Options entry. Everywhere else there is no right-click, so a gear. */}
      {!isExtension && (
        <div className="app__top">
          <button className="btn btn--icon btn--ghost" aria-label="Settings" onClick={() => setShowSettings(true)}>
            <GearIcon />
          </button>
        </div>
      )}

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
            onExpand={() => expand(latest)}
            onComments={() => comments(latest)}
          />
        ) : (
          <div className="empty">
            <Logo size={48} />
            <h2>Beat your first link</h2>
            <p className="text-2">Paste a link below, or share one to Master Baiter. Answers will collect here.</p>
          </div>
        )}

        {older.length > 0 && (
          <>
            <hr className="divider" />
            <section className="history">
              {older.map((e) => (
                <AnswerCard
                  key={e.id}
                  entry={e}
                  model={settings.model}
                  onDelete={() => remove(e.id)}
                  onRetry={() => retry(e)}
                  onExpand={() => expand(e)}
                  onComments={() => comments(e)}
                />
              ))}
            </section>
          </>
        )}
      </div>

      <form
        className="footer"
        onSubmit={async (e) => {
          e.preventDefault()
          // Nothing typed: in the extension, beat the tab you're on
          go(input.trim() || (await currentTabUrl()) || "")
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

      {showSettings && settingsDialog}
    </main>
  )
}
