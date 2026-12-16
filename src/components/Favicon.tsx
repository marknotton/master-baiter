import { useState } from "react"

// ── Site icon for a card ────
// 1 the icon the page itself pointed to, 2 Google's icon lookup (only the host name is sent), 3 a coloured letter.
// Whichever source works is remembered per site, so the next card doesn't retry the ones that failed.
const KEY = "master-baiter:icons"

function cache(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}")
  } catch {
    return {}
  }
}

const remember = (host: string, src: string) => {
  try {
    const all = cache()
    if (all[host] === src) return
    // Keep the map small: oldest entries drop off first
    const keys = Object.keys(all)
    if (keys.length > 300) delete all[keys[0]]
    all[host] = src
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // Storage blocked: icons still work, just without the memory
  }
}

const hue = (host: string) => [...host].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)

export function Favicon({ host, icon }: { host: string; icon?: string }) {
  const sources = [cache()[host], icon, `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`].filter(
    (s, i, a): s is string => !!s && a.indexOf(s) === i,
  )
  const [failed, setFailed] = useState(0)
  const src = sources[failed]

  if (!src)
    return (
      <span className="favicon favicon--letter" style={{ background: `hsl(${hue(host)} 45% 78%)` }} aria-hidden="true">
        {host.replace(/^www\./, "").charAt(0)}
      </span>
    )
  return (
    <img
      className="favicon"
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onLoad={() => remember(host, src)}
      onError={() => setFailed((n) => n + 1)}
    />
  )
}
