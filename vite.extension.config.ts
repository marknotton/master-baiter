import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import pkg from "./package.json" with { type: "json" }

// Chrome extension build: same app, relative paths, plus a tiny background worker for the right-click menu.
// popup.html and the manifest live in extension/ and are copied into dist-extension.
export default defineConfig({
  plugins: [react()],
  base: "./",
  root: "extension",
  publicDir: "../extension/static",
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: {
    outDir: "../dist-extension",
    emptyOutDir: true,
    target: "chrome111",
    rollupOptions: {
      input: { popup: "extension/popup.html", background: "extension/background.ts" },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "chunks/[name].js",
        assetFileNames: "assets/[name][extname]",
      },
    },
  },
})
