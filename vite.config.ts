import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import pkg from "./package.json" with { type: "json" }

// Windows WebView2 is Chromium, macOS/Android WebViews are close to evergreen Safari/Chrome
const target =
  process.env.TAURI_ENV_PLATFORM === "windows"
    ? "chrome105"
    : process.env.TAURI_ENV_PLATFORM
      ? "safari16"
      : ["chrome111", "safari16", "firefox115"]

export default defineConfig({
  plugins: [react()],
  base: process.env.APP_BASE ?? "/",
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: process.env.TAURI_DEV_HOST || false,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  worker: { format: "es" },
  build: {
    target,
    minify: !process.env.TAURI_ENV_DEBUG,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
})
