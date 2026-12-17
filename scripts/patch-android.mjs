// Run after `yarn tauri android init`. src-tauri/gen is generated (and gitignored), so the
// share-sheet support is applied here instead of being hand-edited each time.
// It adds "Master Baiter" to Android's share sheet for text/links and hands the shared text to the webview
// through window.MasterBaiterShare.consume() (read in src/lib/platform.ts).
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const root = join(import.meta.dirname, "..", "src-tauri", "gen", "android", "app", "src", "main")
const res = join(root, "res")
const pkg = "com.marknotton.masterbaiter"
const manifestPath = join(root, "AndroidManifest.xml")
const activityPath = join(root, "java", ...pkg.split("."), "MainActivity.kt")

if (!existsSync(manifestPath)) throw new Error("Run `yarn tauri android init` first.")

// ── Signing: the same key on every release ────
// A debug build is signed with ~/.android/debug.keystore, which a fresh CI machine invents anew each run. Android only
// installs an update over an app signed with the same key, so the in-app updater needs one fixed key. This one is
// the standard debug-key shape (password "android") and is committed on purpose: it only has to stay the same.
const keyDir = join(homedir(), ".android")
mkdirSync(keyDir, { recursive: true })
copyFileSync(join(import.meta.dirname, "android-debug.keystore"), join(keyDir, "debug.keystore"))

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
// The launcher shortcut is registered from MainActivity (dynamic), not from a static shortcuts.xml:
// the static one never showed up in the long-press menu on a real phone.
if (!manifest.includes("launchMode")) manifest = manifest.replace("<activity", '<activity android:launchMode="singleTask"')
// ── Manifest: let the app install its own updates ────
// A FileProvider subclass of our own (the template already has one, and two with the same name would clash)
if (!manifest.includes("REQUEST_INSTALL_PACKAGES")) {
  manifest = manifest.replace("<application", '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n    <application')
  manifest = manifest.replace(
    "</application>",
    `    <provider
            android:name="${pkg}.UpdateFileProvider"
            android:authorities="\${applicationId}.updates"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/mb_update_paths" />
        </provider>
    </application>`,
  )
}
writeFileSync(manifestPath, manifest)

// ── App icon ────
// `tauri android init` leaves its own default launcher icons in place, so copy ours (made by `yarn tauri icon`
// plus the adaptive foreground/background in src-tauri/icons/android) over the top.
cpSync(join(import.meta.dirname, "..", "src-tauri", "icons", "android"), res, { recursive: true, force: true })

// Default vector icons from the template would otherwise sit alongside ours
for (const f of ["drawable/ic_launcher_background.xml", "drawable-v24/ic_launcher_foreground.xml", "drawable/ic_launcher_foreground.xml"]) {
  rmSync(join(res, f), { force: true })
}

