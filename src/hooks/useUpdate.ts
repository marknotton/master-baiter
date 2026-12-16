import { useCallback, useEffect, useState } from "react"
import { isAndroid } from "../lib/platform"
import { checkForUpdate, installApk, type Release } from "../lib/updater"

export type UpdateState =
  | { step: "none" }
  | { step: "available"; release: Release }
  | { step: "downloading"; release: Release; percent: number }
  | { step: "installing"; release: Release }
  | { step: "permission"; release: Release }
  | { step: "error"; release: Release; message: string }

// ── Look for a newer release when the app opens (Android only) ────
export function useUpdate(ready: boolean) {
  const [state, setState] = useState<UpdateState>({ step: "none" })
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    if (!ready || !isAndroid) return
    let gone = false
    checkForUpdate().then((release) => !gone && release && setState({ step: "available", release }))
    return () => {
      gone = true
    }
  }, [ready])

  // Progress from the native downloader
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ state: string; percent: number; message: string }>).detail
      setState((s) => {
        if (s.step === "none") return s
        const release = s.release
        if (d.state === "downloading") return { step: "downloading", release, percent: d.percent }
        if (d.state === "installing") return { step: "installing", release }
        if (d.state === "permission") return { step: "permission", release }
        return { step: "error", release, message: d.message || "The download failed." }
      })
    }
    window.addEventListener("mb-update", on)
    return () => window.removeEventListener("mb-update", on)
  }, [])

  const start = useCallback(() => {
    if (state.step === "none") return
    const { release } = state
    if (!installApk(release.apkUrl))
      setState({
        step: "error",
        release,
        message: "This version of the app can't install updates itself. Download the new APK from GitHub.",
      })
    else setState({ step: "downloading", release, percent: 0 })
  }, [state])

  return { state, hidden, dismiss: () => setHidden(true), start }
}
