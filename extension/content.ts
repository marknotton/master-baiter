// ── Page buttons: a small Master Baiter hook on Reddit posts and YouTube thumbnails ────
// Content scripts can't share the app bundle, so this file is standalone and only reads two settings.
// A click asks the background worker to open the extension with that link (see background.ts).

type Flags = { redditButtons?: boolean; youtubeButtons?: boolean }

const BRAND = "#4ECDC4"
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
  const host = document.createElement("span")
  host.setAttribute(MARK, "1")
  // Explicit size so the host is visible even if the site's CSS tries something odd
  host.style.cssText = `width:24px;height:24px;pointer-events:auto;${style}`
  const root = host.attachShadow({ mode: "closed" })
  const css = document.createElement("style")
  css.textContent = `button{all:initial;box-sizing:border-box;display:flex;align-items:center;justify-content:center;width:24px;height:24px;
    border-radius:7px;background:${BRAND};cursor:pointer;box-shadow:0 1px 3px rgba(0,0,0,.35);opacity:.92;transition:transform .12s,opacity .12s}
    button:hover,button:focus-visible{opacity:1;transform:scale(1.1)}`
  const btn = document.createElement("button")
  btn.type = "button"
  btn.title = "Beat this link with Master Baiter"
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
  // External articles beat the article itself. Reddit's own media and self posts beat the post page.
  if (/^https?:/i.test(href) && !/(^|\.)(reddit\.com|redd\.it|redditmedia\.com)$/i.test(new URL(href).hostname)) return href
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
  return /^\/(watch\?|shorts\/)/.test(href) ? new URL(href, location.origin).href : ""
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

let timer: number | undefined
new MutationObserver(() => {
  window.clearTimeout(timer)
  timer = window.setTimeout(scan, 300)
}).observe(document.documentElement, { childList: true, subtree: true })

chrome.storage.local.get(["redditButtons", "youtubeButtons"]).then((f) => {
  flags = f as Flags
  scan()
})
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return
  if (changes.redditButtons) flags.redditButtons = changes.redditButtons.newValue === true
  if (changes.youtubeButtons) flags.youtubeButtons = changes.youtubeButtons.newValue === true
  // Clear everything then re-add what is still switched on
  removeAll()
  scan()
})
