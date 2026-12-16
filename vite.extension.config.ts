import react from "@vitejs/plugin-react"
import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { defineConfig } from "vite"
import pkg from "./package.json" with { type: "json" }

// Chrome extension build: same app, relative paths, plus a tiny background worker for the right-click menu.
// popup.html and the manifest live in extension/ and are copied into dist-extension.
export default defineConfig({
  plugins: [
    react(),
    {
      // The manifest version always follows package.json, so the release and the extension can't drift apart
      name: "manifest-version",
      writeBundle() {
        const file = resolve(__dirname, "dist-extension/manifest.json")
        const manifest = JSON.parse(readFileSync(file, "utf8"))
        manifest.version = pkg.version
        writeFileSync(file, JSON.stringify(manifest, null, 2))
      },
    },
  ],
  base: "./",
  root: "extension",
  publicDir: "../extension/static",
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: {
    outDir: "../dist-extension",
    emptyOutDir: true,
    target: "chrome111",
    rollupOptions: {
      input: { popup: "extension/popup.html", background: "extension/background.ts", content: "extension/content.ts" },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "chunks/[name].js",
        assetFileNames: "assets/[name][extname]",
      },
    },
  },
})
