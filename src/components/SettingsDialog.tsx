import { useState } from "react"
import { CloseIcon } from "../icons"
import { DOWNLOAD_URL, REPO_URL, isExtension } from "../lib/platform"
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

        {isExtension && (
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
        )}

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
