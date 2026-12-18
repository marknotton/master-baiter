// ── Page buttons: a small Master Baiter hook on Reddit posts and YouTube thumbnails ────
// Content scripts can't share the app bundle, so this file is standalone and only reads two settings.
// A click asks the background worker to open the extension with that link (see background.ts).

type Flags = { redditButtons?: boolean; youtubeButtons?: boolean }

// Links already beaten (mirrored from the app), as keys. keyOf() must match beatenKey() in src/lib/beaten.ts.
let beaten = new Set<string>()
const TRACKING = /^(utm_|fbclid|gclid|igshid|mc_|ref$|ref_|ito$|ocid$|cmpid$|ns_|source$)/i
function keyOf(raw: string): string {
  try {
    const u = new URL(raw)
    const yt = u.pathname.match(/^\/shorts\/([\w-]{11})/)?.[1] ?? (u.pathname === "/watch" ? u.searchParams.get("v") : null)
    if (yt && /(^|\.)youtube\.com$/.test(u.hostname)) return `yt:${yt}`
    const kept = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b))
    const query = kept.map(([k, v]) => `${k}=${v}`).join("&")
    return `${u.hostname.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${query ? `?${query}` : ""}`
  } catch {
    return raw.trim().toLowerCase()
  }
}

const BRAND = "#4ECDC4"
const BEATEN = "#F5A623"
const MARK = "data-mb-injected"
const onReddit = /(^|\.)reddit\.com$/.test(location.hostname)
const onYouTube = /(^|\.)youtube\.com$/.test(location.hostname)

let flags: Flags = {}

// ── The button: rounded teal square with a white hook (shadow DOM, built without innerHTML so strict pages can't refuse it) ────
const SVG_NS = "http://www.w3.org/2000/svg"

function hookIcon(): SVGElement {
  const svg = document.createElementNS(SVG_NS, "svg")
  for (const [k, v] of Object.entries({
    viewBox: "0 0 24 24",
    width: "15",
    height: "15",
    fill: "none",
    stroke: "#fff",
    "stroke-width": "2.6",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  }))
    svg.setAttribute(k, v)
  for (const d of ["M12 3v11a4 4 0 0 1-8 0", "M12 14a4 4 0 0 0 8 0v-2", "M17 12h6"]) {
    const path = document.createElementNS(SVG_NS, "path")
    path.setAttribute("d", d)
    svg.append(path)
  }
  const dot = document.createElementNS(SVG_NS, "circle")
  for (const [k, v] of Object.entries({ cx: "12", cy: "3", r: "1" })) dot.setAttribute(k, v)
  svg.append(dot)
  return svg
}

function makeButton(url: () => string, style: string): HTMLElement {
  // Amber when this link is already in the history: clicking it just brings that card back
  const done = beaten.has(keyOf(url()))
  const host = document.createElement("span")
  host.setAttribute(MARK, "1")
  // Explicit size so the host is visible even if the site's CSS tries something odd
  // The host box itself never takes clicks (pointer-events:none); only the visible button inside does, so the hit area is exactly the 24px square
  host.style.cssText = `width:24px;height:24px;pointer-events:none;${style}`
  const root = host.attachShadow({ mode: "closed" })
  const css = document.createElement("style")
  css.textContent = `button{all:initial;box-sizing:border-box;display:flex;align-items:center;justify-content:center;width:24px;height:24px;
    pointer-events:auto;border-radius:7px;background:${done ? BEATEN : BRAND};cursor:pointer;box-shadow:0 1px 3px rgba(0,0,0,.35);opacity:.92;transition:transform .12s,opacity .12s}
    button:hover,button:focus-visible{opacity:1;transform:scale(1.1)}`
  const btn = document.createElement("button")
  btn.type = "button"
  btn.title = done ? "Already beaten: open it again" : "Beat this link with Master Baiter"
  btn.setAttribute("aria-label", "Beat this link with Master Baiter")
  btn.append(hookIcon())
  btn.addEventListener(
    "click",
    (e) => {
      // The button often sits on top of a link: don't follow it, and don't let the site see the click
      e.preventDefault()
      e.stopPropagation()
      const link = url()
      if (link) chrome.runtime.sendMessage({ type: "beat", url: link })
    },
    true,
  )
  root.append(css, btn)
  return host
}

