// Run after `yarn tauri android init`. src-tauri/gen is generated (and gitignored), so the
// share-sheet support is applied here instead of being hand-edited each time.
// It adds "Master Baiter" to Android's share sheet for text/links and hands the shared text to the webview
// through window.MasterBaiterShare.consume() (read in src/lib/platform.ts).
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dirname, "..", "src-tauri", "gen", "android", "app", "src", "main")
const res = join(root, "res")
const pkg = "com.marknotton.masterbaiter"
const manifestPath = join(root, "AndroidManifest.xml")
const activityPath = join(root, "java", ...pkg.split("."), "MainActivity.kt")

if (!existsSync(manifestPath)) throw new Error("Run `yarn tauri android init` first.")

// ── Manifest: receive shared text ────
let manifest = readFileSync(manifestPath, "utf8")
if (!manifest.includes("android.intent.action.SEND")) {
  const filter = `
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>
`
  manifest = manifest.replace(/(<activity[\s\S]*?)(\s*<\/activity>)/, `$1${filter}$2`)
}
if (!manifest.includes("android.app.shortcuts")) {
  // Long-press launcher icon menu (the system adds App info, Pause app etc. itself)
  manifest = manifest.replace(
    /(<intent-filter>\s*<action android:name="android.intent.action.MAIN" \/>[\s\S]*?<\/intent-filter>)/,
    `$1\n            <meta-data android:name="android.app.shortcuts" android:resource="@xml/shortcuts" />`,
  )
}
if (!manifest.includes("launchMode")) manifest = manifest.replace("<activity", '<activity android:launchMode="singleTask"')
writeFileSync(manifestPath, manifest)

// ── App icon ────
// `tauri android init` leaves its own default launcher icons in place, so copy ours (made by `yarn tauri icon`
// plus the adaptive foreground/background in src-tauri/icons/android) over the top.
cpSync(join(import.meta.dirname, "..", "src-tauri", "icons", "android"), res, { recursive: true, force: true })

// Default vector icons from the template would otherwise sit alongside ours
for (const f of ["drawable/ic_launcher_background.xml", "drawable-v24/ic_launcher_foreground.xml", "drawable/ic_launcher_foreground.xml"]) {
  rmSync(join(res, f), { force: true })
}

// ── Launcher shortcut: "Beat clipboard" ────
mkdirSync(join(res, "xml"), { recursive: true })
mkdirSync(join(res, "values"), { recursive: true })
writeFileSync(
  join(res, "xml", "shortcuts.xml"),
  `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <shortcut
    android:shortcutId="beat_clipboard"
    android:enabled="true"
    android:icon="@mipmap/ic_launcher"
    android:shortcutShortLabel="@string/shortcut_beat_clipboard_short"
    android:shortcutLongLabel="@string/shortcut_beat_clipboard_long">
    <intent
      android:action="${pkg}.BEAT_CLIPBOARD"
      android:targetPackage="${pkg}"
      android:targetClass="${pkg}.MainActivity" />
  </shortcut>
</shortcuts>
`,
)
writeFileSync(
  join(res, "values", "master_baiter_strings.xml"),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <string name="shortcut_beat_clipboard_short">Beat clipboard</string>
  <string name="shortcut_beat_clipboard_long">Beat the link on my clipboard</string>
</resources>
`,
)

// ── MainActivity: keep the shared text and tell the page ────
writeFileSync(
  activityPath,
  `package ${pkg}

import android.content.Intent
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  private var pending: String? = null
  private var wantsClipboard = false
  private var webView: WebView? = null

  // Called from the page: returns the shared text once, then forgets it
  inner class ShareBridge {
    @JavascriptInterface
    fun consume(): String {
      val text = pending ?: ""
      pending = null
      return text
    }

    // True once after the launcher shortcut "Beat clipboard" was used
    @JavascriptInterface
    fun wantsClipboard(): Boolean {
      val wanted = wantsClipboard
      wantsClipboard = false
      return wanted
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    capture(intent)
    super.onCreate(savedInstanceState)
  }

  override fun onWebViewCreate(webView: WebView) {
    this.webView = webView
    webView.addJavascriptInterface(ShareBridge(), "MasterBaiterShare")
  }

  // Shared while the app is already open
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    if (capture(intent)) {
      webView?.post { webView?.evaluateJavascript("window.dispatchEvent(new Event('mb-share'))", null) }
    }
  }

  private fun capture(intent: Intent?): Boolean {
    if (intent?.action == "${pkg}.BEAT_CLIPBOARD") {
      intent.action = Intent.ACTION_MAIN
      wantsClipboard = true
      return true
    }
    if (intent?.action != Intent.ACTION_SEND) return false
    val text = intent.getStringExtra(Intent.EXTRA_TEXT)
    // Consume it so a recreated activity doesn't replay the share
    intent.action = Intent.ACTION_MAIN
    if (text.isNullOrBlank()) return false
    pending = text
    return true
  }
}
`,
)
console.log("Android share target patched.")
