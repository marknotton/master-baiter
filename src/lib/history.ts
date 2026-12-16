// ── Local history ────
// Stored on the device (localStorage) and capped so it never grows without limit.
export type EntryStatus = "pending" | "done" | "error"

export type Entry = {
  id: string
  /** The link as it was pasted or shared */
  original: string
  /** The page the answer really came from (after Google/Reddit hops) */
  source?: string
  title?: string
  answer?: string
  via?: string
  status: EntryStatus
  step?: string
  error?: string
  createdAt: number
}

const KEY = "master-baiter:history"
const MAX = 200

export function loadHistory(): Entry[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]")
    return Array.isArray(list)
      ? list.filter((e) => e && typeof e.id === "string" && typeof e.original === "string")
      : []
  } catch {
    return []
  }
}

export function saveHistory(entries: Entry[]) {
  try {
    // Don't store transient progress text
    const clean = entries.slice(0, MAX).map(({ step: _step, ...rest }) => rest)
    localStorage.setItem(KEY, JSON.stringify(clean))
  } catch {
    // Storage full or blocked: history is a nicety, never break the app over it
  }
}

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
