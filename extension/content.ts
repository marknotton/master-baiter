// ── Page buttons: a small Master Baiter hook on Reddit posts and YouTube thumbnails ────
// Content scripts can't share the app bundle, so this file is standalone and only reads two settings.
// Clicking a hook opens the normal popup page in a small panel on the page, already beating that link.

type Flags = { redditButtons?: boolean; youtubeButtons?: boolean }

const BRAND = "#4ECDC4"
const MARK = "data-mb-injected"
const onReddit = /(^|\.)reddit\.com$/.test(location.hostname)
const onYouTube = /(^|\.)youtube\.com$/.test(location.hostname)

let flags: Flags = {}

// ── The button (shadow DOM so the site's CSS can't touch it) ────
const HOOK =
  `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">` +
  `<path d="M12 3v11a4 4 0 0 1-8 0"/><path d="M12 14a4 4 0 0 0 8 0v-2"/><path d="M17 12h6"/><circle cx="12" cy="3" r="1"/></svg>`

function makeButton(url: () => string, style: string, hover = false): HTMLElement {
  const host = document.createElement("span")
  host.setAttribute(MARK, "1")
  host.style.cssText = style
  const root = host.attachShadow({ mode: "closed" })
  root.innerHTML = `<style>
    button{all:initial;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;
      color:${BRAND};cursor:pointer;opacity:${hover ? 0 : 0.6};transition:opacity .15s;background:${hover ? "rgba(0,0,0,.65)" : "transparent"}}
    button:hover,button:focus-visible{opacity:1}
    :host(.show) button{opacity:.9}
  </style><button type="button" title="Beat this link with Master Baiter" aria-label="Beat this link with Master Baiter">${HOOK}</button>`
  root.querySelector("button")!.addEventListener(
    "click",
    (e) => {
      // The button often sits on top of a link: don't follow it
      e.preventDefault()
      e.stopPropagation()
      openPanel(url())
    },
    true,
  )
  return host
}

// The url is passed as a function and read at click time, because feeds recycle their elements
function openPanel(url: string) {
  if (!url) return
  document.getElementById("mb-panel-host")?.remove()
  const host = document.createElement("div")
  host.id = "mb-panel-host"
  host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647"
  const root = host.attachShadow({ mode: "closed" })
  root.innerHTML = `<style>
    .box{width:min(400px,calc(100vw - 32px));height:min(560px,calc(100vh - 32px));border-radius:14px;overflow:hidden;
      box-shadow:0 8px 32px rgba(0,0,0,.35);border:1px solid rgba(128,128,128,.4);background:#fff;position:relative}
    iframe{border:0;width:100%;height:100%;display:block}
    button{all:initial;position:absolute;top:6px;right:8px;width:24px;height:24px;border-radius:50%;background:rgba(0,0,0,.55);
      color:#fff;font:16px/24px sans-serif;text-align:center;cursor:pointer}
  </style><div class="box"><iframe allow="clipboard-read; clipboard-write"></iframe><button type="button" aria-label="Close">×</button></div>`
  root.querySelector("iframe")!.src = chrome.runtime.getURL("popup.html") + "?url=" + encodeURIComponent(url)
  root.querySelector("button")!.addEventListener("click", () => host.remove())
  document.documentElement.append(host)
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
    const btn = makeButton(() => redditLink(post), "display:inline-flex;vertical-align:middle;margin-inline-start:4px")
    stamp.after(btn)
  })
}

// ── YouTube: top-left corner of thumbnails and Shorts, shown on hover ────
function youtubeLink(box: Element): string {
  const a = (
    box.matches("a[href]") ? box : box.querySelector("a[href*='/watch'], a[href*='/shorts/']") || box.closest("a[href]")
  ) as HTMLAnchorElement | null
  const href = a?.getAttribute("href") ?? ""
  if (!/^\/(watch|shorts\/)/.test(href)) return ""
  return new URL(href, location.origin).href
}

function injectYouTube() {
  const boxes = document.querySelectorAll(
    "ytd-thumbnail, yt-thumbnail-view-model, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2",
  )
  boxes.forEach((box) => {
    if (box.hasAttribute(MARK) || !youtubeLink(box)) return
    box.setAttribute(MARK, "1")
    const btn = makeButton(() => youtubeLink(box), "position:absolute;top:6px;left:6px;z-index:10;display:inline-flex", true)
    if (getComputedStyle(box).position === "static") (box as HTMLElement).style.position = "relative"
    box.append(btn)
    box.addEventListener("mouseenter", () => btn.classList.add("show"))
    box.addEventListener("mouseleave", () => btn.classList.remove("show"))
  })
}

// ── Wiring: follow the settings live, and cope with feeds that load later ────
function scan() {
  if (onReddit && flags.redditButtons) injectReddit()
  if (onYouTube && flags.youtubeButtons) injectYouTube()
}

function removeAll() {
  document
    .querySelectorAll(`[${MARK}]`)
    .forEach((el) => (el.hasAttribute("data-mb-injected") && el.tagName !== "SPAN" ? el.removeAttribute(MARK) : el.remove()))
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
  // Turning a toggle off clears the buttons straight away; on re-adds them
  removeAll()
  scan()
})
