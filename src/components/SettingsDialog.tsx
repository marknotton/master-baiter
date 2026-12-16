import { useState } from "react"
import { CloseIcon } from "../icons"
import { Switch } from "./Switch"
import { DOWNLOAD_URL, REPO_URL, exportRedditLogin, fetcher, isDesktop, isExtension, openExternal } from "../lib/platform"
import { checkRedditLogin } from "../lib/reddit"
import type { AppSettings, ThemeChoice } from "../lib/types"

type Props = {
  settings: AppSettings
  update: (fn: (s: AppSettings) => AppSettings) => void
  historyCount: number
  onClear: () => void
  onClose: () => void
}

export function SettingsDialog({ settings, update, historyCount, onClear, onClose }: Props) {
  // Deleting history can't be undone, so it takes two presses
  const [sure, setSure] = useState(false)
  // The key is typed into a draft and only stored when Save is pressed, so it's clear when it has taken effect
  const [key, setKey] = useState(settings.apiKey)
  const saved = !!settings.apiKey && key.trim() === settings.apiKey
  const [cookie, setCookie] = useState(settings.redditCookie)
  const cookieSaved = !!settings.redditCookie && cookie.trim() === settings.redditCookie
  const [loginNote, setLoginNote] = useState("")
  const [busy, setBusy] = useState(false)

  const check = async () => {
    setBusy(true)
    setLoginNote("Checking…")
    setLoginNote(await checkRedditLogin(fetcher))
    setBusy(false)
  }
  const copyForPhone = async () => {
    const header = await exportRedditLogin()
    if (!header) return setLoginNote("No Reddit login found in Chrome. Sign in to Reddit first.")
    try {
      await navigator.clipboard.writeText(header)
      setLoginNote("✓ Copied. Paste it into the Reddit login box in the phone app. Treat it like a password.")
    } catch {
      setLoginNote("Couldn't copy to the clipboard.")
    }
  }

  const flip =
    (k: "readerFallback" | "showThumbnails" | "autoComments" | "redditButtons" | "youtubeButtons" | "autoFetchTab" | "useBrowserLogin") =>
    (on: boolean) =>
      update((s) => ({ ...s, [k]: on }))

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
        <div className="modal__head">
          <h2>Settings</h2>
          <button className="btn btn--icon" onClick={onClose} aria-label="Close settings">
            <CloseIcon />
          </button>
        </div>

        <h3 className="set-title">OpenAI</h3>
        <div className="set-card">
          <div className="set-block">
            <label htmlFor="mb-key" className="set-label">
              API key
            </label>
            <div className="row">
              <input
                id="mb-key"
                className="grow"
                type="password"
                autoComplete="off"
                placeholder="sk-…"
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
              <button
                className="btn btn--primary"
                disabled={saved || !key.trim()}
                onClick={() => update((s) => ({ ...s, apiKey: key.trim() }))}
              >
                Save
              </button>
            </div>
            <small className={saved ? "saved" : "set-hint"}>
              {saved
                ? "✓ Saved on this device"
                : key.trim()
                  ? "Not saved yet. Press Save."
                  : "Kept on this device only. Requests go straight to OpenAI."}
            </small>
          </div>
          <div className="set-block">
            <label htmlFor="mb-model" className="set-label">
              Model
            </label>
            <input id="mb-model" value={settings.model} onChange={(e) => update((s) => ({ ...s, model: e.target.value }))} />
            <small className="set-hint">Any OpenAI chat model. Smaller ones cost less.</small>
          </div>
        </div>

        <h3 className="set-title">Appearance</h3>
        <div className="set-card">
          <div className="set-row">
            <div className="set-text">
              <span className="set-label">Theme</span>
            </div>
            <select value={settings.theme} onChange={(e) => update((s) => ({ ...s, theme: e.target.value as ThemeChoice }))}>
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </div>
        </div>

        <h3 className="set-title">Cards</h3>
        <div className="set-card">
          <div className="set-row">
            <div className="set-text">
              <span className="set-label">Show a thumbnail</span>
              <small className="set-hint">
                A picture from the link (video thumbnail, post image or the page&apos;s preview) across the top of the card.
              </small>
            </div>
            <Switch label="Show a thumbnail" checked={settings.showThumbnails} onChange={flip("showThumbnails")} />
          </div>
        </div>

        <h3 className="set-title">Reading links</h3>
        <div className="set-card">
          <div className="set-row">
            <div className="set-text">
              <span className="set-label">Use a reader service for blocked pages</span>
              <small className="set-hint">
                Last resort before AI search. Sends just the link to r.jina.ai, which reads the page for free. Saves tokens.
              </small>
            </div>
            <Switch label="Use a reader service for blocked pages" checked={settings.readerFallback} onChange={flip("readerFallback")} />
          </div>
        </div>

        <h3 className="set-title">Reddit and YouTube</h3>
        <div className="set-card">
          <div className="set-row">
            <div className="set-text">
              <span className="set-label">Summarise Reddit comments automatically</span>
              <small className="set-hint">
                Costs extra API tokens on every Reddit post, so leave it off unless you want it. The button on each card still works on
                demand.
              </small>
            </div>
            <Switch label="Summarise Reddit comments automatically" checked={settings.autoComments} onChange={flip("autoComments")} />
          </div>
          {isExtension && (
            <>
              <div className="set-row">
                <div className="set-text">
                  <span className="set-label">Hook on Reddit posts</span>
                  <small className="set-hint">A small hook next to each post&apos;s time on Reddit. Click it to beat that post.</small>
                </div>
                <Switch label="Hook on Reddit posts" checked={settings.redditButtons} onChange={flip("redditButtons")} />
              </div>
              <div className="set-row">
                <div className="set-text">
                  <span className="set-label">Hook on YouTube thumbnails and Shorts</span>
                  <small className="set-hint">A small hook in the corner of each thumbnail.</small>
                </div>
                <Switch label="Hook on YouTube thumbnails and Shorts" checked={settings.youtubeButtons} onChange={flip("youtubeButtons")} />
              </div>
              <div className="set-row">
                <div className="set-text">
                  <span className="set-label">Use my Chrome login</span>
                  <small className="set-hint">
                    Uses the Reddit and YouTube accounts you&apos;re signed in to in Chrome. To sign out, switch this off or sign out in
                    Chrome.
                  </small>
                </div>
                <Switch label="Use my Chrome login" checked={settings.useBrowserLogin} onChange={flip("useBrowserLogin")} />
              </div>
            </>
          )}
          <div className="set-block">
            <span className="set-label">Reddit login</span>
            {isDesktop && (
              <>
                <input
                  type="password"
                  autoComplete="off"
                  placeholder="Paste the Reddit login from the extension"
                  value={cookie}
                  onChange={(e) => setCookie(e.target.value)}
                />
                <small className={cookieSaved ? "saved" : "set-hint"}>
                  {cookieSaved
                    ? "✓ Saved on this device"
                    : "Get it from the Chrome extension: Settings, then Copy login for my phone. Logins expire, so you may need to refresh it."}
                </small>
              </>
            )}
            <div className="stack">
              {isDesktop && (
                <button
                  className="btn btn--secondary"
                  disabled={cookieSaved || !cookie.trim()}
                  onClick={() => update((s) => ({ ...s, redditCookie: cookie.trim() }))}
                >
                  Save Reddit login
                </button>
              )}
              <button className="btn btn--secondary" onClick={check} disabled={busy}>
                Check Reddit login
              </button>
              {isExtension && (
                <>
                  <button className="btn btn--secondary" onClick={() => openExternal("https://www.reddit.com/login")}>
                    Sign in to Reddit
                  </button>
                  <button className="btn btn--secondary" onClick={copyForPhone}>
                    Copy login for my phone
                  </button>
                </>
              )}
              {isDesktop && (
                <button
                  className="btn btn--secondary"
                  disabled={!settings.redditCookie && !cookie}
                  onClick={() => {
                    setCookie("")
                    update((s) => ({ ...s, redditCookie: "" }))
                    setLoginNote("Reddit login removed from this device.")
                  }}
                >
                  Sign out (remove saved login)
                </button>
              )}
            </div>
            {loginNote && <small aria-live="polite">{loginNote}</small>}
            <small className="set-hint">YouTube needs no login to read a video&apos;s title, description and chapters.</small>
          </div>
        </div>

        {isExtension && (
          <>
            <h3 className="set-title">Extension</h3>
            <div className="set-card">
              <div className="set-row">
                <div className="set-text">
                  <span className="set-label">Beat the current tab when the popup opens</span>
                  <small className="set-hint">
                    The popup always fills the box with the tab&apos;s link. This also presses Beat for you.
                  </small>
                </div>
                <Switch label="Beat the current tab when the popup opens" checked={settings.autoFetchTab} onChange={flip("autoFetchTab")} />
              </div>
            </div>
          </>
        )}

        <h3 className="set-title">History</h3>
        <div className="set-card">
          <div className="set-row">
            <div className="set-text">
              <span className="set-label">Clear history</span>
              <small className="set-hint">
                {historyCount
                  ? `Deletes all ${historyCount} saved answer${historyCount === 1 ? "" : "s"} from this device.`
                  : "Nothing saved yet."}
              </small>
            </div>
            <button
              className="btn btn--secondary"
              disabled={!historyCount}
              style={sure ? { color: "var(--error)" } : undefined}
              onClick={() => {
                if (!sure) return setSure(true)
                onClear()
                setSure(false)
              }}
            >
              {sure ? "Press again to delete" : "Clear"}
            </button>
          </div>
        </div>

        <p className="set-about">
          Master Baiter v{__APP_VERSION__} ·{" "}
          <a href={REPO_URL} target="_blank" rel="noreferrer">
            Source
          </a>{" "}
          ·{" "}
          <a href={DOWNLOAD_URL} target="_blank" rel="noreferrer">
            Downloads
          </a>
        </p>
      </div>
    </div>
  )
}
