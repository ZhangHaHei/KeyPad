package com.keypad

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ResultReceiver
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.widget.Toast
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.keypad.bluetooth.ConnectionManager
import com.keypad.bluetooth.PairingService
import com.keypad.keyboard.KeyCatalog
import com.keypad.keyboard.KeyboardEngine
import com.keypad.layout.LayoutHistory
import com.keypad.layout.LayoutImportPlan
import com.keypad.layout.LayoutCollection
import com.keypad.layout.LayoutEditorState
import com.keypad.layout.LayoutRepository
import com.keypad.layout.PadKey
import com.keypad.layout.PadLayout
import com.keypad.layout.TouchpadConfig
import com.keypad.keyboard.ActionStep
import com.keypad.keyboard.ActionSequenceRunner
import com.keypad.layout.TemplateRepository
import com.keypad.keyboard.TouchpadAction
import com.keypad.layout.RelativeSliderConfig
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs

@SuppressLint("MissingPermission") // 蓝牙权限在 ConnectionManager 入口统一检查，这里仅读取设备名/地址。
class MainActivity : Activity() {
    private lateinit var connection: ConnectionManager
    private var webView: WebView? = null
    private var editing = false
    private var editorPreviewing = false
    private lateinit var layouts: LayoutCollection
    private lateinit var layoutRepository: LayoutRepository
    private var drafts: Map<String, LayoutEditorState> = emptyMap()
    private var editorLayoutName: String? = null
    private var editorBaseline: Map<String, PadLayout>? = null
    private val editorHistory = ArrayDeque<Map<String, PadLayout>>()
    private var dragSnapshot: Map<String, PadLayout>? = null
    private var dragOrientation: String? = null
    private var controllerLayout: PadLayout? = null
    private val templateRepository by lazy { TemplateRepository(this) }
    private val macroRunner by lazy {
        ActionSequenceRunner(connection.engine) { delay, task -> backHandler.postDelayed({ task() }, delay) }.apply {
            progress = { session, step, total ->
                webView?.evaluateJavascript("window.KeyPadNavigation?.macroProgress?.($session,$step,$total)", null)
            }
        }
    }
    private var pendingImport: Pair<String, LayoutImportPlan>? = null
    private var discoveryUntil = 0L
    private var deniedPermission: String? = null
    private class SliderTouch(val token: Long, val pointer: Int, val pulses: MutableSet<Int> = mutableSetOf())
    private val sliderTouches = mutableMapOf<String, SliderTouch>()
    private val pendingSliderTouches = mutableSetOf<SliderTouch>()
    private val lastSliderTrigger = mutableMapOf<String, Long>()
    private val prefs by lazy { getSharedPreferences("keypad", MODE_PRIVATE) }
    private val vibrator by lazy { getSystemService(Vibrator::class.java) }
    private var keyVibrate = false
    private var gestureVibrate = false
    private val controlHistory = LayoutHistory()
    private var dockPaused = false
    private var controlling = false
    private var inputSuspended = false
    private var backRequest = 0
    private var pendingBackRequest: Int? = null
    private val backHandler = Handler(Looper.getMainLooper())
    private var backCallback: OnBackInvokedCallback? = null
    private var autoReconnectPending = false
    private var resumed = false
    private data class FileAction(val id: String, val reply: JavaScriptReplyProxy)
    private var fileAction: FileAction? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // 仅 debug 构建开启 WebView 远程调试；release 关闭（安全）。
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        connection = ConnectionManager(this) { updateStatus() }
        layoutRepository = LayoutRepository(this)
        layouts = layoutRepository.load()
        controlHistory.restore(layouts, prefs.getString("quick.last", null), prefs.getString("quick.from", null))
        keyVibrate = prefs.getBoolean("keyVibrate", prefs.getBoolean("vibrate", false))
        gestureVibrate = prefs.getBoolean("gestureVibrate", false)
        if (!prefs.contains("keyVibrate")) prefs.edit().putBoolean("keyVibrate", keyVibrate).apply()
        showWeb()
        if (Build.VERSION.SDK_INT >= 33) {
            val callback = OnBackInvokedCallback { handleSystemBack() }
            backCallback = callback
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun showWeb() {
        pendingImport = null
        editing = false
        editorPreviewing = false
        controlling = false
        inputSuspended = false
        drafts = emptyMap()
        editorLayoutName = null
        editorBaseline = null
        connection.engine.closeSession()
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        applyImmersive(false)
        if (Build.VERSION.SDK_INT >= 28) {
            window.attributes.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }

        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        val wv = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            webViewClient = object : WebViewClientCompat() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                    loader.shouldInterceptRequest(request.url)

                override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                    cancelSliderTouches()
                    connection.engine.closeSession()
                    pendingImport = null
                    controlling = false; controllerLayout = null; inputSuspended = false
                    editing = false; editorPreviewing = false; clearEditor()
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    applyImmersive(false)
                    super.onPageStarted(view, url, favicon)
                }
                override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                    cancelSliderTouches(); connection.engine.closeSession()
                    view.destroy(); webView = null
                    window.decorView.post { if (!isFinishing && !isDestroyed) { showWeb(); toast("显示组件已恢复，所有输入已释放") } }
                    return true
                }
                override fun onPageFinished(view: WebView, url: String) {
                    super.onPageFinished(view, url)
                    publishCutoutInsets(view, view.rootWindowInsets)
                    view.requestApplyInsets()
                }
            }
        }
        if (Build.VERSION.SDK_INT < 30) wv.viewTreeObserver.addOnGlobalLayoutListener {
            publishCutoutInsets(wv, wv.rootWindowInsets)
        }
        wv.setOnApplyWindowInsetsListener { _, insets ->
            publishCutoutInsets(wv, insets)
            insets
        }

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(
                wv, "KeyPadNative", setOf("https://appassets.androidplatform.net")
            ) { _, message, sourceOrigin, isMainFrame, replyProxy ->
                if (!isMainFrame || sourceOrigin?.toString() != "https://appassets.androidplatform.net") return@addWebMessageListener
                val data = message.data ?: return@addWebMessageListener
                handleBridge(data, replyProxy)
            }
        }

        webView = wv
        setContentView(wv)
        wv.loadUrl("https://appassets.androidplatform.net/assets/web/index.html")
    }

    private fun replyOk(replyProxy: JavaScriptReplyProxy, id: String, payload: JSONObject) =
        replyProxy.postMessage(JSONObject().put("id", id).put("ok", true).put("payload", payload).toString())

    private fun replyError(replyProxy: JavaScriptReplyProxy, id: String, error: String) =
        replyProxy.postMessage(JSONObject().put("id", id).put("ok", false).put("error", error).toString())

    // Cache only the picker metadata at controller entry, never the full set of mappings.
    private fun layoutItems(direction: String) = JSONArray().apply {
        layouts.profiles.forEach { (id, variants) ->
            val buttons = variants.getValue(direction).buttons
            val icon = when {
                buttons.any { it.kind == "touchpad" } -> "mouse"
                buttons.any { it.kind == "gesture" } -> "gesture"
                else -> "keys"
            }
            put(JSONObject().put("id", id).put("name", layouts.nameOf(id)).put("icon", icon))
        }
    }

    private fun buttonsJson(layout: PadLayout): JSONArray {
        val arr = JSONArray()
        layout.buttons.forEach { b ->
            arr.put(JSONObject().put("id", b.id).put("label", b.label).put("key", b.key)
                .put("x", b.x.toDouble()).put("y", b.y.toDouble())
                .put("width", b.width.toDouble()).put("height", b.height.toDouble())
                .put("color", b.color).put("corner", b.corner.toDouble()).put("opacity", b.opacity.toDouble()).put("customColor", b.customColor)
                .put("kind", b.kind).put("gestures", JSONObject(b.gestures)).apply {
                    if (b.actions.isNotEmpty()) put("actions", LayoutRepository.actionsJson(b.actions))
                    b.touchpad?.let { put("touchpad", LayoutRepository.touchpadJson(it)) }
                    b.slider?.let { slider -> put("slider", JSONObject()
                        .put("positive", slider.positive).put("negative", slider.negative).put("center", slider.center)
                        .put("step", slider.step.toDouble()).put("invert", slider.invert).put("haptic", slider.haptic)
                        .put("icon", slider.icon).put("axis", slider.axis)) }
                })
        }
        return arr
    }

    private fun handleBridge(json: String, replyProxy: JavaScriptReplyProxy) {
        var requestId: String? = null
        try {
            val root = JSONObject(json)
            val id = root.getString("id")
            requestId = id
            val type = root.getString("type")
            val payload = root.optJSONObject("payload")
            when (type) {
                "showKeyboard" -> {
                    webView?.let { view -> view.post {
                        if (resumed && hasWindowFocus() && view === webView) {
                            view.evaluateJavascript("Boolean(document.activeElement?.matches('input:not([type=checkbox]):not([type=radio]):not([type=button]),textarea') && !document.activeElement.closest('[hidden],[inert]'))") { active ->
                                if (active == "true" && resumed && hasWindowFocus() && view === webView) {
                                    view.requestFocus()
                                    if (Build.VERSION.SDK_INT >= 30) view.windowInsetsController?.show(WindowInsets.Type.ime())
                                    else (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).showSoftInput(view, InputMethodManager.SHOW_IMPLICIT)
                                }
                            }
                        }
                    } }
                    replyOk(replyProxy, id, JSONObject())
                }
                "goHome" -> {
                    require(!controlling && !editing)
                    replyOk(replyProxy, id, JSONObject())
                    webView?.post {
                        startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    }
                }
                "getStatus" -> {
                    val layout = layouts.current.getValue(orientation())
                    replyOk(replyProxy, id, JSONObject().put("state", connection.state.name).put("detail", connection.detail)
                        .put("connectionId", if (connection.engine.connected) connection.engine.connectionId else 0L)
                        .put("hostName", if (connection.engine.connected) connection.connectedName else "")
                        .put("discoverySeconds", (discoveryUntil - SystemClock.elapsedRealtime() + 999).coerceAtLeast(0L) / 1000)
                        .put("permissionDenied", deniedPermission != null)
                        .put("mouseButtons", connection.engine.heldMouseButtons).put("mouseSupported", connection.wheelSupported()).put("vibrate", keyVibrate).put("keyCount", layout.buttons.size).put("layoutName", layouts.nameOf(layouts.selected))
                        .put("layoutWarning", layoutRepository.warning ?: "")
                        .put("hasMappings", layout.buttons.any { button ->
                            button.kind in setOf("key", "chord", "macro", "touchpad") || button.gestures.isNotEmpty() ||
                                button.slider?.let { it.positive.isNotEmpty() || it.negative.isNotEmpty() || it.center.isNotEmpty() } == true
                        }))
                }
                "getSettings" -> replyOk(replyProxy, id, settingsJson())
                "mouseDiagnostics" -> {
                    require(BuildConfig.DEBUG) { "仅开发版支持输入诊断" }
                    payload?.takeIf { it.has("enabled") }?.let { connection.traceMouse(it.getBoolean("enabled")) }
                    val samples = JSONArray()
                    connection.mouseSamples().forEach { sample -> samples.put(JSONObject()
                        .put("sequence", sample.sequence).put("startedMs", sample.startedMs).put("finishedMs", sample.finishedMs)
                        .put("bytes", JSONArray(sample.bytes)).put("accepted", sample.accepted)) }
                    replyOk(replyProxy, id, JSONObject().put("nativeNowMs", android.os.SystemClock.elapsedRealtimeNanos() / 1e6).put("samples", samples))
                }
                "setAppearance" -> {
                    val args = requireNotNull(payload)
                    for (name in listOf("enabled", "animationsEnabled"))
                        if (args.has(name)) require(args.get(name) is Boolean)
                    val theme = args.optString("themeId", prefs.getString("appearance.themeId", "cream") ?: "cream")
                    val safeTheme = theme.takeIf { it in setOf("cream", "candy", "forest", "ocean", "lavender", "graphite") } ?: "cream"
                    val saved = prefs.edit().putString("appearance.themeId", safeTheme)
                        .putBoolean("appearance.enabled", args.optBoolean("enabled", prefs.getBoolean("appearance.enabled", true)))
                        .putBoolean("appearance.animationsEnabled", args.optBoolean("animationsEnabled", prefs.getBoolean("appearance.animationsEnabled", true))).commit()
                    if (saved) {
                        if (!controlling) applyImmersive(false)
                        replyOk(replyProxy, id, settingsJson())
                    } else replyError(replyProxy, id, "外观保存失败，请重试")
                }
                "setSettings" -> {
                    val args = requireNotNull(payload)
                    for (name in listOf("keyVibrate", "gestureVibrate")) {
                        if (args.has(name)) require(args.get(name) is Boolean) { "$name 必须为开关值" }
                    }
                    val nextKeyVibrate = args.optBoolean("keyVibrate", keyVibrate)
                    val nextGestureVibrate = args.optBoolean("gestureVibrate", gestureVibrate)
                    if (persistSettings(nextKeyVibrate, nextGestureVibrate)) replyOk(replyProxy, id, settingsJson())
                    else replyError(replyProxy, id, "震动设置保存失败，请重试")
                }
                "backResult" -> {
                    val request = payload?.optInt("requestId", -1)
                    if (request == pendingBackRequest) {
                        pendingBackRequest = null
                        if (payload?.optBoolean("handled", true) == false) moveTaskToBack(true)
                        else resumeInput()
                    }
                    replyOk(replyProxy, id, JSONObject())
                }
                "enable" -> { enable(); replyOk(replyProxy, id, JSONObject()) }
                "discoverable" -> { discoverable(); replyOk(replyProxy, id, JSONObject()) }
                "listPairedDevices" -> {
                    val devices = JSONArray()
                    connection.pairedDevices().forEach { d ->
                        devices.put(JSONObject().put("name", d.name ?: "未命名").put("address", d.address))
                    }
                    replyOk(replyProxy, id, JSONObject().put("devices", devices))
                }
                "connect" -> {
                    val address = payload?.optString("address", "") ?: ""
                    val device = connection.pairedDevices().firstOrNull { it.address == address }
                    if (device == null) replyError(replyProxy, id, "未找到该设备")
                    else {
                        require(connection.state == ConnectionManager.State.READY) { "请先启用蓝牙并等待设备就绪" }
                        prefs.edit().putBoolean("autoReconnect", true).apply()
                        connection.connect(device)
                        replyOk(replyProxy, id, JSONObject())
                    }
                }
                "openAppSettings" -> {
                    startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        android.net.Uri.fromParts("package", packageName, null)))
                    replyOk(replyProxy, id, JSONObject())
                }
                "cancelConnect" -> {
                    autoReconnectPending = false
                    require(connection.cancelConnect()) { "连接状态已更新，请查看当前设备" }
                    prefs.edit().putBoolean("autoReconnect", false).apply()
                    replyOk(replyProxy, id, JSONObject())
                }
                "disconnect" -> {
                    autoReconnectPending = false
                    prefs.edit().putBoolean("autoReconnect", false).apply()
                    connection.disconnect()
                    replyOk(replyProxy, id, JSONObject())
                }
                "setVibrate" -> {
                    val enabled = payload?.optBoolean("enabled", false) ?: false
                    if (persistSettings(enabled, gestureVibrate)) replyOk(replyProxy, id, JSONObject())
                    else replyError(replyProxy, id, "震动设置保存失败，请重试")
                }
                "openController" -> {
                    require(!editing) { "请先结束布局编辑" }
                    val quick = payload?.optString("quick", "").orEmpty()
                    require(quick.isEmpty() || (controlling && !dockPaused && payload?.optBoolean("paused") != true))
                    dockPaused = payload?.optBoolean("paused", false) ?: false
                    cancelSliderTouches()
                    lastSliderTrigger.clear()
                    val direction = orientation()
                    val active = if (quick.isEmpty()) layouts.selected else quickLayout(quick, payload?.optString("target"))
                    val layout = layouts.profiles.getValue(active).getValue(direction)
                    run {
                        val mapping = mutableMapOf<String, Int>()
                        layout.buttons.forEach { button ->
                            if (button.kind == "key") mapping["key:${button.id}"] = KeyCatalog.usages.getValue(button.key)
                            else if (button.kind in setOf("chord", "macro")) {
                                button.actions.forEachIndexed { step, action -> TouchpadAction.keys(action.action).forEachIndexed { index, key ->
                                    mapping["action:${button.id}:$step:$index"] = KeyCatalog.usages.getValue(key)
                                } }
                            } else if (button.kind == "relative_slider") {
                                val slider = requireNotNull(button.slider)
                                mapOf("positive" to slider.positive, "negative" to slider.negative, "center" to slider.center)
                                    .filterValues { it.isNotEmpty() }.forEach { (action, key) ->
                                        mapping["slider:${button.id}:$action"] = KeyCatalog.usages.getValue(key)
                                    }
                            } else if (button.kind == "touchpad") {
                                mapping["touchpad:${button.id}:left"] = KeyCatalog.MOUSE_LEFT
                                mapping["touchpad:${button.id}:right"] = KeyCatalog.MOUSE_RIGHT
                                button.touchpad!!.actions().forEach { (binding, action) ->
                                    TouchpadAction.keys(action).forEachIndexed { index, key ->
                                        mapping["touchpad:${button.id}:action:$binding:$index"] = KeyCatalog.usages.getValue(key)
                                    }
                                }
                            } else button.gestures.forEach { (direction, key) ->
                                mapping["gesture:${button.id}:$direction"] = KeyCatalog.usages.getValue(key)
                            }
                        }
                        val preview = payload?.optBoolean("preview", true) != false
                        val approvedConnection = payload?.optLong("connectionId", 0L) ?: 0L
                        val token = if (!dockPaused && resumed && hasWindowFocus())
                            connection.engine.openControllerSession(mapping, preview, approvedConnection)
                            else { connection.engine.closeSession(); null }
                        controlling = true
                        controllerLayout = layout
                        inputSuspended = dockPaused || !resumed || !hasWindowFocus()
                        if (quick.isEmpty()) {
                            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            applyImmersive(true)
                        }
                        replyOk(replyProxy, id, JSONObject().put("sessionId", token ?: JSONObject.NULL)
                            .put("hasMappings", mapping.isNotEmpty()).put("preview", preview)
                            .put("layoutId", active).put("layoutName", layouts.nameOf(active)).put("quick", quickInfo())
                            .apply { if (quick.isEmpty()) put("layoutItems", layoutItems(direction)) }
                            .put("orientation", direction).put("mouseSupported", connection.wheelSupported()).put("buttons", buttonsJson(layout)))
                    }
                }
                "pauseController" -> {
                    dockPaused = true
                    updateHandleExclusion()
                    inputSuspended = true
                    cancelSliderTouches()
                    connection.engine.closeSession()
                    if (payload?.optBoolean("haptic", false) == true && prefs.getBoolean("dockHapticEnabled", false)) vibrate()
                    replyOk(replyProxy, id, JSONObject().put("connected", connection.engine.connected))
                }
                "getControlLayouts" -> {
                    controlHistory.reconcile(layouts.profiles.keys)
                    val items = JSONArray()
                    layouts.profiles.forEach { (layoutId, variants) -> items.put(JSONObject().put("id", layoutId)
                        .put("name", layouts.nameOf(layoutId)).put("buttons", buttonsJson(variants.getValue(orientation())))) }
                    replyOk(replyProxy, id, JSONObject().put("selected", layouts.selected)
                        .put("previous", controlHistory.previous ?: JSONObject.NULL).put("items", items).put("orientation", orientation()))
                }
                "switchControlLayout" -> {
                    require(controlling && dockPaused && !editing) { "请先打开控制舱" }
                    val target = requireNotNull(payload).getString("layoutId")
                    val variants = layouts.profiles[target] ?: error("布局不存在，请重新选择")
                    require(PadLayout.validateVariants(variants) == null) { "布局数据无效" }
                    cancelSliderTouches()
                    connection.engine.closeSession()
                    require(target == layouts.selected || persist(layouts.copy(selected = target))) { "切换失败，已保留原布局" }
                    replyOk(replyProxy, id, JSONObject().put("layoutId", target))
                }
                "setQuickSettings" -> {
                    val args = requireNotNull(payload)
                    require(!controlling || dockPaused)
                    require(args.getString("source") == layouts.selected) { "布局已更改，请重新打开设置" }
                    val edit = prefs.edit()
                    if (args.has("binding")) {
                        val binding = args.getString("binding")
                        require(binding in setOf("auto", "back") ||
                            (binding.startsWith("id:") && layouts.quickTarget(binding, null) != null)) { "快捷目标不可用" }
                        edit.putString("quick.target." + layouts.selected, binding)
                    }
                    for (key in listOf("tap", "hold", "haptic")) {
                        if (args.has(key)) edit.putBoolean("quick." + key, args.getBoolean(key))
                    }
                    require(edit.commit()) { "快捷切换设置保存失败" }
                    replyOk(replyProxy, id, settingsJson())
                }
                "setDockPosition" -> {
                    val args = requireNotNull(payload)
                    val direction = args.getString("orientation")
                    require(direction in setOf("portrait", "landscape")) { "屏幕方向无效" }
                    val x = args.getDouble("x"); val y = args.getDouble("y")
                    require(x.isFinite() && y.isFinite() && x in 0.0..1.0 && y in 0.0..1.0) { "入口位置无效" }
                    val edge = args.optString("edge", "")
                    require(edge.isEmpty() || edge in setOf("top", "bottom", "left", "right")) { "吸附边缘无效" }
                    val position = JSONObject().put("x", x).put("y", y)
                    if (edge.isNotEmpty()) position.put("edge", edge)
                    require(prefs.edit().putString("dock.position.$direction", position.toString()).commit()) { "位置保存失败" }
                    replyOk(replyProxy, id, settingsJson())
                }
                "setDockSettings" -> {
                    val args = requireNotNull(payload)
                    for (name in listOf("dockEntryVisible", "dockHapticEnabled")) if (args.has(name)) require(args.get(name) is Boolean)
                    require(prefs.edit().putBoolean("dockEntryVisible", args.optBoolean("dockEntryVisible", dockEntryVisible()))
                        .remove("controlDockMode")
                        .putBoolean("dockHapticEnabled", args.optBoolean("dockHapticEnabled", prefs.getBoolean("dockHapticEnabled", false)))
                        .commit()) { "设置保存失败" }
                    replyOk(replyProxy, id, settingsJson())
                }
                "pointerDown" -> {
                    val sessionId = payload?.optLong("sessionId", -1L) ?: -1L
                    val pointerId = payload?.optInt("pointerId", -1) ?: -1
                    val buttonId = payload?.optString("buttonId", "") ?: ""
                    val button = controllerLayout?.buttons?.firstOrNull { it.id == buttonId }
                    val result = if (button?.kind == "chord") connection.engine.downChord(sessionId, pointerId,
                        TouchpadAction.keys(button.actions.single().action).indices.map { "action:$buttonId:0:$it" })
                        else connection.engine.down(sessionId, pointerId, "key:$buttonId")
                    if (result == KeyboardEngine.Result.ACCEPTED && keyVibrate) vibrate()
                    replyOk(replyProxy, id, JSONObject().put("result", result.name))
                }
                "stopMacro" -> {
                    if (payload?.optLong("sessionId", -1L) == connection.engine.session && controlling) macroRunner.cancel()
                    replyOk(replyProxy, id, JSONObject())
                }
                "macroInput" -> {
                    val args = requireNotNull(payload); val token = args.getLong("sessionId")
                    val button = controllerLayout?.buttons?.firstOrNull { it.id == args.getString("buttonId") && it.kind == "macro" }
                    val result = if (!controlling || inputSuspended || token != connection.engine.session || button == null) KeyboardEngine.Result.IGNORED
                    else macroRunner.start(token, button.actions.mapIndexed { index, step ->
                        ActionSequenceRunner.Step(TouchpadAction.keys(step.action).indices.map { "action:${button.id}:$index:$it" }, step.holdMs, step.delayMs)
                    })
                    replyOk(replyProxy, id, JSONObject().put("result", result.name))
                }
                "pointerUp" -> {
                    val sessionId = payload?.optLong("sessionId", -1L) ?: -1L
                    val pointerId = payload?.optInt("pointerId", -1) ?: -1
                    connection.engine.up(sessionId, pointerId)
                    replyOk(replyProxy, id, JSONObject())
                }
                "gestureInput" -> {
                    val args = requireNotNull(payload)
                    val token = args.getLong("sessionId")
                    val result = JSONObject().put("result", "IGNORED").put("direction", "").put("key", "").put("label", "")
                    if (!connection.engine.connected) result.put("result", "DISCONNECTED")
                    else if (token == connection.engine.session) {
                        val dx = args.getDouble("dx")
                        val dy = args.getDouble("dy")
                        require(dx.isFinite() && dy.isFinite())
                        val region = controllerLayout?.buttons?.firstOrNull {
                            it.id == args.getString("regionId") && it.kind == "gesture"
                        }
                        if (region != null && maxOf(abs(dx), abs(dy)) >= 24) {
                            val direction = if (abs(dx) >= abs(dy)) {
                                if (dx >= 0) "right" else "left"
                            } else if (dy >= 0) "down" else "up"
                            val key = region.gestures[direction]
                            result.put("direction", direction)
                            if (key != null) {
                                val pulse = connection.engine.beginPulse(token, "gesture:${region.id}:$direction")
                                result.put("result", pulse.result.name).put("key", key).put("label", KeyCatalog.displayLabel(key))
                                pulse.pointer?.let { pointer ->
                                    backHandler.postDelayed({ connection.engine.up(token, pointer) }, 60)
                                    if (gestureVibrate) vibrate()
                                }
                            }
                        }
                    }
                    replyOk(replyProxy, id, result)
                }
                "releaseAll" -> { cancelSliderTouches(); connection.engine.releaseAll(); replyOk(replyProxy, id, JSONObject()) }
                "touchpadInput" -> {
                    val args = requireNotNull(payload)
                    val token = args.getLong("sessionId")
                    val controlId = args.getString("controlId")
                    val control = controllerLayout?.buttons?.firstOrNull { it.id == controlId && it.kind == "touchpad" }
                    var result = KeyboardEngine.Result.IGNORED
                    if (!connection.engine.connected) result = KeyboardEngine.Result.DISCONNECTED
                    else if (controlling && !inputSuspended && token == connection.engine.session && control != null) {
                        val config = requireNotNull(control.touchpad)
                        val action = args.getString("action")
                        when (action) {
                            "move" -> result = connection.engine.moveMouse(token, controlId, args.getDouble("dx"), args.getDouble("dy"), args.optInt("wheel", 0),
                                if (config.horizontalScroll) args.optInt("hWheel", 0) else 0)
                            "end" -> { connection.engine.resetMouseMovement(controlId); result = KeyboardEngine.Result.ACCEPTED }
                            "down", "up", "tap", "dragDown" -> {
                                val button = args.getString("button")
                                require(button in setOf("left", "right"))
                                val mapping = "touchpad:$controlId:$button"
                                if (action == "up") {
                                    connection.engine.up(token, args.getInt("pointerId")); result = KeyboardEngine.Result.ACCEPTED
                                } else if (action == "down" && config.showMouseButtons) {
                                    result = connection.engine.down(token, args.getInt("pointerId"), mapping)
                                } else if (action == "dragDown" && button == "left" && config.longPressToDrag) {
                                    result = connection.engine.beginMouseDrag(token, args.getInt("pointerId"), mapping)
                                } else if (action == "tap" && (if (button == "left") config.tapToClick else config.twoFingerRightClick) &&
                                    (connection.engine.heldMouseButtons and (if (button == "left") 1 else 3)) == 0) {
                                    val pulse = connection.engine.beginPulse(token, mapping)
                                    result = pulse.result
                                    pulse.pointer?.let { pointer -> backHandler.postDelayed({ connection.engine.up(token, pointer) }, 60) }
                                }
                                if (action != "up" && result == KeyboardEngine.Result.ACCEPTED && config.hapticFeedback) vibrate()
                            }
                            "gesture" -> {
                                val binding = args.getString("binding")
                                val count = args.optInt("count", 1)
                                require(count in 1..16)
                                val enabled = binding in setOf("pinchOut", "pinchIn") && config.pinchEnabled
                                val keys = TouchpadAction.keys(config.actions()[binding] ?: "")
                                if (enabled && keys.isNotEmpty() && connection.engine.heldMouseButtons and 1 == 0) {
                                    val mappings = keys.indices.map { "touchpad:$controlId:action:$binding:$it" }
                                    val steps = if (KeyCatalog.isWheel(KeyCatalog.usages.getValue(keys.last()))) count else 1
                                    val pulse = connection.engine.beginActionPulse(token, mappings, steps)
                                    result = pulse.result
                                    if (pulse.pointers.isNotEmpty()) backHandler.postDelayed({
                                        pulse.pointers.reversed().forEach { pointer -> connection.engine.up(token, pointer) }
                                    }, 60)
                                }
                            }
                            else -> error("未知触控板操作")
                        }
                    }
                    replyOk(replyProxy, id, JSONObject().put("result", result.name).put("mouseButtons", connection.engine.mouseButtons))
                }
                "sliderBegin" -> {
                    val args = requireNotNull(payload)
                    val token = args.getLong("sessionId")
                    val controlId = args.getString("controlId")
                    val pointer = args.getInt("pointerId")
                    val result = sliderResult()
                    if (!connection.engine.connected) result.put("result", "DISCONNECTED")
                    else if (token == connection.engine.session && pointer >= 0 && controlId !in sliderTouches &&
                        controllerLayout?.buttons?.any { it.id == controlId && it.kind == "relative_slider" } == true) {
                        sliderTouches[controlId] = SliderTouch(token, pointer)
                        result.put("result", "ACCEPTED")
                    }
                    replyOk(replyProxy, id, result)
                }
                "sliderStep" -> {
                    val args = requireNotNull(payload)
                    val result = sliderResult()
                    val controlId = args.getString("controlId")
                    val token = args.getLong("sessionId")
                    val touch = sliderTouches[controlId]
                    val count = args.getDouble("count")
                    require(count.isFinite() && count >= 1)
                    val action = args.getString("action")
                    require(action in setOf("positive", "negative", "center"))
                    if (!connection.engine.connected) result.put("result", "DISCONNECTED")
                    else if (touch != null && touch.token == token && token == connection.engine.session && touch.pointer == args.getInt("pointerId")) {
                        val config = controllerLayout?.buttons?.first { it.id == controlId }?.slider
                        val key = when (action) {
                            "positive" -> config?.positive
                            "negative" -> config?.negative
                            else -> config?.center
                        }.orEmpty()
                        val now = SystemClock.uptimeMillis()
                        val usage = KeyCatalog.usages[key]
                        if (usage != null && KeyCatalog.isWheel(usage)) {
                            val steps = count.coerceAtMost(24.0).toInt()
                            val accepted = connection.engine.wheelSteps(token, "slider:$controlId:$action", steps)
                            result.put("result", accepted.name).put("label", KeyCatalog.displayLabel(key))
                            if (accepted == KeyboardEngine.Result.ACCEPTED) {
                                result.put("accepted", steps)
                                if (config?.haptic == true) vibrate()
                            }
                        } else if (usage != null && usage !in connection.engine.pressedUsages && now - (lastSliderTrigger[controlId] ?: -100L) >= 100) {
                            val pulse = connection.engine.beginPulse(token, "slider:$controlId:$action")
                            result.put("result", pulse.result.name).put("label", KeyCatalog.displayLabel(key))
                            pulse.pointer?.let { pointer ->
                                lastSliderTrigger[controlId] = now
                                touch.pulses.add(pointer)
                                pendingSliderTouches.add(touch)
                                result.put("accepted", 1)
                                backHandler.postDelayed({
                                    if (touch.pulses.remove(pointer)) connection.engine.up(token, pointer)
                                    if (touch.pulses.isEmpty()) pendingSliderTouches.remove(touch)
                                }, 60)
                                if (config?.haptic == true) vibrate()
                            }
                        }
                    }
                    replyOk(replyProxy, id, result)
                }
                "sliderEnd" -> {
                    val args = requireNotNull(payload)
                    val controlId = args.getString("controlId")
                    val touch = sliderTouches[controlId]
                    val result = sliderResult()
                    if (touch != null && touch.token == args.getLong("sessionId") && touch.pointer == args.getInt("pointerId")) {
                        sliderTouches.remove(controlId)
                        // A normal lift ends recognition, while its emitted tap completes at 60 ms.
                        if (args.optBoolean("cancelled", false)) releaseSliderTouch(touch)
                        result.put("result", "ACCEPTED")
                    }
                    replyOk(replyProxy, id, result)
                }
                "closeController" -> {
                    dockPaused = false
                    cancelSliderTouches()
                    controlling = false
                    inputSuspended = false
                    controllerLayout = null
                    connection.engine.closeSession()
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    applyImmersive(false)
                    replyOk(replyProxy, id, JSONObject())
                }
                "editorLoad" -> {
                    dockPaused = true
                    if (!editing) {
                        cancelSliderTouches()
                        controlling = false
                        inputSuspended = false
                        connection.engine.closeSession()
                        editing = true
                        editorLayoutName = layouts.selected
                        editorBaseline = layouts.current
                        drafts = layouts.current.mapValues { LayoutEditorState(it.value) }
                        editorHistory.clear()
                        dragSnapshot = null
                        dragOrientation = null
                    }
                    val state = drafts.getValue(orientation())
                    replyOk(replyProxy, id, JSONObject().put("orientation", orientation()).put("layoutName", editorLayoutName?.let { layouts.nameOf(it) })
                        .put("buttons", buttonsJson(state.layout)).put("canUndo", editorHistory.isNotEmpty()).put("dirty", editorDirty()))
                }
                "setEditorPreview" -> {
                    require(editing) { "请先进入布局编辑" }
                    val enabled = payload?.getBoolean("enabled") ?: false
                    editorPreviewing = enabled
                    applyImmersive(enabled)
                    replyOk(replyProxy, id, JSONObject())
                }
                "editorDirty" -> replyOk(replyProxy, id, JSONObject().put("dirty", editorDirty()).put("canUndo", editorHistory.isNotEmpty()))
                "editorBeginDrag" -> {
                    val keyId = payload?.optString("id", "") ?: ""
                    val direction = payload!!.getString("orientation")
                    val before = editorSnapshot()
                    val ok = dragSnapshot == null && drafts.getValue(direction).beginDrag(keyId)
                    if (ok) { dragSnapshot = before; dragOrientation = direction }
                    replyOk(replyProxy, id, JSONObject().put("ok", ok))
                }
                "editorMoveBy" -> {
                    val dx = payload?.optDouble("dx", 0.0)?.toFloat() ?: 0f
                    val dy = payload?.optDouble("dy", 0.0)?.toFloat() ?: 0f
                    val snap = payload?.optBoolean("snap", false) ?: false
                    val state = drafts.getValue(payload!!.getString("orientation"))
                    state.moveBy(dx, dy, snap)
                    replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)))
                }
                "editorFinishDrag" -> {
                    val commit = payload?.optBoolean("commit", true) ?: true
                    val direction = payload!!.getString("orientation")
                    finishEditorDrag(commit)
                    val state = drafts.getValue(direction)
                    replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)).put("canUndo", editorHistory.isNotEmpty()))
                }
                "editorSave" -> {
                    require(dragSnapshot == null) { "请先结束拖动" }
                    val origin = requireNotNull(editorLayoutName) { "编辑会话已结束，请重新进入" }
                    require(layouts.profiles[origin] == editorBaseline) { "原布局已改变，请先取消编辑后重试" }
                    val variants = drafts.mapValues { it.value.layout }
                    val error = PadLayout.validateVariants(variants)
                    if (error != null) replyError(replyProxy, id, error)
                    else if (persist(layouts.copy(profiles = layouts.profiles + (origin to variants)))) { editing = false; editorPreviewing = false; clearEditor(); applyImmersive(false); replyOk(replyProxy, id, JSONObject()) }
                    else replyError(replyProxy, id, "保存失败")
                }
                "editorCancel" -> { editing = false; editorPreviewing = false; clearEditor(); applyImmersive(false); replyOk(replyProxy, id, JSONObject()) }
                "editorResizeBy" -> {
                    val dw = payload?.optDouble("dw", 0.0)?.toFloat() ?: 0f
                    val dh = payload?.optDouble("dh", 0.0)?.toFloat() ?: 0f
                    val minW = payload?.optDouble("minW", 0.03)?.toFloat() ?: 0.03f
                    val minH = payload?.optDouble("minH", 0.03)?.toFloat() ?: 0.03f
                    val state = drafts.getValue(payload!!.getString("orientation"))
                    state.resizeBy(dw, dh, minW, minH)
                    replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)))
                }
                "editorStep" -> {
                    val args = requireNotNull(payload)
                    val state = drafts.getValue(args.getString("orientation"))
                    val dx = args.getInt("x")
                    val dy = args.getInt("y")
                    require(dx in -1..1 && dy in -1..1 && (dx == 0) != (dy == 0))
                    val keyId = args.getString("id")
                    val size = args.getBoolean("size")
                    val minW = args.getDouble("minW").toFloat()
                    val minH = args.getDouble("minH").toFloat()
                    require(minW.isFinite() && minW > 0 && minH.isFinite() && minH > 0)
                    val before = editorSnapshot()
                    require(dragSnapshot == null && state.beginDrag(keyId)) { "请先结束拖动并选中按键" }
                    if (size) state.resizeBy(dx * .01f, dy * .01f, minW, minH)
                    else state.moveBy(dx * .01f, dy * .01f, snap = false)
                    state.finishDrag(true)
                    rememberEditor(before)
                    replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)))
                }
                "editorUndo" -> {
                    finishEditorDrag(false)
                    if (editorHistory.isNotEmpty()) restoreEditor(editorHistory.removeLast())
                    val state = drafts.getValue(orientation())
                    replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)).put("canUndo", editorHistory.isNotEmpty()))
                }
                "editorReset" -> {
                    resetEditor()
                    val state = drafts.getValue(orientation())
                    replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)).put("canUndo", editorHistory.isNotEmpty()))
                }
                "editorSetAction" -> {
                    require(editing) { "请先进入编辑器" }
                    val args = requireNotNull(payload); val kind = args.getString("kind")
                    require(kind in setOf("chord", "macro"))
                    val steps = LayoutRepository.decodeActions(args.getJSONArray("actions"))
                    val label = args.getString("label").trim()
                    val requested = args.optString("id", "")
                    val controlId = if (requested.isEmpty()) "action_" + java.util.UUID.randomUUID().toString().take(20) else requested
                    require(requested.isEmpty() || drafts.values.all { it.layout.buttons.any { b -> b.id == controlId && b.kind in setOf("chord", "macro") } }) { "动作按键不存在" }
                    val next = editorSnapshot().mapValues { (direction, layout) ->
                        val prior = layout.buttons.firstOrNull { it.id == controlId }
                        val spot = freeSpot(layout, .24f, .18f)
                        val replacement = (prior ?: PadKey(controlId, label, "", spot.first, spot.second, .24f, .18f)).copy(kind = kind, actions = steps, label = label)
                        layout.copy(buttons = if (prior == null) layout.buttons + replacement else layout.buttons.map { if (it.id == controlId) replacement else it })
                    }
                    next.values.forEach { layout -> require(layout.validate() == null) { layout.validate() ?: "动作按键无效" } }
                    changeEditor { restoreEditor(next); true }
                    replyOk(replyProxy, id, editorReply().put("selectedId", controlId))
                }
                "editorAddKey" -> {
                    val keyName = payload?.optString("key", "") ?: ""
                    if (KeyCatalog.usages[keyName] == null) replyError(replyProxy, id, "未知按键：$keyName")
                    else {
                        val state = drafts.getValue(orientation())
                        val w = 0.24f; val h = 0.18f
                        val keyId = uniqueId(state.layout, keyName)
                        val (x, y) = freeSpot(state.layout, w, h)
                        if (changeEditor { state.addKey(PadKey(keyId, KeyCatalog.displayLabel(keyName), keyName, x, y, w, h)) }) {
                            replyOk(replyProxy, id, editorReply())
                        } else replyError(replyProxy, id, "添加失败")
                    }
                }
                "editorAddGesture" -> {
                    require(dragSnapshot == null) { "请先结束拖动" }
                    var number = 1
                    val used = drafts.values.flatMap { it.layout.buttons }.map { it.id }.toSet()
                    while ("gesture_$number" in used) number++
                    val keyId = "gesture_$number"
                    val additions = drafts.mapValues { (direction, state) ->
                        val width = if (direction == "portrait") .30f else .26f
                        val height = if (direction == "portrait") .25f else .35f
                        val spot = freeSpot(state.layout, width, height)
                        PadKey(keyId, "手势区 $number", "", spot.first, spot.second, width, height, kind = "gesture")
                    }
                    changeEditor {
                        additions.forEach { (direction, region) -> drafts.getValue(direction).addKey(region) }
                        true
                    }
                    replyOk(replyProxy, id, editorReply().put("selectedId", keyId))
                }
                "editorAddTouchpad", "editorCopyTouchpad" -> {
                    require(dragSnapshot == null) { "请先结束拖动" }
                    val sourceId = payload?.optString("id", "") ?: ""
                    var number = 1
                    val used = drafts.values.flatMap { it.layout.buttons }.map { it.id }.toSet()
                    while ("touchpad_$number" in used) number++
                    val controlId = "touchpad_$number"
                    val additions = drafts.mapValues { (direction, state) ->
                        val source = if (type == "editorCopyTouchpad") requireNotNull(state.layout.buttons.firstOrNull { it.id == sourceId && it.kind == "touchpad" }) else null
                        val width = source?.width ?: if (direction == "portrait") .85f else .60f
                        val height = source?.height ?: .70f
                        val (x, y) = freeSpot(state.layout, width, height)
                        source?.copy(id = controlId, x = x, y = y) ?: PadKey(controlId, "鼠标触控板", "", x, y, width, height,
                            kind = "touchpad", touchpad = TouchpadConfig())
                    }
                    changeEditor { additions.forEach { (direction, pad) -> drafts.getValue(direction).addKey(pad) }; true }
                    replyOk(replyProxy, id, editorReply().put("selectedId", controlId))
                }
                "editorSetTouchpad" -> {
                    require(dragSnapshot == null) { "请先结束拖动" }
                    val args = requireNotNull(payload)
                    val controlId = args.getString("id")
                    val current = requireNotNull(drafts.getValue(orientation()).layout.buttons
                        .firstOrNull { it.id == controlId && it.kind == "touchpad" }?.touchpad)
                    val merged = LayoutRepository.touchpadJson(current)
                    val changes = args.getJSONObject("config")
                    changes.keys().forEach { name -> merged.put(name, changes.get(name)) }
                    val config = LayoutRepository.decodeTouchpad(merged)
                    require(config.validate() == null) { config.validate() ?: "触控板配置无效" }
                    require(drafts.values.all { state -> state.layout.buttons.any { it.id == controlId && it.kind == "touchpad" } })
                    changeEditor {
                        restoreEditor(editorSnapshot().mapValues { (_, layout) ->
                            layout.copy(buttons = layout.buttons.map { if (it.id == controlId) it.copy(touchpad = config) else it })
                        }); true
                    }
                    replyOk(replyProxy, id, editorReply())
                }
                "editorAddSlider" -> {
                    require(dragSnapshot == null) { "请先结束拖动" }
                    val preset = payload?.optString("preset", "volume") ?: "volume"
                    val config = when (preset) {
                        "volume" -> RelativeSliderConfig("VOLUME_UP", "VOLUME_DOWN", "MUTE", icon = "volume")
                        "scroll" -> RelativeSliderConfig("WHEEL_UP", "WHEEL_DOWN", icon = "scroll")
                        "seek" -> RelativeSliderConfig("ARROW_RIGHT", "ARROW_LEFT", "SPACE", icon = "seek", axis = "horizontal")
                        "choice" -> RelativeSliderConfig("ARROW_RIGHT", "ARROW_LEFT", "ENTER", icon = "choice", axis = "horizontal")
                        "zoom" -> RelativeSliderConfig(icon = "zoom")
                        "custom" -> RelativeSliderConfig()
                        else -> error("未知滑条预设")
                    }
                    var number = 1
                    val used = drafts.values.flatMap { it.layout.buttons }.map { it.id }.toSet()
                    while ("slider_$number" in used) number++
                    val controlId = "slider_$number"
                    val additions = drafts.mapValues { (_, state) ->
                        val width = if (config.axis == "vertical") .18f else .60f
                        val height = if (config.axis == "vertical") .60f else .18f
                        val (x, y) = freeSpot(state.layout, width, height)
                        val label = mapOf("volume" to "音量", "scroll" to "文档滚动", "seek" to "视频进度",
                            "choice" to "选项切换", "zoom" to "图片缩放", "custom" to "相对滑条").getValue(preset)
                        PadKey(controlId, label, "", x, y, width, height, kind = "relative_slider", slider = config)
                    }
                    changeEditor {
                        additions.forEach { (direction, slider) -> drafts.getValue(direction).addKey(slider) }
                        true
                    }
                    replyOk(replyProxy, id, editorReply().put("selectedId", controlId))
                }
                "editorSetSlider" -> {
                    val args = requireNotNull(payload)
                    val controlId = args.getString("id")
                    require(drafts.values.all { state -> state.layout.buttons.any { it.id == controlId && it.kind == "relative_slider" } })
                    val current = drafts.getValue(orientation()).layout.buttons.first { it.id == controlId }.slider!!
                    val changed = current.copy(
                        positive = args.optString("positive", current.positive),
                        negative = args.optString("negative", current.negative),
                        center = args.optString("center", current.center),
                        step = args.optDouble("step", current.step.toDouble()).toFloat(),
                        invert = args.optBoolean("invert", current.invert),
                        haptic = args.optBoolean("haptic", current.haptic),
                        icon = args.optString("icon", current.icon),
                        axis = args.optString("axis", current.axis))
                    require(changed.validate() == null) { changed.validate() ?: "滑条配置无效" }
                    changeEditor {
                        restoreEditor(editorSnapshot().mapValues { (direction, layout) ->
                            layout.copy(buttons = layout.buttons.map { button ->
                                if (button.id != controlId) button
                                else button.copy(slider = changed.copy(axis = if (direction == orientation()) changed.axis else button.slider!!.axis))
                            })
                        })
                        true
                    }
                    replyOk(replyProxy, id, editorReply())
                }
                "editorSetGesture" -> {
                    val args = requireNotNull(payload)
                    val keyId = args.getString("id")
                    val direction = args.getString("direction")
                    val key = args.getString("key")
                    require(direction in setOf("up", "down", "left", "right"))
                    require(key.isEmpty() || key in KeyCatalog.usages)
                    require(drafts.values.all { state -> state.layout.buttons.any { it.id == keyId && it.kind == "gesture" } })
                    changeEditor {
                        val updated = editorSnapshot().mapValues { (_, layout) ->
                            layout.copy(buttons = layout.buttons.map { button ->
                                if (button.id != keyId) button else button.copy(
                                    gestures = if (key.isEmpty()) button.gestures - direction else button.gestures + (direction to key))
                            })
                        }
                        restoreEditor(updated)
                        true
                    }
                    replyOk(replyProxy, id, editorReply())
                }
                "editorRemove" -> {
                    val keyId = payload?.optString("id", "") ?: ""
                    val state = drafts.getValue(orientation())
                    val region = state.layout.buttons.firstOrNull { it.id == keyId && it.kind != "key" }
                    val changed = changeEditor {
                        if (region == null) state.removeKey(keyId)
                        else {
                            drafts.values.forEach { it.removeKey(keyId) }
                            true
                        }
                    }
                    if (changed) {
                        replyOk(replyProxy, id, editorReply())
                    } else replyError(replyProxy, id, "未找到要删除的按键或手势区")
                }
                "editorSetKey" -> {
                    val keyId = payload?.optString("id", "") ?: ""
                    val keyName = payload?.optString("key", "") ?: ""
                    val state = drafts.getValue(orientation())
                    if (changeEditor {
                        val old = state.layout.buttons.firstOrNull { it.id == keyId }
                        val automatic = old != null && old.label == KeyCatalog.displayLabel(old.key)
                        val changed = state.setKeyValue(keyId, keyName)
                        if (changed && automatic) state.setLabel(keyId, KeyCatalog.displayLabel(keyName))
                        changed
                    }) {
                        replyOk(replyProxy, id, editorReply())
                    } else replyError(replyProxy, id, "修改映射失败")
                }
                "editorSetLabel" -> {
                    val keyId = payload?.optString("id", "") ?: ""
                    val label = payload?.optString("label", "") ?: ""
                    val state = drafts.getValue(orientation())
                    if (changeEditor {
                        val changed = state.setLabel(keyId, label)
                        if (changed && state.layout.buttons.any { it.id == keyId && it.kind != "key" })
                            drafts.values.forEach { it.setLabel(keyId, label) }
                        changed
                    }) replyOk(replyProxy, id, editorReply())
                    else replyError(replyProxy, id, "修改文字失败，请输入 1–24 个字符")
                }
                "editorSetStyle" -> {
                    val keyId = payload?.optString("id", "") ?: ""
                    val color = payload?.optString("color", "#223a49") ?: "#223a49"
                    val corner = payload?.optDouble("corner", 0.2)?.toFloat() ?: 0.2f
                    val opacity = payload?.optDouble("opacity", 1.0)?.toFloat() ?: 1f
                    val state = drafts.getValue(orientation())
                    require(payload?.has("customColor") != true || payload.get("customColor") is Boolean)
                    val customColor = if (payload?.has("customColor") == true) payload.getBoolean("customColor") else null
                    if (changeEditor { state.setStyle(keyId, color, corner, opacity, customColor) }) {
                        replyOk(replyProxy, id, editorReply())
                    } else replyError(replyProxy, id, "修改外观失败")
                }
                "listKeys" -> {
                    val keys = JSONArray()
                    KeyCatalog.usages.keys.sorted().forEach { name ->
                        keys.put(JSONObject().put("name", name).put("label", KeyCatalog.displayLabel(name)))
                    }
                    replyOk(replyProxy, id, JSONObject().put("keys", keys))
                }
                "listTemplates" -> {
                    val items = JSONArray()
                    templateRepository.load().forEach { items.put(JSONObject().put("id", it.id).put("name", it.name)) }
                    replyOk(replyProxy, id, JSONObject().put("items", items))
                }
                "saveTemplate", "renameTemplate", "deleteTemplate" -> {
                    require(!editing && !controlling) { "请先结束编辑或控制" }
                    val args = requireNotNull(payload)
                    val items = templateRepository.load()
                    val target = args.optString("templateId", "")
                    val next = when (type) {
                        "saveTemplate" -> items + templateRepository.snapshot(args.getString("name").trim(), layouts.current)
                        "renameTemplate" -> { require(items.any { it.id == target }) { "模板不存在" }; items.map { if (it.id == target) it.copy(name = args.getString("name").trim()) else it } }
                        else -> { require(items.any { it.id == target }) { "模板不存在" }; items.filterNot { it.id == target } }
                    }
                    templateRepository.save(next)
                    replyOk(replyProxy, id, JSONObject())
                }
                "listLayouts" -> {
                    replyOk(replyProxy, id, JSONObject().put("selected", layouts.selected).put("items", layoutItems(orientation())))
                }
                "selectLayout" -> {
                    require(!editing && !controlling) { "请先结束当前编辑或控制" }
                    val target = payload?.optString("layoutId", "") ?: ""
                    require(target in layouts.profiles) { "布局不存在" }
                    require(persist(layouts.copy(selected = target))) { "切换失败" }
                    replyOk(replyProxy, id, JSONObject())
                }
                "createLayout", "copyLayout" -> {
                    require(!editing && !controlling) { "请先结束当前编辑或控制" }
                    val name = payload?.optString("name", "")?.trim() ?: ""
                    val variants = if (type == "copyLayout") layouts.current else if (payload?.has("templateId") == true) templateRepository.load().firstOrNull { it.id == payload.getString("templateId") }?.variants ?: error("模板不存在")
                        else templateVariants(payload?.optString("template", "方向键") ?: "方向键")
                    require(persist(layouts.add(name, variants))) { "创建失败" }
                    replyOk(replyProxy, id, JSONObject())
                }
                "renameLayout" -> {
                    require(!editing && !controlling) { "请先结束当前编辑或控制" }
                    require(payload?.optString("layoutId", layouts.selected) == layouts.selected) { "当前布局已改变，请重新确认名称" }
                    val name = payload?.optString("name", "")?.trim() ?: ""
                    require(name.isNotBlank() && name.length <= 40) { "请输入 1-40 个字符的名称" }
                    require(persist(layouts.copy(names = layouts.names + (layouts.selected to name)))) { "重命名失败" }
                    replyOk(replyProxy, id, JSONObject())
                }
                "deleteLayout" -> {
                    require(!editing && !controlling) { "请先结束当前编辑或控制" }
                    require(payload?.optString("layoutId", "") == layouts.selected) { "当前布局已改变，请重新确认删除" }
                    require(layouts.profiles.size > 1) { "至少保留一个布局" }
                    val profiles = layouts.profiles - layouts.selected
                    require(persist(layouts.copy(selected = profiles.keys.first(), profiles = profiles, names = layouts.names - layouts.selected))) { "删除失败" }
                    replyOk(replyProxy, id, JSONObject())
                }
                "exportLayouts" -> {
                    if (fileAction != null) replyError(replyProxy, id, "请先完成文件选择")
                    else try {
                        fileAction = FileAction(id, replyProxy)
                        startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("application/json").putExtra(Intent.EXTRA_TITLE, "KeyPad-layouts.json"), 30)
                    } catch (e: Exception) { fileAction = null; replyError(replyProxy, id, "无法打开文件选择器：${e.message}") }
                }
                "cancelImportLayouts" -> {
                    if (pendingImport?.first == payload?.optString("token")) pendingImport = null
                    replyOk(replyProxy, id, JSONObject())
                }
                "confirmImportLayouts" -> {
                    val (token, plan) = requireNotNull(pendingImport) { "请重新选择要导入的文件" }
                    require(token == payload?.optString("token") && !editing && !controlling && layouts == plan.before) {
                        "布局已变化，请重新选择文件"
                    }
                    require(persist(plan.after)) { "无法保存导入的布局" }
                    pendingImport = null
                    replyOk(replyProxy, id, JSONObject().put("count", plan.count))
                }
                "importLayouts" -> {
                    pendingImport = null
                    if (editing || controlling) replyError(replyProxy, id, "请先结束当前编辑或控制")
                    else if (fileAction != null) replyError(replyProxy, id, "请先完成文件选择")
                    else try {
                        fileAction = FileAction(id, replyProxy)
                        startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("*/*"), 31)
                    } catch (e: Exception) { fileAction = null; replyError(replyProxy, id, "无法打开文件选择器：${e.message}") }
                }
                else -> replyError(replyProxy, id, "未知请求类型：$type")
            }
        } catch (e: Exception) {
            try {
                val error = JSONObject().put("ok", false).put("error", e.message ?: "操作失败")
                requestId?.let { error.put("id", it) }
                replyProxy.postMessage(error.toString())
            }
            catch (_: Exception) {}
        }
    }

    private fun editorSnapshot() = drafts.mapValues { it.value.layout }

    private fun restoreEditor(snapshot: Map<String, PadLayout>) {
        drafts = snapshot.mapValues { LayoutEditorState(it.value) }
    }

    private fun rememberEditor(before: Map<String, PadLayout>) {
        if (before == editorSnapshot()) return
        if (editorHistory.size == 50) editorHistory.removeFirst()
        editorHistory.addLast(before)
    }

    private fun changeEditor(change: () -> Boolean): Boolean {
        require(editing && dragSnapshot == null) { "请先结束拖动" }
        val before = editorSnapshot()
        return try {
            change().also { rememberEditor(before) }
        } catch (error: Exception) {
            restoreEditor(before)
            throw error
        }
    }

    private fun finishEditorDrag(commit: Boolean) {
        val before = dragSnapshot ?: return
        dragOrientation?.let { drafts.getValue(it).finishDrag(commit) }
        if (commit) rememberEditor(before) else restoreEditor(before)
        dragSnapshot = null
        dragOrientation = null
    }

    private fun clearEditor() {
        drafts = emptyMap()
        editorLayoutName = null
        editorBaseline = null
        editorHistory.clear()
        dragSnapshot = null
        dragOrientation = null
    }

    private fun editorReply() = JSONObject().put("buttons", buttonsJson(drafts.getValue(orientation()).layout))
        .put("canUndo", editorHistory.isNotEmpty())

    private fun resetEditor() {
        finishEditorDrag(false)
        changeEditor {
            val direction = orientation()
            val baseline = requireNotNull(editorBaseline).getValue(direction)
            val gestures = baseline.buttons.filter { it.kind != "key" }
            restoreEditor(editorSnapshot().mapValues { (other, current) ->
                if (other == direction) baseline else {
                    val ordinary = current.buttons.filter { it.kind == "key" }
                    val regions = gestures.map { original ->
                        val shape = current.buttons.firstOrNull { it.id == original.id && it.kind == original.kind }
                            ?: requireNotNull(editorBaseline).getValue(other).buttons.first { it.id == original.id }
                        shape.copy(label = original.label, gestures = original.gestures,
                            slider = original.slider?.copy(axis = shape.slider?.axis ?: "vertical"), touchpad = original.touchpad, actions = original.actions)
                    }
                    current.copy(buttons = ordinary + regions)
                }
            })
            true
        }
    }

    private fun templateVariants(name: String): Map<String, PadLayout> = when (name) {
        "WASD" -> listOf("portrait", "landscape").associateWith { PadLayout.wasd(it) }
        "阅读" -> listOf("portrait", "landscape").associateWith { PadLayout.reading(it) }
        "鼠标触控板" -> listOf("portrait", "landscape").associateWith { PadLayout.mouse(it) }
        "触控板＋常用按键" -> listOf("portrait", "landscape").associateWith { PadLayout.touchpad(it) }
        "触控板＋音量" -> listOf("portrait", "landscape").associateWith { PadLayout.touchpad(it, withVolume = true) }
        "空白" -> listOf("portrait", "landscape").associateWith { PadLayout.empty(it) }
        else -> LayoutRepository.defaults()
    }

    private fun persist(next: LayoutCollection): Boolean = try {
        layoutRepository.save(next)
        val changedSelection = layouts.selected != next.selected
        layouts = next
        controlHistory.use(next.selected)
        controlHistory.reconcile(next.profiles.keys)
        if (changedSelection) {
            prefs.edit().putString("quick.last", next.selected).putString("quick.from", controlHistory.previous).apply()
        }
        true
    } catch (e: Exception) {
        toast("保存失败：${e.message}")
        false
    }

    private fun updateStatus() {
        if (!connection.engine.connected) cancelSliderTouches()
        // Clear pressed visuals as soon as the active connection changes. The normal
        // status poll also covers updates while the WebView is paused or loading.
        if (resumed && controlling) webView?.evaluateJavascript("window.KeyPadNavigation?.onConnectionChanged?.()", null)
        maybeAutoReconnect()
        if (connection.state == ConnectionManager.State.CONNECTED) {
            if (discoveryUntil != 0L) {
                discoveryUntil = 0L
                stopPairing()
            }
            val addr = connection.connectedAddress
            if (addr.isNotEmpty()) prefs.edit().putString("lastDevice", addr).apply()
        }
    }

    private fun maybeAutoReconnect() {
        if (!autoReconnectPending || !resumed) return
        if (connection.state != ConnectionManager.State.READY) return
        autoReconnectPending = false
        val addr = prefs.getString("lastDevice", null) ?: return
        val device = connection.pairedDevices().firstOrNull { it.address == addr }
        if (device != null) connection.connect(device)
        else prefs.edit().remove("lastDevice").apply()
    }

    private fun enable() {
        if (Build.VERSION.SDK_INT >= 31 && !connection.hasPermission()) {
            requestPermissions(arrayOf(Manifest.permission.BLUETOOTH_CONNECT), 10)
        } else connection.start()
    }

    private fun discoverable() {
        if (!connection.hasPermission()) { enable(); return }
        if (Build.VERSION.SDK_INT >= 31 && checkSelfPermission(Manifest.permission.BLUETOOTH_ADVERTISE) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.BLUETOOTH_ADVERTISE), 11); return
        }
        connection.start()
        if (connection.state != ConnectionManager.State.READY && connection.state != ConnectionManager.State.CONNECTED) {
            toast("请先打开手机蓝牙，等待蓝牙键盘就绪"); return
        }
        val ready = object : ResultReceiver(Handler(Looper.getMainLooper())) {
            override fun onReceiveResult(resultCode: Int, resultData: Bundle?) {
                if (!resumed || isFinishing || isDestroyed) { stopPairing(); return }
                if (resultCode != 1) { toast("无法保持配对服务，请重试并查看日志"); return }
                @Suppress("DEPRECATION")
                try {
                    startActivityForResult(Intent(BluetoothAdapter.ACTION_REQUEST_DISCOVERABLE)
                        .putExtra(BluetoothAdapter.EXTRA_DISCOVERABLE_DURATION, 120), 20)
                } catch (_: RuntimeException) { stopPairing(); toast("无法打开系统可发现请求") }
            }
        }
        try { startForegroundService(Intent(this, PairingService::class.java).putExtra("ready", ready)) }
        catch (_: RuntimeException) { toast("系统拒绝配对服务，请保持 App 前台并重试") }
    }

    private fun stopPairing() { stopService(Intent(this, PairingService::class.java)) }

    private fun readImportText(uri: android.net.Uri): String {
        val reader = contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)
            ?: error("无法读取所选文件")
        return reader.use { source ->
            val text = StringBuilder()
            val block = CharArray(8192)
            while (true) {
                val count = source.read(block)
                if (count < 0) break
                require(text.length + count < LayoutRepository.MAX_COLLECTION_CHARS) { "布局文件过大" }
                text.append(block, 0, count)
            }
            text.toString()
        }
    }

    private fun prepareImport(uri: android.net.Uri): JSONObject {
        var skipped = 0
        val imported = LayoutRepository.decodeCollection(readImportText(uri)) { skipped++ }
        val plan = layouts.planImport(imported, skipped)
        val token = java.util.UUID.randomUUID().toString()
        pendingImport = token to plan
        val renamed = JSONArray()
        plan.renamed.forEach { (from, to) -> renamed.put(JSONObject().put("from", from).put("to", to)) }
        return JSONObject().put("count", plan.count).put("token", token).put("renamed", renamed)
            .put("skipped", plan.skipped).put("selectedName", plan.after.nameOf(plan.after.selected))
    }

    @Deprecated("Platform activity result")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 30 || requestCode == 31) {
            val action = fileAction ?: return
            fileAction = null
            if (resultCode != RESULT_OK || data?.data == null) {
                replyError(action.reply, action.id, "已取消文件选择")
                return
            }
            try {
                val uri = requireNotNull(data.data)
                if (requestCode == 30) {
                    val content = LayoutRepository.encodeCollection(layouts)
                    val stream = contentResolver.openOutputStream(uri, "wt") ?: error("无法写入所选文件")
                    stream.use { it.write(content.toByteArray(Charsets.UTF_8)) }
                    replyOk(action.reply, action.id, JSONObject().put("name", "KeyPad-layouts.json"))
                } else {
                    require(!editing) { "请先结束当前布局编辑" }
                    replyOk(action.reply, action.id, prepareImport(uri))
                }
            } catch (e: Exception) {
                replyError(action.reply, action.id, (if (requestCode == 30) "导出失败：" else "导入失败：") +
                    (e.message ?: "文件无效"))
            }
            return
        }
        if (requestCode == 20) {
            if (resultCode <= 0 || connection.engine.connected) {
                discoveryUntil = 0L
                stopPairing()
            } else discoveryUntil = SystemClock.elapsedRealtime() + resultCode * 1000L
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode !in 10..11 || Build.VERSION.SDK_INT < 31) return
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
            deniedPermission = null
            if (requestCode == 11) discoverable() else connection.start()
        } else {
            deniedPermission = if (requestCode == 11) Manifest.permission.BLUETOOTH_ADVERTISE else Manifest.permission.BLUETOOTH_CONNECT
            toast("未获得附近设备权限，可以重试或前往系统设置授权")
        }
    }

    private fun orientation() = if (resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE) "landscape" else "portrait"

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        cancelSliderTouches()
        // WebView 的 JS 通过 resize 事件处理横竖屏切换。
        if (controlling || editorPreviewing) applyImmersive(true)
        webView?.requestApplyInsets()
    }

    private fun uniqueId(layout: PadLayout, name: String): String {
        val base = name.lowercase().replace(Regex("[^a-z0-9]"), "_").ifEmpty { "key" }
        var id = base
        var n = 2
        while (layout.buttons.any { it.id == id }) { id = "$base$n"; n++ }
        return id
    }

    private fun freeSpot(layout: PadLayout, w: Float, h: Float): Pair<Float, Float> {
        return availableSpot(layout, w, h) ?: (.02f to .02f)
    }

    private fun availableSpot(layout: PadLayout, w: Float, h: Float): Pair<Float, Float>? {
        var y = 0.02f
        while (y + h <= 1f) {
            var x = 0.02f
            while (x + w <= 1f) {
                val overlaps = layout.buttons.any { b ->
                    x < b.x + b.width && x + w > b.x && y < b.y + b.height && y + h > b.y
                }
                if (!overlaps) return x to y
                x += 0.02f
            }
            y += 0.02f
        }
        return null
    }

    private fun toast(message: String) = Toast.makeText(this, message, Toast.LENGTH_LONG).show()

    @Suppress("DEPRECATION")
    private fun applyImmersive(immersive: Boolean) {
        updateHandleExclusion()
        val decor = window.decorView
        val darkBars = prefs.getBoolean("appearance.enabled", true) &&
            prefs.getString("appearance.themeId", "cream") == "graphite"
        run {
            val color = if (prefs.getBoolean("appearance.enabled", true)) {
                val theme = prefs.getString("appearance.themeId", "cream")?.takeIf {
                    it in setOf("cream", "candy", "forest", "ocean", "lavender", "graphite")
                } ?: "cream"
                runCatching {
                    val themes = JSONObject(assets.open("web/soft-hardware-themes.json").bufferedReader().use { it.readText() })
                    Color.parseColor(themes.getJSONObject("themes").getJSONObject(theme).getString("background"))
                }.getOrDefault(Color.rgb(248, 243, 233))
            } else Color.rgb(248, 243, 233)
            // The WebView paints the background behind both system bars and landscape cutouts.
            window.statusBarColor = if (Build.VERSION.SDK_INT >= 30) Color.TRANSPARENT else color
            window.navigationBarColor = if (Build.VERSION.SDK_INT >= 30) Color.TRANSPARENT else color
            if (Build.VERSION.SDK_INT >= 29) {
                window.isNavigationBarContrastEnforced = false
                window.isStatusBarContrastEnforced = false
            }
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
            window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS or WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION)
        }
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
            decor.windowInsetsController?.let { controller ->
                val appearance = if (darkBars) 0 else WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                    WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                val mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                    WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                controller.setSystemBarsAppearance(appearance, mask)
                if (immersive) {
                    // Ordinary bars retain the transparent window background when revealed.
                    controller.systemBarsBehavior = WindowInsetsController.BEHAVIOR_DEFAULT
                    controller.hide(WindowInsets.Type.systemBars())
                } else controller.show(WindowInsets.Type.systemBars())
            }
        } else {
            window.decorView.systemUiVisibility = if (immersive)
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            else View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or
                (if (darkBars) 0 else View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR)
        }
        webView?.requestApplyInsets()
    }

    private fun publishCutoutInsets(view: WebView, insets: WindowInsets?) {
        val cutout = insets?.displayCutout
        val edges = if (Build.VERSION.SDK_INT >= 30) {
            val safe = insets?.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            intArrayOf(safe?.top ?: 0, safe?.right ?: 0, safe?.bottom ?: 0, safe?.left ?: 0)
        } else {
            @Suppress("DEPRECATION")
            intArrayOf(
                maxOf(cutout?.safeInsetTop ?: 0, insets?.systemWindowInsetTop ?: 0),
                maxOf(cutout?.safeInsetRight ?: 0, insets?.systemWindowInsetRight ?: 0),
                maxOf(cutout?.safeInsetBottom ?: 0, insets?.systemWindowInsetBottom ?: 0),
                maxOf(cutout?.safeInsetLeft ?: 0, insets?.systemWindowInsetLeft ?: 0)
            )
        }
        val stableEdges = if (Build.VERSION.SDK_INT >= 30) {
            val stable = insets?.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            intArrayOf(stable?.top ?: edges[0], stable?.right ?: edges[1], stable?.bottom ?: edges[2], stable?.left ?: edges[3])
        } else edges
        val density = resources.displayMetrics.density
        val imeBottom = if (Build.VERSION.SDK_INT >= 30) insets?.getInsets(WindowInsets.Type.ime())?.bottom ?: 0 else {
            val visible = android.graphics.Rect()
            view.getWindowVisibleDisplayFrame(visible)
            (window.decorView.height - visible.bottom).coerceAtLeast(0).takeIf { it > 100 * density } ?: 0
        }
        val imeVisible = if (Build.VERSION.SDK_INT >= 30) insets?.isVisible(WindowInsets.Type.ime()) == true else imeBottom > 0
        val alreadyResized = (window.decorView.height - view.height).coerceAtLeast(0)
        val imeCover = if (imeVisible) (imeBottom - alreadyResized).coerceAtLeast(0) / density else 0f
        val top = edges[0] / density
        val right = edges[1] / density
        val bottom = edges[2] / density
        val left = edges[3] / density
        view.evaluateJavascript("""
            (function() {
                const style = document.documentElement.style;
                style.setProperty('--dock-safe-top', '${stableEdges[0] / density}px');
                style.setProperty('--dock-safe-right', '${stableEdges[1] / density}px');
                style.setProperty('--dock-safe-bottom', '${stableEdges[2] / density}px');
                style.setProperty('--dock-safe-left', '${stableEdges[3] / density}px');
                style.setProperty('--native-safe-top', '${top}px');
                style.setProperty('--native-safe-right', '${right}px');
                style.setProperty('--native-safe-bottom', '${bottom}px');
                style.setProperty('--native-safe-left', '${left}px');
                window.KeyPadInsets = {imeCover: $imeCover, imeVisible: $imeVisible, orientation: '${orientation()}'};
                window.dispatchEvent(new Event('keypad-insets'));
            })();
        """.trimIndent(), null)
    }

    private fun vibrate() {
        vibrator?.vibrate(VibrationEffect.createOneShot(20, VibrationEffect.DEFAULT_AMPLITUDE))
    }

    private fun dockPosition(direction: String): JSONObject = runCatching {
        val position = JSONObject(prefs.getString("dock.position.$direction", "{}") ?: "{}")
        val x = position.getDouble("x"); val y = position.getDouble("y")
        require(x.isFinite() && y.isFinite() && x in 0.0..1.0 && y in 0.0..1.0)
        position
    }.getOrElse { JSONObject().put("x", 0.0).put("y", 0.27).put("edge", "left") }

    // Only the 48 x 96 dp handle owns an inward swipe. Back is available
    // along the rest of both edges, including the entire edge in dialogs.
    private fun updateHandleExclusion() {
        if (Build.VERSION.SDK_INT < 29) return
        val view = webView ?: return
        val position = dockPosition(orientation())
        val edge = position.optString("edge")
        if (!controlling || dockPaused || !dockEntryVisible() || edge !in setOf("left", "right")) {
            view.systemGestureExclusionRects = emptyList()
            return
        }
        val width = (48 * resources.displayMetrics.density).toInt()
        val height = width * 2
        val x = if (edge == "left") 0 else view.width - width
        val y = ((view.height - height) * position.getDouble("y")).toInt()
        view.systemGestureExclusionRects = listOf(Rect(x, y, x + width, y + height))
    }

    private fun quickBinding() = prefs.getString("quick.target." + layouts.selected, "auto") ?: "auto"

    private fun quickTarget() = layouts.quickTarget(quickBinding(), controlHistory.previous)

    private fun quickInfo(): JSONObject {
        val target = quickTarget()
        return JSONObject().put("source", layouts.selected).put("sourceName", layouts.nameOf(layouts.selected))
            .put("binding", quickBinding()).put("target", target ?: JSONObject.NULL)
            .put("name", target?.let { layouts.nameOf(it) }.orEmpty())
            .put("tap", prefs.getBoolean("quick.tap", true)).put("hold", prefs.getBoolean("quick.hold", true))
            .put("haptic", prefs.getBoolean("quick.haptic", false))
    }

    // A held layout changes only the active mapping. Release reopens the selected layout.
    private fun quickLayout(mode: String, requested: String?): String {
        require(mode in setOf("tap", "hold", "return"))
        connection.engine.closeSession()
        val target = if (mode == "return") layouts.selected else {
            require(prefs.getBoolean("quick." + mode, true))
            val id = requireNotNull(quickTarget()) { "请在设置中选择快捷目标" }
            require(requested == id) { "快捷目标已更改" }
            require(PadLayout.validateVariants(layouts.profiles.getValue(id)) == null) { "快捷布局不可用" }
            if (mode == "tap") {
                require(persist(layouts.copy(selected = id))) { "切换失败，已保留原布局" }
            }
            id
        }
        if (prefs.getBoolean("quick.haptic", false)) vibrate()
        return target
    }

    private fun dockEntryVisible() = prefs.getBoolean("dockEntryVisible", prefs.getString("controlDockMode", "micro") != "full")

    private fun settingsJson() = JSONObject()
        .put("quick", quickInfo())
        .put("dockHandlePositions", JSONObject().put("portrait", dockPosition("portrait")).put("landscape", dockPosition("landscape")))
        .put("dockEntryVisible", dockEntryVisible())
        .put("dockHapticEnabled", prefs.getBoolean("dockHapticEnabled", false))
        .put("keyVibrate", keyVibrate).put("gestureVibrate", gestureVibrate)
        .put("appearance", JSONObject().put("enabled", prefs.getBoolean("appearance.enabled", true))
            .put("themeId", prefs.getString("appearance.themeId", "cream")?.takeIf {
                it in setOf("cream", "candy", "forest", "ocean", "lavender", "graphite") } ?: "cream")
            .put("animationsEnabled", prefs.getBoolean("appearance.animationsEnabled", true)))
    private fun persistSettings(nextKeyVibrate: Boolean, nextGestureVibrate: Boolean): Boolean {
        val saved = prefs.edit().putBoolean("keyVibrate", nextKeyVibrate)
            .putBoolean("gestureVibrate", nextGestureVibrate).putBoolean("vibrate", nextKeyVibrate).commit()
        if (saved) {
            keyVibrate = nextKeyVibrate
            gestureVibrate = nextGestureVibrate
        }
        return saved
    }
    private fun editorDirty() = drafts.any { (direction, state) -> state.layout != editorBaseline?.get(direction) }

    @Deprecated("Legacy back entry point for Android 12 and earlier")
    override fun onBackPressed() = handleSystemBack()

    private fun handleSystemBack() {
        if (pendingBackRequest != null) return
        suspendInput()
        val request = ++backRequest
        pendingBackRequest = request
        val script = """
            (async function() {
                try {
                    if (!window.KeyPadNavigation) {
                        await Bridge.call('backResult', {requestId: $request, handled: true});
                        return;
                    }
                    const handled = await window.KeyPadNavigation.handleBack();
                    await Bridge.call('backResult', {requestId: $request, handled: handled !== false});
                } catch (error) {
                    await Bridge.call('backResult', {requestId: $request, handled: true});
                }
            })();
        """.trimIndent()
        webView?.evaluateJavascript(script, null)
        // A failed or reloaded page must not leave subsequent Back presses disabled.
        backHandler.postDelayed({
            if (pendingBackRequest == request) {
                pendingBackRequest = null
                resumeInput()
            }
        }, 2_000)
    }

    private fun suspendInput() {
        cancelSliderTouches()
        if (!controlling || inputSuspended) return
        inputSuspended = true
        connection.engine.closeSession()
        webView?.evaluateJavascript("window.KeyPadNavigation?.onInputSuspended?.();", null)
    }

    private fun sliderResult() = JSONObject().put("result", "IGNORED").put("accepted", 0).put("label", "")

    private fun releaseSliderTouch(touch: SliderTouch) {
        touch.pulses.toList().forEach { connection.engine.up(touch.token, it) }
        touch.pulses.clear()
        pendingSliderTouches.remove(touch)
    }

    private fun cancelSliderTouches() {
        macroRunner.cancel()
        (sliderTouches.values + pendingSliderTouches).toSet().forEach { releaseSliderTouch(it) }
        sliderTouches.clear()
        pendingSliderTouches.clear()
    }

    private fun resumeInput() {
        if (!controlling || dockPaused || !inputSuspended || !resumed || !hasWindowFocus()) return
        inputSuspended = false
        webView?.evaluateJavascript("window.KeyPadNavigation?.onInputResumed?.();", null)
    }

    override fun onResume() {
        super.onResume()
        webView?.onResume()
        resumed = true
        deniedPermission?.let {
            if (checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED) deniedPermission = null
        }
        connection.onResume()
        autoReconnectPending = prefs.getBoolean("autoReconnect", true) && prefs.getString("lastDevice", null) != null
        maybeAutoReconnect()
        resumeInput()
    }

    override fun onPause() {
        suspendInput()
        webView?.onPause()
        resumed = false
        connection.onPause()
        super.onPause()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (!::connection.isInitialized) return
        if (hasFocus) {
            if (controlling || editorPreviewing) applyImmersive(true)
            resumeInput()
        } else suspendInput()
    }

    override fun onDestroy() {
        if (Build.VERSION.SDK_INT >= 33) backCallback?.let { onBackInvokedDispatcher.unregisterOnBackInvokedCallback(it) }
        backHandler.removeCallbacksAndMessages(null)
        stopPairing()
        webView?.destroy()
        connection.close()
        super.onDestroy()
    }
}