// ── Reddit: after the timestamp in each post's credit bar ────
function redditLink(post: Element): string {
  const permalink = post.getAttribute("permalink") || ""
  const abs = permalink ? new URL(permalink, location.origin).href : ""
  const href = post.getAttribute("content-href") || ""
  // Always go through the post: the app follows it to the linked article itself, and that is the only way the comments are available
  return abs || href
}

function injectReddit() {
  document.querySelectorAll("shreddit-post").forEach((post) => {
    if (post.hasAttribute(MARK)) return
    const stamp = post.querySelector("faceplate-timeago")
    if (!stamp) return
    post.setAttribute(MARK, "1")
    stamp.after(makeButton(() => redditLink(post), "display:inline-flex;vertical-align:middle;margin-inline-start:6px"))
  })
}

// ── YouTube: top-left corner of thumbnails and Shorts ────
// Every video link that wraps a thumbnail image: old ytd-thumbnail, new yt-lockup/yt-thumbnail-view-model, Shorts lockups
function watchLink(a: HTMLAnchorElement): string {
  const href = a.getAttribute("href") ?? ""
  if (!/^\/(watch\?|shorts\/)/.test(href)) return ""
  // Just the video, without playlist or tracking parameters, so it matches the same video beaten any other way
  const u = new URL(href, location.origin)
  const short = u.pathname.match(/^\/shorts\/([\w-]{11})/)?.[1]
  const id = short ?? u.searchParams.get("v")
  return id ? (short ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`) : ""
}

function injectYouTube() {
  document.querySelectorAll<HTMLAnchorElement>("a[href^='/watch?'], a[href^='/shorts/']").forEach((a) => {
    const box = (a.querySelector("yt-thumbnail-view-model") ??
      a.closest("ytd-thumbnail, yt-thumbnail-view-model") ??
      (a.querySelector("img") ? a : null)) as HTMLElement | null
    if (!box || box.hasAttribute(MARK) || !watchLink(a)) return
    box.setAttribute(MARK, "1")
    const css = getComputedStyle(box)
    if (css.position === "static") box.style.position = "relative"
    // A bare link around an image is inline, so the corner would be measured from the wrong place
    if (css.display === "inline") box.style.display = "inline-block"
    // Always visible: hover tricks were unreliable against YouTube's own thumbnail previews
    box.append(makeButton(() => watchLink(a), "position:absolute;top:6px;left:6px;z-index:2147483647;display:flex"))
  })
}

// ── Wiring: follow the settings live, and cope with feeds that load later ────
function scan() {
  if (onReddit && flags.redditButtons) injectReddit()
  if (onYouTube && flags.youtubeButtons) injectYouTube()
}

function removeAll() {
  document.querySelectorAll(`span[${MARK}]`).forEach((el) => el.remove())
  document.querySelectorAll(`[${MARK}]`).forEach((el) => el.removeAttribute(MARK))
}

// Only watch the page while a hook setting is on: with both off this script does nothing at all, so it can't touch the site
let timer: number | undefined
const watcher = new MutationObserver(() => {
  window.clearTimeout(timer)
  timer = window.setTimeout(scan, 300)
})
let watching = false
function syncWatcher() {
  const wanted = (onReddit && !!flags.redditButtons) || (onYouTube && !!flags.youtubeButtons)
  if (wanted && !watching) watcher.observe(document.documentElement, { childList: true, subtree: true })
  if (!wanted && watching) watcher.disconnect()
  watching = wanted
}

chrome.storage.local.get(["redditButtons", "youtubeButtons", "beatenKeys"]).then((f) => {
  flags = f as Flags
  beaten = new Set((f.beatenKeys as string[] | undefined) ?? [])
  syncWatcher()
  scan()
})
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return
  if (changes.redditButtons) flags.redditButtons = changes.redditButtons.newValue === true
  if (changes.youtubeButtons) flags.youtubeButtons = changes.youtubeButtons.newValue === true
  // Cards added or deleted in the app change which hooks are amber
  if (changes.beatenKeys) beaten = new Set((changes.beatenKeys.newValue as string[] | undefined) ?? [])
  // Clear everything then re-add what is still switched on
  removeAll()
  syncWatcher()
  scan()
})
