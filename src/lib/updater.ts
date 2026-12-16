import { fetcher, installApk, isAndroid } from "./platform"

// ── Android self-update from GitHub Releases ────
// Checks the latest release, and if it is newer hands its APK to Android's installer (see installApk in platform.ts).
// Android only accepts an update signed with the same key as the installed app: scripts/android-debug.keystore keeps that fixed.
const LATEST = "https://api.github.com/repos/marknotton/master-baiter/releases/latest"

export type Release = { version: string; apkUrl: string; notes: string }

const parts = (v: string) =>
  v
    .replace(/^v/i, "")
    .split(".")
    .map((n) => parseInt(n, 10) || 0)

/** True when `a` is a higher version than `b` (0.4.10 > 0.4.9) */
export function isNewer(a: string, b: string): boolean {
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0)
    if (d) return d > 0
  }
  return false
}

/** The APK and version out of GitHub's release JSON, or null if it has no APK */
export function pickRelease(json: unknown): Release | null {
  const r = json as { tag_name?: string; body?: string; assets?: { name?: string; browser_download_url?: string }[] } | null
  const apk = r?.assets?.find((a) => a.name?.endsWith(".apk") && a.browser_download_url?.startsWith("https://"))
  if (!r?.tag_name || !apk?.browser_download_url) return null
  return { version: r.tag_name.replace(/^v/i, ""), apkUrl: apk.browser_download_url, notes: r.body ?? "" }
}

/** A newer release than the one running, or null (up to date, offline, or not Android) */
export async function checkForUpdate(): Promise<Release | null> {
  if (!isAndroid) return null
  try {
    const res = await fetcher(LATEST, { Accept: "application/vnd.github+json" })
    if (res.status >= 400) return null
    const release = pickRelease(JSON.parse(res.text))
    return release && isNewer(release.version, __APP_VERSION__) ? release : null
  } catch {
    return null
  }
}

export { installApk }
