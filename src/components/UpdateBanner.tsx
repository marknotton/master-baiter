import { DOWNLOAD_URL, openExternal } from "../lib/platform"
import type { UpdateState } from "../hooks/useUpdate"

// ── "Update available" strip at the top of the Android app ────
type Props = { state: UpdateState; hidden: boolean; onStart: () => void; onDismiss: () => void }

export function UpdateBanner({ state, hidden, onStart, onDismiss }: Props) {
  if (state.step === "none" || hidden) return null
  const v = state.release.version
  const busy = state.step === "downloading" || state.step === "installing"
  return (
    <div className="update" role="status">
      <span className="update__text">
        {state.step === "available" && `Version ${v} is available.`}
        {state.step === "downloading" && `Downloading ${v}… ${state.percent}%`}
        {state.step === "installing" && "Opening the installer. Tap Install."}
        {state.step === "permission" && "Allow Master Baiter to install apps, come back, then tap Update again."}
        {state.step === "error" && `${state.message} Tap Update to try again.`}
      </span>
      {!busy && (
        <button className="btn btn--sm btn--primary" onClick={onStart}>
          Update
        </button>
      )}
      {state.step === "error" && (
        <button className="btn btn--sm btn--secondary" onClick={() => openExternal(DOWNLOAD_URL)}>
          GitHub
        </button>
      )}
      {!busy && (
        <button className="btn btn--sm btn--ghost" onClick={onDismiss}>
          Later
        </button>
      )}
    </div>
  )
}
