package com.keypad

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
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
import com.keypad.layout.LayoutCollection
import com.keypad.layout.LayoutEditorState
import com.keypad.layout.LayoutRepository
import com.keypad.layout.PadKey
import com.keypad.layout.PadLayout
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
    private class SliderTouch(val token: Long, val pointer: Int, val pulses: MutableSet<Int> = mutableSetOf())
    private val sliderTouches = mutableMapOf<String, SliderTouch>()
    private val pendingSliderTouches = mutableSetOf<SliderTouch>()
    private val lastSliderTrigger = mutableMapOf<String, Long>()
    private val prefs by lazy { getSharedPreferences("keypad", MODE_PRIVATE) }
    private val vibrator by lazy { getSystemService(Vibrator::class.java) }
    private var keyVibrate = false
    private var gestureVibrate = false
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

                override fun onPageFinished(view: WebView, url: String) {
                    super.onPageFinished(view, url)
                    publishCutoutInsets(view, view.rootWindowInsets)
                    view.requestApplyInsets()
                }
            }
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

    private fun buttonsJson(layout: PadLayout): JSONArray {
        val arr = JSONArray()
        layout.buttons.forEach { b ->
            arr.put(JSONObject().put("id", b.id).put("label", b.label).put("key", b.key)
                .put("x", b.x.toDouble()).put("y", b.y.toDouble())
                .put("width", b.width.toDouble()).put("height", b.height.toDouble())
                .put("color", b.color).put("corner", b.corner.toDouble()).put("opacity", b.opacity.toDouble()).put("customColor", b.customColor)
                .put("kind", b.kind).put("gestures", JSONObject(b.gestures)).apply {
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
                        .put("vibrate", keyVibrate).put("keyCount", layout.buttons.size).put("layoutName", layouts.selected)
                        .put("layoutWarning", layoutRepository.warning ?: "")
                        .put("hasMappings", layout.buttons.any { button ->
                            button.kind == "key" || button.gestures.isNotEmpty() ||
                                button.slider?.let { it.positive.isNotEmpty() || it.negative.isNotEmpty() || it.center.isNotEmpty() } == true
                        }))
                }
                "getSettings" -> replyOk(replyProxy, id, settingsJson())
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
                    cancelSliderTouches()
                    lastSliderTrigger.clear()
                    val direction = orientation()
                    val layout = layouts.current.getValue(direction)
                    if (layout.buttons.isEmpty()) {
                        replyError(replyProxy, id, "空布局，请先添加按键")
                    } else {
                        val mapping = mutableMapOf<String, Int>()
                        layout.buttons.forEach { button ->
                            if (button.kind == "key") mapping["key:${button.id}"] = KeyCatalog.usages.getValue(button.key)
                            else if (button.kind == "relative_slider") {
                                val slider = requireNotNull(button.slider)
                                mapOf("positive" to slider.positive, "negative" to slider.negative, "center" to slider.center)
                                    .filterValues { it.isNotEmpty() }.forEach { (action, key) ->
                                        mapping["slider:${button.id}:$action"] = KeyCatalog.usages.getValue(key)
                                    }
                            } else button.gestures.forEach { (direction, key) ->
                                mapping["gesture:${button.id}:$direction"] = KeyCatalog.usages.getValue(key)
                            }
                        }
                        if (mapping.isEmpty()) {
                            replyError(replyProxy, id, "请先绑定按键、手势或滑条动作")
                            return
                        }
                        val token = connection.engine.openSession(mapping)
                        if (token == null) {
                            replyError(replyProxy, id, "未连接，无法开始控制")
                        } else {
                            controlling = true
                            controllerLayout = layout
                            inputSuspended = false
                            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            applyImmersive(true)
                            replyOk(replyProxy, id, JSONObject().put("sessionId", token).put("orientation", direction).put("buttons", buttonsJson(layout)))
                        }
                    }
                }
                "pointerDown" -> {
                    val sessionId = payload?.optLong("sessionId", -1L) ?: -1L
                    val pointerId = payload?.optInt("pointerId", -1) ?: -1
                    val buttonId = payload?.optString("buttonId", "") ?: ""
                    val result = connection.engine.down(sessionId, pointerId, "key:$buttonId")
                    if (result == KeyboardEngine.Result.ACCEPTED && keyVibrate) vibrate()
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
                    replyOk(replyProxy, id, JSONObject().put("orientation", orientation()).put("layoutName", editorLayoutName)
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
                        val changed = state.setKeyValue(keyId, keyName)
                        if (changed) state.setLabel(keyId, KeyCatalog.displayLabel(keyName))
                        changed
                    }) {
                        replyOk(replyProxy, id, editorReply())
                    } else replyError(replyProxy, id, "改键值失败")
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
                    else replyError(replyProxy, id, "改文字失败（1-24 个字符）")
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
                    } else replyError(replyProxy, id, "设置外观失败")
                }
                "listKeys" -> {
                    val keys = JSONArray()
                    KeyCatalog.usages.keys.sorted().forEach { name ->
                        keys.put(JSONObject().put("name", name).put("label", KeyCatalog.displayLabel(name)))
                    }
                    replyOk(replyProxy, id, JSONObject().put("keys", keys))
                }
                "listLayouts" -> {
                    val arr = JSONArray()
                    layouts.profiles.keys.sorted().forEach { arr.put(it) }
                    replyOk(replyProxy, id, JSONObject().put("selected", layouts.selected).put("layouts", arr))
                }
                "selectLayout" -> {
                    val name = payload?.optString("name", "") ?: ""
                    if (editing) replyError(replyProxy, id, "请先结束当前布局编辑")
                    else if (name !in layouts.profiles) replyError(replyProxy, id, "布局不存在")
                    else if (persist(layouts.copy(selected = name))) replyOk(replyProxy, id, JSONObject())
                    else replyError(replyProxy, id, "切换失败")
                }
                "createLayout" -> {
                    val name = payload?.optString("name", "")?.trim() ?: ""
                    val template = payload?.optString("template", "方向键") ?: "方向键"
                    if (editing) replyError(replyProxy, id, "请先结束当前布局编辑")
                    else if (name.isEmpty() || name.length > 40 || name in layouts.profiles) replyError(replyProxy, id, "请输入 1-40 个字符且未使用的名称")
                    else if (persist(LayoutCollection(name, layouts.profiles + (name to templateVariants(template))))) replyOk(replyProxy, id, JSONObject())
                    else replyError(replyProxy, id, "创建失败")
                }
                "copyLayout" -> {
                    val name = payload?.optString("name", "")?.trim() ?: ""
                    if (editing) replyError(replyProxy, id, "请先结束当前布局编辑")
                    else if (name.isEmpty() || name.length > 40 || name in layouts.profiles) replyError(replyProxy, id, "请输入 1-40 个字符且未使用的名称")
                    else if (persist(LayoutCollection(name, layouts.profiles + (name to layouts.current)))) replyOk(replyProxy, id, JSONObject())
                    else replyError(replyProxy, id, "复制失败")
                }
                "renameLayout" -> {
                    val name = payload?.optString("name", "")?.trim() ?: ""
                    if (editing) replyError(replyProxy, id, "请先结束当前布局编辑")
                    else if (name.isEmpty() || name.length > 40 || (name != layouts.selected && name in layouts.profiles)) replyError(replyProxy, id, "请输入 1-40 个字符且未使用的名称")
                    else {
                        val variants = layouts.profiles.getValue(layouts.selected)
                        val profiles = layouts.profiles - layouts.selected + (name to variants)
                        if (persist(LayoutCollection(name, profiles))) replyOk(replyProxy, id, JSONObject())
                        else replyError(replyProxy, id, "重命名失败")
                    }
                }
                "deleteLayout" -> {
                    val name = payload?.optString("name", "") ?: ""
                    if (editing) replyError(replyProxy, id, "请先结束当前布局编辑")
                    else if (name != layouts.selected) replyError(replyProxy, id, "当前布局已改变，请重新确认删除")
                    else if (layouts.profiles.size <= 1) replyError(replyProxy, id, "至少保留一个布局")
                    else {
                        val profiles = layouts.profiles - layouts.selected
                        if (persist(LayoutCollection(profiles.keys.first(), profiles))) replyOk(replyProxy, id, JSONObject())
                        else replyError(replyProxy, id, "删除失败")
                    }
                }
                "exportLayouts" -> {
                    if (fileAction != null) replyError(replyProxy, id, "请先完成文件选择")
                    else try {
                        fileAction = FileAction(id, replyProxy)
                        startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("application/json").putExtra(Intent.EXTRA_TITLE, "KeyPad-layouts.json"), 30)
                    } catch (e: Exception) { fileAction = null; replyError(replyProxy, id, "无法打开文件选择器：${e.message}") }
                }
                "importLayouts" -> {
                    if (editing) replyError(replyProxy, id, "请先结束当前布局编辑")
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
                            slider = original.slider?.copy(axis = shape.slider?.axis ?: "vertical"))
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
        "空白" -> listOf("portrait", "landscape").associateWith { PadLayout.empty(it) }
        else -> LayoutRepository.defaults()
    }

    private fun uniqueProfileName(name: String, profiles: Map<String, Map<String, PadLayout>>): String {
        if (name !in profiles) return name
        var n = 2
        while ("${name.take(40 - " ($n)".length)} ($n)" in profiles) n++
        return "${name.take(40 - " ($n)".length)} ($n)"
    }

    private fun persist(next: LayoutCollection): Boolean = try {
        layoutRepository.save(next)
        layouts = next
        true
    } catch (e: Exception) {
        toast("保存失败：${e.message}")
        false
    }

    private fun updateStatus() {
        if (!connection.engine.connected) cancelSliderTouches()
        maybeAutoReconnect()
        if (connection.state == ConnectionManager.State.CONNECTED) {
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
        if (!connection.hasPermission() && Build.VERSION.SDK_INT >= 31) {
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
            toast("请先开启系统蓝牙并等待 HID 注册成功"); return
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

    private fun importFrom(uri: android.net.Uri): Int {
        val imported = LayoutRepository.decodeCollection(readImportText(uri))
        var profiles = layouts.profiles
        var selected = layouts.selected
        imported.profiles.forEach { (name, variants) ->
            val unique = uniqueProfileName(name, profiles)
            profiles = profiles + (unique to variants)
            if (name == imported.selected) selected = unique
        }
        require(persist(LayoutCollection(selected, profiles))) { "无法保存导入的布局" }
        return imported.profiles.size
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
                    val count = importFrom(uri)
                    replyOk(action.reply, action.id, JSONObject().put("count", count))
                }
            } catch (e: Exception) {
                replyError(action.reply, action.id, (if (requestCode == 30) "导出失败：" else "导入失败：") +
                    (e.message ?: "文件无效"))
            }
            return
        }
        if (requestCode == 20) {
            if (resultCode == RESULT_CANCELED) stopPairing()
            else toast("请保持此页打开，从 Windows 添加手机并确认配对")
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }) {
            if (requestCode == 11) discoverable() else connection.start()
        } else toast("权限未授权，可以再次点击启用或到系统设置授权")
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
        val density = resources.displayMetrics.density
        val top = edges[0] / density
        val right = edges[1] / density
        val bottom = edges[2] / density
        val left = edges[3] / density
        view.evaluateJavascript("""
            (function() {
                const style = document.documentElement.style;
                style.setProperty('--native-safe-top', '${top}px');
                style.setProperty('--native-safe-right', '${right}px');
                style.setProperty('--native-safe-bottom', '${bottom}px');
                style.setProperty('--native-safe-left', '${left}px');
            })();
        """.trimIndent(), null)
    }

    private fun vibrate() {
        vibrator?.vibrate(VibrationEffect.createOneShot(20, VibrationEffect.DEFAULT_AMPLITUDE))
    }

    private fun settingsJson() = JSONObject().put("keyVibrate", keyVibrate).put("gestureVibrate", gestureVibrate)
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
        (sliderTouches.values + pendingSliderTouches).toSet().forEach { releaseSliderTouch(it) }
        sliderTouches.clear()
        pendingSliderTouches.clear()
    }

    private fun resumeInput() {
        if (!controlling || !inputSuspended || !resumed || !hasWindowFocus()) return
        inputSuspended = false
        webView?.evaluateJavascript("window.KeyPadNavigation?.onInputResumed?.();", null)
    }

    override fun onResume() {
        super.onResume()
        webView?.onResume()
        resumed = true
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
