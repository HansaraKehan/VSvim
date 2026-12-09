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
import org.json.JSONObject
import java.net.InetSocketAddress
import java.net.Socket
import java.security.SecureRandom

private const val PORT = 7681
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
    private fun launchWithBackend() {
        if (starting) return
        starting = true
        showGuide("starting")
        Thread {
            var up = isUp()
            if (!up) {
                startBackendIntent()
                val end = System.currentTimeMillis() + 600000
                while (!up && System.currentTimeMillis() < end) {
                    Thread.sleep(700)
                    up = isUp()
                }
            }
            runOnUiThread {
                starting = false
                if (up) loadApp() else showGuide("problem")
            }
        }.start()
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

    // Installs the backend on the first run (or after an update) and starts it with this app's own token.
    private fun backendScript(token: String): String {
        val version = BuildConfig.VERSION_NAME
        val idle = prefs.getInt("idle", 15)
        val saved = prefs.getString("project", "") ?: ""
        val project = if (saved.isEmpty()) TERMUX_HOME else saved
        val s = StringBuilder()
        s.append("export PATH=").append(TERMUX_BIN).append(":/system/bin; ")
        s.append("cd ").append(TERMUX_HOME).append(" || exit 1; ")
        s.append("if ! grep -qx ").append(version).append(" nvgui/.version 2>/dev/null || [ ! -d nvgui/bridge/node_modules ]; then ")
        s.append("mkdir -p nvgui; ")
        s.append("curl -fsSL https://github.com/").append(repo()).append("/releases/latest/download/nvgui-backend.tar.gz | tar xz -C nvgui && ")
        s.append("sh nvgui/tools/setup.sh && echo ").append(version).append(" > nvgui/.version; ")
        s.append("fi >> nvgui-setup.log 2>&1; ")
        s.append("cd nvgui/bridge || exit 1; ")
        s.append("NVGUI_TOKEN=").append(token).append(" NVGUI_IDLE_MINUTES=").append(idle)
        s.append(" NVGUI_ROOT='").append(project).append("' exec node server.js >> ").append(TERMUX_HOME).append("/nvgui-bridge.log 2>&1")
        return s.toString()
    }

    private fun startBackendIntent(): Boolean {
        if (!termuxInstalled()) return false
        val token = tokenOrNew()
        prefs.edit().putString("url", "http://127.0.0.1:" + PORT + "/?token=" + token).apply()
        val intent = Intent()
        intent.setClassName("com.termux", "com.termux.app.RunCommandService")
        intent.action = "com.termux.RUN_COMMAND"
        intent.putExtra("com.termux.RUN_COMMAND_PATH", TERMUX_BIN + "/bash")
        intent.putExtra("com.termux.RUN_COMMAND_ARGUMENTS", arrayOf("-c", backendScript(token)))
        intent.putExtra("com.termux.RUN_COMMAND_WORKDIR", TERMUX_HOME)
        intent.putExtra("com.termux.RUN_COMMAND_BACKGROUND", true)
        return try {
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent) else startService(intent)
            true
        } catch (e: Exception) {
            false
        }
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
            o.put("up", isUp())
            o.put("repo", repo())
            o.put("sdk", Build.VERSION.SDK_INT)
            o.put("version", BuildConfig.VERSION_NAME)
            o.put("autoStart", prefs.getBoolean("autoStart", true))
            o.put("idle", prefs.getInt("idle", 15))
            o.put("mode", prefs.getString("mode", "") ?: "")
            return o.toString()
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