// ── Update installer paths ────
mkdirSync(join(res, "xml"), { recursive: true })
writeFileSync(
  join(res, "xml", "mb_update_paths.xml"),
  `<?xml version="1.0" encoding="utf-8"?>
<paths>
  <cache-path name="updates" path="updates/" />
</paths>
`,
)
writeFileSync(
  join(root, "java", ...pkg.split("."), "UpdateFileProvider.kt"),
  `package ${pkg}

import androidx.core.content.FileProvider

class UpdateFileProvider : FileProvider()
`,
)
mkdirSync(join(res, "values"), { recursive: true })
// ── MainActivity: keep the shared text and tell the page ────
writeFileSync(
  activityPath,
  `package ${pkg}

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.webkit.WebViewClient
import android.webkit.WebSettings
import android.os.Build
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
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

    // Downloads the new APK (GitHub release link) and hands it to Android's installer. Progress goes back to the page
    // as 'mb-update' events: downloading (percent), installing, permission (needs "install unknown apps"), error.
    @JavascriptInterface
    fun installApk(url: String) {
      if (!packageManager.canRequestPackageInstalls()) {
        startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + packageName)))
        notifyUpdate("permission", 0, "")
        return
      }
      Thread {
        try {
          val dir = File(cacheDir, "updates")
          dir.mkdirs()
          val file = File(dir, "master-baiter.apk")
          val conn = URL(url).openConnection() as HttpURLConnection
          conn.connectTimeout = 15000
          conn.readTimeout = 30000
          conn.instanceFollowRedirects = true
          val total = conn.contentLengthLong
          var done = 0L
          var last = -1
          conn.inputStream.use { input ->
            file.outputStream().use { out ->
              val buf = ByteArray(64 * 1024)
              while (true) {
                val n = input.read(buf)
                if (n < 0) break
                out.write(buf, 0, n)
                done += n
                val pct = if (total > 0) (done * 100 / total).toInt() else 0
                if (pct != last) { last = pct; notifyUpdate("downloading", pct, "") }
              }
            }
          }
          notifyUpdate("installing", 100, "")
          val uri = FileProvider.getUriForFile(this@MainActivity, packageName + ".updates", file)
          val install = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
          startActivity(install)
        } catch (e: Exception) {
          notifyUpdate("error", 0, e.message ?: "Download failed")
        }
      }.start()
    }


    // Loads a page in a hidden WebView (the phone's own browser engine, so most bot checks let it through) and sends the
    // finished HTML back as an 'mb-fetch' event {id, html}. html is "" when it failed or timed out.
    @JavascriptInterface
    fun fetchHtml(id: String, url: String) {
      runOnUiThread {
        val handler = Handler(Looper.getMainLooper())
        var finished = false
        val view = WebView(this@MainActivity)
        fun deliver(html: String) {
          if (finished) return
          finished = true
          val detail = "{id:" + org.json.JSONObject.quote(id) + ",html:" + org.json.JSONObject.quote(html) + "}"
          webView?.evaluateJavascript("window.dispatchEvent(new CustomEvent('mb-fetch',{detail:" + detail + "}))", null)
          view.stopLoading()
          view.destroy()
        }
        // Reads the page; if it still looks like a short holding page, gives the challenge script more time (max 5 reads)
        fun read(attempt: Int) {
          if (finished) return
          view.evaluateJavascript("document.documentElement.outerHTML") { raw ->
            val html = try { org.json.JSONTokener(raw).nextValue() as? String ?: "" } catch (e: Exception) { "" }
            if (html.length > 8000 || attempt >= 5) deliver(html) else handler.postDelayed({ read(attempt + 1) }, 1500)
          }
        }
        try {
          view.settings.javaScriptEnabled = true
          view.settings.domStorageEnabled = true
          view.settings.mediaPlaybackRequiresUserGesture = true
          view.settings.cacheMode = WebSettings.LOAD_DEFAULT
          view.webViewClient = object : WebViewClient() {
            override fun onPageFinished(v: WebView?, u: String?) { handler.postDelayed({ read(1) }, 1200) }
          }
          handler.postDelayed({ if (!finished) read(5) }, 14000)
          view.loadUrl(url)
        } catch (e: Exception) {
          deliver("")
        }
      }
    }

    // True once after the launcher shortcut "Beat clipboard" was used
    @JavascriptInterface
    fun wantsClipboard(): Boolean {
      val wanted = wantsClipboard
      wantsClipboard = false
      return wanted
    }
  }

  private fun notifyUpdate(state: String, percent: Int, message: String) {
    val detail = "{state:'" + state + "',percent:" + percent + ",message:" + org.json.JSONObject.quote(message) + "}"
    runOnUiThread { webView?.evaluateJavascript("window.dispatchEvent(new CustomEvent('mb-update',{detail:" + detail + "}))", null) }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    try { capture(intent) } catch (e: Exception) { }
    super.onCreate(savedInstanceState)
    registerShortcut()
  }

  // Long-press the app icon: "Beat from clipboard" opens the app and beats the link on the clipboard in one go
  private fun registerShortcut() {
    try {
      if (Build.VERSION.SDK_INT < 25) return
      val icon = resources.getIdentifier("ic_launcher", "mipmap", packageName)
      val open = Intent(this, MainActivity::class.java).setAction("${pkg}.BEAT_CLIPBOARD")
      val shortcut = ShortcutInfo.Builder(this, "beat_from_clipboard")
        .setShortLabel("Beat from clipboard")
        .setLongLabel("Beat the link on my clipboard")
        .setIcon(Icon.createWithResource(this, icon))
        .setIntent(open)
        .build()
      getSystemService(ShortcutManager::class.java).dynamicShortcuts = listOf(shortcut)
    } catch (e: Exception) {
      // A launcher that refuses shortcuts must never stop the app opening
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    this.webView = webView
    webView.addJavascriptInterface(ShareBridge(), "MasterBaiterShare")
  }

  // Shared while the app is already open
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    try { capture(intent) } catch (e: Exception) { }
    announce()
  }

  // Coming back to the front (e.g. from the Google app's share sheet): the webview can be left blank, so wake it, and
  // tell the page about anything shared that it has not picked up yet
  override fun onResume() {
    super.onResume()
    webView?.onResume()
    if (pending != null || wantsClipboard) announce()
  }

  private fun announce() {
    webView?.post {
      webView?.invalidate()
      webView?.evaluateJavascript("window.dispatchEvent(new Event('mb-share'))", null)
    }
  }

  private fun capture(intent: Intent?): Boolean {
    if (intent?.action == "${pkg}.BEAT_CLIPBOARD") {
      intent.action = Intent.ACTION_MAIN
      wantsClipboard = true
      return true
    }
    if (intent?.action != Intent.ACTION_SEND) return false
    // Google and news apps send EXTRA_TEXT as a CharSequence (not always a String), so getStringExtra can come back null
    var text: String? = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
    if (text.isNullOrBlank()) text = intent.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text?.toString()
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
