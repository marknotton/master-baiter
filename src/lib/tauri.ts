import { invoke } from "@tauri-apps/api/core"

// ── Typed wrappers around the Rust commands ────
export const loadSettingsFile = () => invoke<string | null>("load_settings")
export const saveSettingsFile = (json: string) => invoke<void>("save_settings", { json })

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message
  if (typeof e === "string") return e
  return "Something went wrong. Please try again."
}
