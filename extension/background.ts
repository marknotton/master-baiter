// ── Right-click menu: beat a link or the current page ────
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "beat-link", title: "Beat this link", contexts: ["link"] })
  chrome.contextMenus.create({ id: "beat-page", title: "Beat this page", contexts: ["page"] })
})

chrome.contextMenus.onClicked.addListener((info) => {
  const url = info.menuItemId === "beat-link" ? info.linkUrl : info.pageUrl
  if (!url) return
  chrome.windows.create({
    url: chrome.runtime.getURL(`popup.html?url=${encodeURIComponent(url)}`),
    type: "popup",
    width: 420,
    height: 480,
  })
})
