import { useCallback, useEffect, useRef, useState } from "react"
import { AnswerCard } from "./components/AnswerCard"
import { GearIcon, Logo } from "./icons"
import { SettingsDialog } from "./components/SettingsDialog"
import { UpdateBanner } from "./components/UpdateBanner"
import { useAppSettings } from "./hooks/useAppSettings"
import { useBaiter } from "./hooks/useBaiter"
import { useUpdate } from "./hooks/useUpdate"
import { currentTabUrl, initialInput, isExtension, listenForInput, readClipboard, setAuth } from "./lib/platform"
import { useTheme } from "./lib/theme"
import { parseUrls } from "./lib/urls"

const fullPage = isExtension && location.search.includes("full=1")
const optionsPage = isExtension && location.search.includes("options=1")

export function App() {
  const { settings, update, loaded } = useAppSettings()
  useTheme(settings.theme)
  const { entries, submit, remove, clear, retry, expand, comments } = useBaiter(settings, loaded)
  const update_ = useUpdate(loaded)
  // Logins are read at fetch time, so keep them current before any request goes out
  setAuth({ redditCookie: settings.redditCookie, browserLogin: settings.useBrowserLogin })

  const [input, setInput] = useState("")
  const [notice, setNotice] = useState("")
  const [showSettings, setShowSettings] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const [query, setQuery] = useState("")
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const go = useCallback(
    (value: string) => {
      if (!parseUrls(value).length) return setNotice("I couldn't find a link in that. Paste some text that contains one.")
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

  // Grow with the text, up to a few lines
  useEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = "auto"
    // The box includes its border, which scrollHeight doesn't: without it a single line gets a 1-3px scrollbar
    const wanted = el.scrollHeight + (el.offsetHeight - el.clientHeight)
    el.style.height = `${Math.min(wanted, 110)}px`
    el.style.overflowY = wanted > 110 ? "auto" : "hidden"
  }, [input, loaded])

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
  // Search matches the title, answer, link and website name
  const needle = query.trim().toLowerCase()
  const shown = needle
    ? entries.filter((e) => [e.title, e.answer, e.detail, e.comments, e.original, e.source].some((v) => v?.toLowerCase().includes(needle)))
    : entries

  return (
    <main className="app">
      {fullPage && (
        <header className="fullbar">
          <div className="fullbar__brand">
            <Logo size={28} />
            <strong>Master Baiter</strong>
            <span className="fullbar__heading">Everything you&apos;ve beaten</span>
          </div>
          <input
            className="fullbar__search"
            type="search"
            value={query}
            placeholder="Search by keyword or website"
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search your history"
          />
          <button className="btn btn--icon btn--ghost" aria-label="Settings" title="Settings" onClick={() => setShowSettings(true)}>
            <GearIcon />
          </button>
        </header>
      )}
      {/* The extension opens settings from its right-click Options entry. Everywhere else there is no right-click, so a gear. */}
      {!isExtension && (
        <div className="app__top">
          <button className="btn btn--icon btn--ghost" aria-label="Settings" onClick={() => setShowSettings(true)}>
            <GearIcon />
          </button>
        </div>
      )}

      <UpdateBanner state={update_.state} hidden={update_.hidden} onStart={update_.start} onDismiss={update_.dismiss} />

      <div className="feed">
        {notice && <p className="notice notice--error">{notice}</p>}

        {fullPage && entries.length > 0 ? (
          <section className="history history--masonry">
            {shown.length === 0 && <p className="text-2">Nothing matches &ldquo;{query}&rdquo;.</p>}
            {shown.map((e) => (
              <AnswerCard
                key={e.id}
                entry={e}
                model={settings.model}
                thumbnails={settings.showThumbnails}
                onDelete={() => remove(e.id)}
                onRetry={() => retry(e)}
                onExpand={() => expand(e)}
                onComments={() => comments(e)}
              />
            ))}
          </section>
        ) : latest ? (
          <AnswerCard
            key={latest.id}
            entry={latest}
            model={settings.model}
            thumbnails={settings.showThumbnails}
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

        {!fullPage && older.length > 0 && (
          <>
            <hr className="divider" />
            <section className="history">
              {older.map((e) => (
                <AnswerCard
                  key={e.id}
                  entry={e}
                  model={settings.model}
                  thumbnails={settings.showThumbnails}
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
          // Back to the top so the new card is the first thing you see (the app scrolls #root, the full page scrolls the window)
          document.getElementById("root")?.scrollTo({ top: 0, behavior: "smooth" })
          window.scrollTo({ top: 0, behavior: "smooth" })
          // Nothing typed: in the extension, beat the tab you're on, otherwise whatever is on the clipboard (pressing the button is a gesture, so reading is allowed)
          go(input.trim() || (await currentTabUrl()) || (await readClipboard()))
        }}
      >
        {/* A textarea so pasted text keeps its line breaks; links are picked out of whatever is in it */}
        <textarea
          ref={box}
          rows={1}
          value={input}
          placeholder="Beat the Bait"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <button className="btn btn--primary">Beat it!</button>
      </form>

      {showSettings && settingsDialog}
    </main>
  )
}
