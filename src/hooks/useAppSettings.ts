import { useCallback, useEffect, useRef, useState } from "react"
import { loadSettings, saveSettings } from "../lib/platform"
import { DEFAULT_SETTINGS } from "../lib/settings"
import type { AppSettings } from "../lib/types"

// ── Persisted settings ────
// Loads once, saves 250ms after the last change, and flushes if the page is closing
export function useAppSettings() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [loaded, setLoaded] = useState(false)
  const latest = useRef(settings)
  const timer = useRef<number>(undefined)

  useEffect(() => {
    loadSettings().then((s) => {
      latest.current = s
      setSettings(s)
      setLoaded(true)
    })
    const flush = () => saveSettings(latest.current)
    window.addEventListener("beforeunload", flush)
    return () => window.removeEventListener("beforeunload", flush)
  }, [])

  const update = useCallback((fn: (s: AppSettings) => AppSettings) => {
    const next = fn(latest.current)
    latest.current = next
    setSettings(next)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => saveSettings(next), 250)
  }, [])

  return { settings, update, loaded }
}
