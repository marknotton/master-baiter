// ── Opening the extension with a link: right-click menu and the Reddit/YouTube page hooks ────
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "beat-link", title: "Beat this link", contexts: ["link"] })
  chrome.contextMenus.create({ id: "open-full", title: "Open full screen", contexts: ["action"] })
  chrome.contextMenus.create({ id: "beat-page", title: "Beat this page", contexts: ["page"] })
})

const WINDOW_KEY = "popupWindowId"

// The popup picks the link up when it opens, or live if it is already open (see initialInput / listenForInput in platform.ts)
async function openWith(url: string) {
  await chrome.storage.session.set({ pendingUrl: url })

  // A popup window from an earlier fallback is still open: just bring it forward, it updates by itself
  const saved = (await chrome.storage.session.get(WINDOW_KEY))[WINDOW_KEY] as number | undefined
  if (saved !== undefined) {
    try {
      await chrome.windows.update(saved, { focused: true })
      return
    } catch {
      await chrome.storage.session.remove(WINDOW_KEY)
    }
  }

  try {
    await chrome.action.openPopup()
  } catch {
    // Chrome won't open the toolbar popup from here (it wants a direct click on the icon), so use a small popup window
    // sized so the menus fit. The same page runs inside it.
    const win = await chrome.windows.create({ url: chrome.runtime.getURL("popup.html"), type: "popup", width: 440, height: 720 })
    if (win?.id !== undefined) await chrome.storage.session.set({ [WINDOW_KEY]: win.id })
  }
}

chrome.windows.onRemoved.addListener(async (id) => {
  const saved = (await chrome.storage.session.get(WINDOW_KEY))[WINDOW_KEY]
  if (saved === id) await chrome.storage.session.remove(WINDOW_KEY)
})

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === "open-full") return void chrome.tabs.create({ url: chrome.runtime.getURL("popup.html?full=1") })
  const url = info.menuItemId === "beat-link" ? info.linkUrl : info.pageUrl
  if (url) void openWith(url)
})

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "beat" && typeof msg.url === "string") void openWith(msg.url)
})
