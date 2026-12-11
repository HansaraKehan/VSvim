package dev.nvgui.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.security.SecureRandom

private const val PORT = 7681
// Termux sends setup progress, output lines and errors to this port on this phone (see tools/app-assets/termux/bootstrap.sh).
private const val STATUS_PORT = 7682
private const val TERMUX_HOME = "/data/data/com.termux/files/home"
private const val TERMUX_BIN = "/data/data/com.termux/files/usr/bin"
private const val TERMUX_PERMISSION = "com.termux.permission.RUN_COMMAND"
private const val GUIDE_URL = "file:///android_asset/guide/index.html"

/**
 * Shows the editor interface served by the backend (the bridge). On first start it shows an interactive guide that
 * checks Termux, asks for the permissions it needs and starts the backend. Later it starts the backend by itself.
 */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private var inGuide = false
    private var starting = false
    private var lastBack = 0L
    private val prefs by lazy { getSharedPreferences("nvgui", Context.MODE_PRIVATE) }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        window.statusBarColor = Color.parseColor("#181818")
        window.navigationBarColor = Color.parseColor("#181818")

        web = WebView(this)
        web.setBackgroundColor(Color.parseColor("#1F1F1F"))
        setContentView(web)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
        }
        web.addJavascriptInterface(Bridge(), "Native")
        startStatusServer()
        web.webViewClient = object : WebViewClient() {
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (!request.isForMainFrame || inGuide) return
                val mode = prefs.getString("mode", "") ?: ""
                if (mode == "auto" && prefs.getBoolean("autoStart", true)) launchWithBackend() else showGuide("problem")
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val target = request.url
                if (target.scheme == "file") return false
                val saved = Uri.parse(prefs.getString("url", "") ?: "")
                return saved.authority != target.authority
            }
        }
        applyStatusBar(prefs.getBoolean("hideStatusBar", false))
        route()
    }

    // ---- what to show ----
    private fun route() {
        val url = prefs.getString("url", "") ?: ""
        // An app that was set up by hand before the guide existed counts as set up.
        if (url.isNotEmpty() && !prefs.contains("guideDone")) prefs.edit().putBoolean("guideDone", true).apply()
        if (!prefs.getBoolean("guideDone", false)) {
            showGuide(null)
            return
        }
        val auto = prefs.getString("mode", "") == "auto" && prefs.getBoolean("autoStart", true)
        if (auto) launchWithBackend() else if (url.isNotEmpty()) loadApp() else showGuide(null)
    }

    private fun showGuide(hash: String?) {
        inGuide = true
        web.loadUrl(GUIDE_URL + (if (hash == null) "" else "#" + hash))
    }

    private fun loadApp() {
        inGuide = false
        val url = prefs.getString("url", "") ?: ""
        if (url.isEmpty()) showGuide(null) else web.loadUrl(url)
    }

    // Starts the backend if it is not running, then opens the editor. The first run installs everything, which takes minutes.
    // It waits as long as Termux keeps reporting progress and stops at once when Termux reports an error.
    private fun launchWithBackend() {
        if (starting) return
        starting = true
        showGuide("starting")
        Thread {
            var up = isUp()
            if (up && backendVersion() != BuildConfig.VERSION_NAME) {
                // An older backend is still running in Termux, so the editor would show the old version. Stop it and update.
                stopBackend()
                up = isUp()
                prefs.edit().putString("setupVersion", "").apply()
            }
            if (!up) {
                if (!startBackendIntent()) {
                    setStatusError(
                        "The app could not start Termux",
                        "Check that Termux is installed, that this app may run commands in it, and that allow-external-apps is switched on."
                    )
                }
                val begin = System.currentTimeMillis()
                while (!up) {
                    Thread.sleep(700)
                    up = isUp()
                    if (up || hasStatusError()) break
                    val now = System.currentTimeMillis()
                    val quiet = now - maxOf(begin, lastStatusAt())
                    val limit = if (statusEvents() > 0) 300000L else 600000L
                    if (quiet > limit || now - begin > 1800000L) break
                }
            }
            runOnUiThread {
                starting = false
                if (up) loadApp() else showGuide("problem")
            }
        }.start()
    }

    // ---- what Termux reports while it sets up ----
    private val statusLock = Any()
    private var sPct = 0
    private var sStep = ""
    private var sError = ""
    private var sHint = ""
    private var sFix = ""
    private var sAt = 0L
    private var sEvents = 0
    private val sLines = ArrayList<String>()
    private var statusServer: ServerSocket? = null

    private fun resetStatus() = synchronized(statusLock) {
        sPct = 0; sStep = ""; sError = ""; sHint = ""; sFix = ""; sAt = 0L; sEvents = 0; sLines.clear()
    }

    private fun setStatusError(error: String, hint: String) {
        synchronized(statusLock) {
            sError = error; sHint = hint; sAt = System.currentTimeMillis(); sEvents++
        }
        prefs.edit().putBoolean("lastFailed", true).apply()
    }

    private fun hasStatusError(): Boolean = synchronized(statusLock) { sError.isNotEmpty() }
    private fun lastStatusAt(): Long = synchronized(statusLock) { sAt }
    private fun statusEvents(): Int = synchronized(statusLock) { sEvents }

    // One line per event: token, kind, percent, text, separated by tabs. Lines with another token are ignored.
    private fun onStatusLine(line: String) {
        val p = line.split('\t', limit = 4)
        if (p.size < 4 || p[0] != tokenOrNew()) return
        val kind = p[1]
        val text = p[3]
        if (kind == "error") {
            val hint = synchronized(statusLock) { sHint }
            setStatusError(text, hint)
            return
        }
        synchronized(statusLock) {
            sAt = System.currentTimeMillis()
            sEvents++
            when (kind) {
                "step" -> {
                    sStep = text
                    val pct = p[2].toIntOrNull()
                    if (pct != null && pct in 0..100) sPct = pct
                    addLine("== " + text)
                }
                "log" -> addLine(text)
                "hint" -> sHint = text
                "fix" -> sFix = text
            }
        }
    }

    private fun addLine(text: String) {
        sLines.add(text)
        while (sLines.size > 60) sLines.removeAt(0)
    }

    private fun startStatusServer() {
        if (statusServer != null) return
        try {
            val ss = ServerSocket(STATUS_PORT, 8, InetAddress.getByName("127.0.0.1"))
            statusServer = ss
            Thread {
                while (!ss.isClosed) {
                    try {
                        val c = ss.accept()
                        Thread {
                            try {
                                c.soTimeout = 60000
                                c.use {
                                    val reader = it.getInputStream().bufferedReader()
                                    val first = reader.readLine() ?: return@use
                                    if (first.startsWith("GET ")) {
                                        serveBackend(it, reader, first)
                                    } else {
                                        onStatusLine(first)
                                        reader.forEachLine { l -> onStatusLine(l) }
                                    }
                                }
                            } catch (e: Exception) {
                                // the sender went away
                            }
                        }.start()
                    } catch (e: Exception) {
                        break
                    }
                }
            }.start()
        } catch (e: Exception) {
            // The port is taken. The app still works, it just cannot show live progress.
        }
    }

    // Termux asks for the editor backend here (curl to 127.0.0.1), so setup does not depend on reaching github.com.
    // The backend is packed inside the app, and it is always the version that matches this app.
    private fun serveBackend(c: Socket, reader: java.io.BufferedReader, requestLine: String) {
        while (true) {
            val h = reader.readLine() ?: break
            if (h.isEmpty()) break
        }
        val out = c.getOutputStream()
        fun reply(code: String, body: ByteArray, type: String) {
            out.write(("HTTP/1.0 $code\r\nContent-Type: $type\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n").toByteArray())
            out.write(body)
            out.flush()
        }
        if (!requestLine.contains("/backend.tar.gz") || !requestLine.contains("token=" + tokenOrNew())) {
            reply("403 Forbidden", "no".toByteArray(), "text/plain")
            return
        }
        try {
            val bytes = assets.open("backend.tar.gz").use { it.readBytes() }
            reply("200 OK", bytes, "application/gzip")
        } catch (e: Exception) {
            reply("404 Not Found", "This app has no bundled backend".toByteArray(), "text/plain")
        }
    }

    private fun statusJson(): String {
        val o = JSONObject()
        synchronized(statusLock) {
            o.put("pct", sPct)
            o.put("step", sStep)
            o.put("error", sError)
            o.put("hint", sHint)
            o.put("fix", sFix)
            o.put("events", sEvents)
            o.put("quiet", if (sEvents > 0) (System.currentTimeMillis() - sAt) / 1000 else -1)
            val a = JSONArray()
            for (l in sLines.takeLast(14)) a.put(l)
            o.put("lines", a)
        }
        return o.toString()
    }

    // ---- Termux ----
    private fun termuxInstalled(): Boolean = try {
        packageManager.getPackageInfo("com.termux", 0)
        true
    } catch (e: Exception) {
        false
    }

    private fun hasTermuxPermission(): Boolean =
        Build.VERSION.SDK_INT < 23 || checkSelfPermission(TERMUX_PERMISSION) == PackageManager.PERMISSION_GRANTED

    private fun ignoringBattery(): Boolean {
        if (Build.VERSION.SDK_INT < 23) return true
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        return pm.isIgnoringBatteryOptimizations(packageName)
    }

    private fun isUp(): Boolean = try {
        Socket().use { it.connect(InetSocketAddress("127.0.0.1", PORT), 250) }
        true
    } catch (e: Exception) {
        false
    }

    // The version of the backend that is running in Termux, or null if it is too old to say.
    private fun backendVersion(): String? = try {
        val c = URL("http://127.0.0.1:$PORT/version").openConnection() as HttpURLConnection
        c.connectTimeout = 1500
        c.readTimeout = 1500
        val body = c.inputStream.bufferedReader().use { it.readText() }
        JSONObject(body).optString("version", "").ifEmpty { null }
    } catch (e: Exception) {
        null
    }

    // Asks the running backend to stop, then waits a few seconds for the port to close.
    private fun stopBackend() {
        try {
            val c = URL("http://127.0.0.1:$PORT/api/shutdown").openConnection() as HttpURLConnection
            c.requestMethod = "POST"
            c.connectTimeout = 1500
            c.readTimeout = 1500
            c.setRequestProperty("x-token", tokenOrNew())
            c.doOutput = true
            c.outputStream.use { it.write("{}".toByteArray()) }
            c.responseCode
        } catch (e: Exception) {
            // Falls through: the Termux script also stops an old backend before it starts the new one.
        }
        for (i in 0 until 20) {
            if (!isUp()) return
            Thread.sleep(250)
        }
    }

    private fun repo(): String {
        val saved = prefs.getString("repo", "") ?: ""
        return if (saved.isNotEmpty()) saved else BuildConfig.REPO
    }

    private fun tokenOrNew(): String {
        var t = prefs.getString("token", "") ?: ""
        if (t.isEmpty()) {
            val bytes = ByteArray(24)
            SecureRandom().nextBytes(bytes)
            t = bytes.joinToString("") { String.format("%02x", it) }
            prefs.edit().putString("token", t).apply()
        }
        return t
    }

    // The script that checks and repairs Termux, installs what is missing, downloads the backend and starts it.
    // It lives in tools/app-assets/termux/bootstrap.sh and is passed to Termux as text, so it needs no download.
    private fun bootstrapScript(): String =
        assets.open("termux/bootstrap.sh").bufferedReader().use { it.readText() }

    // True when this is the first run, a new version, or the last start failed. Then Termux shows a window with the
    // live output so the person can watch it. Otherwise it runs quietly in the background.
    private fun showTermuxWindow(): Boolean =
        prefs.getString("setupVersion", "") != BuildConfig.VERSION_NAME || prefs.getBoolean("lastFailed", false)

    private fun startBackendIntent(): Boolean {
        if (!termuxInstalled()) return false
        resetStatus()
        val token = tokenOrNew()
        prefs.edit().putString("url", "http://127.0.0.1:" + PORT + "/?token=" + token).apply()
        val saved = prefs.getString("project", "") ?: ""
        val project = if (saved.isEmpty()) TERMUX_HOME else saved
        val visible = showTermuxWindow()
        val args = try {
            arrayOf(
                "-c", bootstrapScript(), "bootstrap", "run", token, BuildConfig.VERSION_NAME, repo(),
                prefs.getInt("idle", 15).toString(), project
            )
        } catch (e: Exception) {
            return false
        }
        return sendToTermux(args, visible)
    }

    // Runs bash with these arguments in Termux. visible: show the output in a Termux terminal session (otherwise it
    // runs in the background and prints nothing).
    private fun sendToTermux(args: Array<String>, visible: Boolean): Boolean {
        val intent = Intent()
        intent.setClassName("com.termux", "com.termux.app.RunCommandService")
        intent.action = "com.termux.RUN_COMMAND"
        intent.putExtra("com.termux.RUN_COMMAND_PATH", TERMUX_BIN + "/bash")
        intent.putExtra("com.termux.RUN_COMMAND_ARGUMENTS", args)
        intent.putExtra("com.termux.RUN_COMMAND_WORKDIR", TERMUX_HOME)
        intent.putExtra("com.termux.RUN_COMMAND_BACKGROUND", !visible)
        // 2: open a terminal session with the output, but do not pull Termux to the front over this app.
        if (visible) intent.putExtra("com.termux.RUN_COMMAND_SESSION_ACTION", "2")
        return try {
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent) else startService(intent)
            true
        } catch (e: Exception) {
            false
        }
    }

    // Asks Android to let Termux see the phone's files (termux-setup-storage) so folders outside Termux can be opened.
    // The Android permission dialog belongs to Termux, so Termux is brought to the front to show it.
    private fun grantStorageAccess(): Boolean {
        if (!termuxInstalled()) return false
        val script = "termux-setup-storage; " +
            "for i in \$(seq 1 90); do ls /storage/emulated/0 >/dev/null 2>&1 && break; sleep 1; done; " +
            "if ls /storage/emulated/0 >/dev/null 2>&1; then echo; echo 'Phone files are available now. Go back to Nvim GUI.'; " +
            "else echo; echo 'Not allowed yet. Open Android Settings, Apps, Termux, Permissions, Files and media (or Storage) and allow it.'; fi; sleep 6"
        if (!sendToTermux(arrayOf("-c", script), true)) return false
        packageManager.getLaunchIntentForPackage("com.termux")?.let { startActivity(it) }
        return true
    }

    private fun applyStatusBar(hidden: Boolean) {
        if (Build.VERSION.SDK_INT >= 30) {
            val c = window.insetsController ?: return
            if (hidden) {
                c.hide(android.view.WindowInsets.Type.statusBars())
                c.systemBarsBehavior = android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            } else {
                c.show(android.view.WindowInsets.Type.statusBars())
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = if (hidden) View.SYSTEM_UI_FLAG_FULLSCREEN else View.SYSTEM_UI_FLAG_VISIBLE
        }
    }

    override fun onDestroy() {
        try {
            statusServer?.close()
        } catch (e: Exception) {
            // already closed
        }
        statusServer = null
        super.onDestroy()
    }

    @Deprecated("Press back twice to leave the app")
    override fun onBackPressed() {
        val now = System.currentTimeMillis()
        if (now - lastBack < 2000) {
            finish()
            return
        }
        lastBack = now
        Toast.makeText(this, "Press back again to exit", Toast.LENGTH_SHORT).show()
    }

    /** What the guide and the editor page can ask the app to do. */
    inner class Bridge {
        @JavascriptInterface
        fun state(): String {
            val o = JSONObject()
            o.put("termux", termuxInstalled())
            o.put("perm", hasTermuxPermission())
            o.put("battery", ignoringBattery())
            val up = isUp()
            // A running backend means the setup worked, so later starts can run quietly in the background.
            if (up && (prefs.getString("setupVersion", "") != BuildConfig.VERSION_NAME || prefs.getBoolean("lastFailed", false))) {
                prefs.edit().putString("setupVersion", BuildConfig.VERSION_NAME).putBoolean("lastFailed", false).apply()
            }
            o.put("up", up)
            o.put("repo", repo())
            o.put("sdk", Build.VERSION.SDK_INT)
            o.put("version", BuildConfig.VERSION_NAME)
            o.put("autoStart", prefs.getBoolean("autoStart", true))
            o.put("idle", prefs.getInt("idle", 15))
            o.put("mode", prefs.getString("mode", "") ?: "")
            return o.toString()
        }

        // What Termux has reported about the setup so far: percent, step, error with a hint, and the last output lines.
        @JavascriptInterface
        fun setupStatus(): String = statusJson()

        // Lets Termux see the phone's files, for Open Folder. Returns false when Termux cannot be reached.
        @JavascriptInterface
        fun grantStorage(): Boolean {
            var ok = false
            val latch = java.util.concurrent.CountDownLatch(1)
            runOnUiThread { ok = grantStorageAccess(); latch.countDown() }
            latch.await(3, java.util.concurrent.TimeUnit.SECONDS)
            return ok
        }

        @JavascriptInterface
        fun requestTermuxPermission() {
            runOnUiThread { if (Build.VERSION.SDK_INT >= 23) requestPermissions(arrayOf(TERMUX_PERMISSION), 77) }
        }

        @JavascriptInterface
        fun openTermux() {
            runOnUiThread {
                val i = packageManager.getLaunchIntentForPackage("com.termux")
                if (i != null) startActivity(i)
            }
        }

        @JavascriptInterface
        fun openUrl(url: String) {
            runOnUiThread {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (e: Exception) {
                    Toast.makeText(this@MainActivity, "Could not open the link", Toast.LENGTH_SHORT).show()
                }
            }
        }

        // The text on the system clipboard, for Paste in the editor.
        @JavascriptInterface
        fun getClipboard(): String {
            var out = ""
            val latch = java.util.concurrent.CountDownLatch(1)
            runOnUiThread {
                try {
                    val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    val clip = cm.primaryClip
                    if (clip != null && clip.itemCount > 0) out = clip.getItemAt(0).coerceToText(this@MainActivity).toString()
                } catch (e: Exception) {
                    out = ""
                }
                latch.countDown()
            }
            latch.await(2, java.util.concurrent.TimeUnit.SECONDS)
            return out
        }

        @JavascriptInterface
        fun copy(text: String) {
            runOnUiThread {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("nvgui", text))
            }
        }

        @JavascriptInterface
        fun requestBattery() {
            runOnUiThread {
                try {
                    startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + packageName)))
                } catch (e: Exception) {
                    startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                }
            }
        }

        @JavascriptInterface
        fun openBatterySettings() {
            runOnUiThread {
                try {
                    startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                } catch (e: Exception) {
                    Toast.makeText(this@MainActivity, "Open battery settings by hand", Toast.LENGTH_SHORT).show()
                }
            }
        }

        // The guide's "set up and start": installs the backend in Termux if needed and starts it.
        @JavascriptInterface
        fun startBackend(): Boolean {
            prefs.edit().putString("mode", "auto").apply()
            return startBackendIntent()
        }

        @JavascriptInterface
        fun setRepo(repo: String) {
            prefs.edit().putString("repo", repo.trim()).apply()
        }

        @JavascriptInterface
        fun finishGuide() {
            prefs.edit().putBoolean("guideDone", true).apply()
            runOnUiThread { loadApp() }
        }

        @JavascriptInterface
        fun connectManual(url: String) {
            val u = url.trim()
            if (!(u.startsWith("http://") || u.startsWith("https://"))) return
            prefs.edit().putString("url", u).putString("mode", "manual").putBoolean("guideDone", true).apply()
            runOnUiThread { loadApp() }
        }

        @JavascriptInterface
        fun showGuide() {
            runOnUiThread { this@MainActivity.showGuide(null) }
        }

        @JavascriptInterface
        fun retry() {
            runOnUiThread { launchWithBackend() }
        }

        @JavascriptInterface
        fun resetGuide() {
            prefs.edit().putBoolean("guideDone", false).apply()
        }

        // The editor page asks for this when its connection drops, in case the backend stopped because it was idle.
        @JavascriptInterface
        fun ensureBackend() {
            if (prefs.getString("mode", "") == "auto") runOnUiThread { launchWithBackend() }
        }

        @JavascriptInterface
        fun setBackendConfig(autoStart: Boolean, idleMinutes: Int, project: String) {
            prefs.edit().putBoolean("autoStart", autoStart).putInt("idle", idleMinutes).putString("project", project).apply()
        }

        @JavascriptInterface
        fun setStatusBarHidden(hidden: Boolean) {
            prefs.edit().putBoolean("hideStatusBar", hidden).apply()
            runOnUiThread { applyStatusBar(hidden) }
        }

        @JavascriptInterface
        fun quit() {
            runOnUiThread { finish() }
        }
    }
}
