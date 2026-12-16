import { useState } from "react"
import { CloseIcon } from "../icons"
import { DOWNLOAD_URL, REPO_URL, exportRedditLogin, fetcher, isDesktop, isExtension, openExternal } from "../lib/platform"
import { checkRedditLogin } from "../lib/reddit"
import type { AppSettings, ThemeChoice } from "../lib/types"

type Props = {
  settings: AppSettings
  update: (fn: (s: AppSettings) => AppSettings) => void
  onClose: () => void
}

export function SettingsDialog({ settings, update, onClose }: Props) {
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

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
        <div className="modal__head">
          <h2>Settings</h2>
          <button className="btn btn--icon" onClick={onClose} aria-label="Close settings">
            <CloseIcon />
          </button>
        </div>

        <div className="field">
          <label htmlFor="mb-key">OpenAI API key</label>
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
          <small className={saved ? "saved" : "text-3"}>
            {saved
              ? "✓ Saved on this device"
              : key.trim()
                ? "Not saved yet. Press Save."
                : "Kept on this device only. Requests go straight to OpenAI."}
          </small>
        </div>

        <label className="field">
          <span>Theme</span>
          <select value={settings.theme} onChange={(e) => update((s) => ({ ...s, theme: e.target.value as ThemeChoice }))}>
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>

        <label className="field">
          <span>Model</span>
          <input value={settings.model} onChange={(e) => update((s) => ({ ...s, model: e.target.value }))} />
          <small className="text-3">Any OpenAI chat model. Smaller ones cost less.</small>
        </label>

        <label className="field field--check">
          <input
            type="checkbox"
            checked={settings.readerFallback}
            onChange={(e) => update((s) => ({ ...s, readerFallback: e.target.checked }))}
          />
          <span>
            Use a reader service for blocked pages
            <small className="text-3">
              Last resort before AI search. Sends just the link to r.jina.ai, which reads the page for free. Saves tokens.
            </small>
          </span>
        </label>

        <label className="field field--check">
          <input
            type="checkbox"
            checked={settings.autoComments}
            onChange={(e) => update((s) => ({ ...s, autoComments: e.target.checked }))}
          />
          <span>
            Summarise Reddit comments automatically
            <small className="text-3">
              Off by default. This costs extra API tokens on every Reddit post, so leave it off unless you want it. The button on each card
              still works on demand.
            </small>
          </span>
        </label>

        {isExtension && (
          <>
            <label className="field field--check">
              <input
                type="checkbox"
                checked={settings.redditButtons}
                onChange={(e) => update((s) => ({ ...s, redditButtons: e.target.checked }))}
              />
              <span>
                Add a Master Baiter hook to Reddit posts
                <small className="text-3">
                  Off by default. A small hook next to each post&apos;s time on Reddit lists. Click it to beat that post in a panel on the
                  page.
                </small>
              </span>
            </label>
            <label className="field field--check">
              <input
                type="checkbox"
                checked={settings.youtubeButtons}
                onChange={(e) => update((s) => ({ ...s, youtubeButtons: e.target.checked }))}
              />
              <span>
                Add a Master Baiter hook to YouTube thumbnails and Shorts
                <small className="text-3">Off by default. Appears in the corner when you hover a thumbnail.</small>
              </span>
            </label>
            <label className="field field--check">
              <input
                type="checkbox"
                checked={settings.autoFetchTab}
                onChange={(e) => update((s) => ({ ...s, autoFetchTab: e.target.checked }))}
              />
              <span>
                Beat the current tab as soon as the popup opens
                <small className="text-3">
                  Off by default. The popup always fills the box with the tab&apos;s link, then you press Beat.
                </small>
              </span>
            </label>
          </>
        )}

        <section className="field">
          <span>Reddit and YouTube login</span>
          {isExtension && (
            <>
              <label className="field--check row">
                <input
                  type="checkbox"
                  checked={settings.useBrowserLogin}
                  onChange={(e) => update((s) => ({ ...s, useBrowserLogin: e.target.checked }))}
                />
                <span>Use my Chrome login for Reddit and YouTube</span>
              </label>
              <div className="row wrap">
                <button className="btn btn--sm btn--secondary" onClick={check} disabled={busy}>
                  Check Reddit login
                </button>
                <button className="btn btn--sm btn--secondary" onClick={() => openExternal("https://www.reddit.com/login")}>
                  Sign in to Reddit
                </button>
                <button className="btn btn--sm btn--secondary" onClick={copyForPhone}>
                  Copy login for my phone
                </button>
              </div>
              <small className="text-3">
                This uses the accounts you're already signed in to in Chrome. To sign out, untick the box, or sign out of Reddit in Chrome
                itself.
              </small>
            </>
          )}
          {isDesktop && (
            <>
              <div className="row">
                <input
                  className="grow"
                  type="password"
                  autoComplete="off"
                  placeholder="Paste the Reddit login from the extension"
                  value={cookie}
                  onChange={(e) => setCookie(e.target.value)}
                />
                <button
                  className="btn btn--primary"
                  disabled={cookieSaved || !cookie.trim()}
                  onClick={() => update((s) => ({ ...s, redditCookie: cookie.trim() }))}
                >
                  Save
                </button>
              </div>
              <div className="row wrap">
                <button className="btn btn--sm btn--secondary" onClick={check} disabled={busy}>
                  Check Reddit login
                </button>
                <button
                  className="btn btn--sm btn--secondary"
                  disabled={!settings.redditCookie && !cookie}
                  onClick={() => {
                    setCookie("")
                    update((s) => ({ ...s, redditCookie: "" }))
                    setLoginNote("Reddit login removed from this device.")
                  }}
                >
                  Sign out (remove saved login)
                </button>
              </div>
              <small className={cookieSaved ? "saved" : "text-3"}>
                {cookieSaved
                  ? "✓ Saved on this device"
                  : "Get it from the Chrome extension: Settings > Copy login for my phone. Logins expire, so you may need to refresh it."}
              </small>
            </>
          )}
          {loginNote && <small aria-live="polite">{loginNote}</small>}
          <small className="text-3">YouTube needs no login to read a video's title, description and chapters.</small>
        </section>

        <p className="text-3">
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
