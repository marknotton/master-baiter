import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./App"
import { isDesktop, isExtension } from "./lib/platform"
import "./styles.css"

document.documentElement.classList.add(isDesktop ? "is-desktop" : "is-web")
if (isExtension) document.documentElement.classList.add("is-extension")

// Offline support only for the hosted web build
if (!isDesktop && !isExtension && import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {})
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
