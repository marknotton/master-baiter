import { CloseIcon } from "../icons"
import { DOWNLOAD_URL, REPO_URL } from "../lib/platform"
import type { AppSettings, ThemeChoice } from "../lib/types"

type Props = {
  settings: AppSettings
  update: (fn: (s: AppSettings) => AppSettings) => void
  onClose: () => void
}

export function SettingsDialog({ settings, update, onClose }: Props) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
        <div className="modal__head">
          <h2>Settings</h2>
          <button className="btn btn--icon" onClick={onClose} aria-label="Close settings">
            <CloseIcon />
          </button>
        </div>

        <label className="field">
          <span>Theme</span>
          <select
            value={settings.theme}
            onChange={(e) => update((s) => ({ ...s, theme: e.target.value as ThemeChoice }))}
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>

        <label className="field">
          <span>OpenAI API key</span>
          <input
            type="password"
            autoComplete="off"
            placeholder="sk-…"
            value={settings.apiKey}
            onChange={(e) => update((s) => ({ ...s, apiKey: e.target.value.trim() }))}
          />
          <small className="text-3">Kept on this device only. Requests go straight to OpenAI.</small>
        </label>

        <label className="field">
          <span>Model</span>
          <input value={settings.model} onChange={(e) => update((s) => ({ ...s, model: e.target.value }))} />
          <small className="text-3">Any OpenAI model that supports chat and web search.</small>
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
              Last resort before AI search. Sends just the link to r.jina.ai, which reads the page for free. Saves
              tokens.
            </small>
          </span>
        </label>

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
