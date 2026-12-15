import { useEffect, useState } from "react"
import type { ThemeChoice } from "./types"

// ── Theme ────
// "system" removes the attribute so the prefers-color-scheme block in styles.css takes over
export function useTheme(choice: ThemeChoice): boolean {
  const query = "(prefers-color-scheme: dark)"
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(query).matches)

  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setSystemDark(mq.matches)
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [])

  useEffect(() => {
    if (choice === "system") delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = choice
  }, [choice])

  return choice === "system" ? systemDark : choice === "dark"
}
