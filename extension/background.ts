// ── Right-click menu: beat a link or the current page, inside the normal Chrome popup ────
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "beat-link", title: "Beat this link", contexts: ["link"] })
  chrome.contextMenus.create({ id: "beat-page", title: "Beat this page", contexts: ["page"] })
})

chrome.contextMenus.onClicked.addListener(async (info) => {
  const url = info.menuItemId === "beat-link" ? info.linkUrl : info.pageUrl
  if (!url) return
  // The popup picks this up when it opens (see initialInput in platform.ts)
  await chrome.storage.session.set({ pendingUrl: url })
  try {
    await chrome.action.openPopup()
  } catch {
    // Older Chrome can't open the popup from here: show a badge so the click isn't silent
    await chrome.action.setBadgeText({ text: "1" })
    await chrome.action.setBadgeBackgroundColor({ color: "#4ECDC4" })
  }
})
