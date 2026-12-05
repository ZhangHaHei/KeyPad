package com.keypad

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.bluetooth.BluetoothAdapter
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ResultReceiver
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import android.view.*
import android.widget.*
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import com.keypad.bluetooth.ConnectionManager
import com.keypad.bluetooth.PairingService
import com.keypad.keyboard.KeyCatalog
import com.keypad.keyboard.KeyboardEngine
import com.keypad.layout.LayoutEditorState
import com.keypad.layout.LayoutCollection
import com.keypad.layout.LayoutGeometry
import com.keypad.layout.LayoutRepository
import com.keypad.layout.PadKey
import com.keypad.layout.PadLayout
import java.io.File

@SuppressLint("SetTextI18n")
class MainActivity : Activity() {
    private lateinit var connection: ConnectionManager
    private lateinit var status: TextView
    private lateinit var enter: Button
    private var pad: PadView? = null
    private var webView: WebView? = null
    private var controlling = false
    private var editing = false
    private lateinit var layouts: LayoutCollection
    private lateinit var layoutRepository: LayoutRepository
    private var drafts: Map<String, LayoutEditorState> = emptyMap()
    private var displayedDirection = ""
    private var editorSelectedId = "up"
    private val prefs by lazy { getSharedPreferences("keypad", MODE_PRIVATE) }
    private val vibrator by lazy { getSystemService(Vibrator::class.java) }
    private var vibrateEnabled = false
    private var autoReconnectPending = false
    private var resumed = false
    private val backgroundColor = Color.rgb(16, 23, 30)
    private val surface = Color.rgb(34, 46, 57)
    private val foregroundColor = Color.rgb(238, 244, 247)
    private val muted = Color.rgb(169, 184, 196)
    private val accent = Color.rgb(168, 237, 186)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        connection = ConnectionManager(this) { updateStatus() }
        layoutRepository = LayoutRepository(this)
        layouts = layoutRepository.load()
        vibrateEnabled = prefs.getBoolean("vibrate", false)
        if (savedInstanceState?.getString("editingProfile") == layouts.selected) {
            val draft = savedInstanceState.getString("editorDraft")?.let {
                runCatching { LayoutRepository.decode(it, validate = false) }.getOrNull()
            }
            openEditor(draft ?: layouts.current)
        } else showWeb()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (editing) {
            outState.putString("editingProfile", layouts.selected)
            outState.putString("editorDraft", LayoutRepository.encode(drafts.mapValues { it.value.layout }))
        }
    }
    private fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()
    private fun text(value: String, size: Float = 16f, color: Int = foregroundColor) = TextView(this).apply {
        text = value; textSize = size; setTextColor(color); setPadding(0, dp(8), 0, dp(8))
    }
    private fun button(value: String, action: () -> Unit) = Button(this).apply {
        text = value; isAllCaps = false; textSize = 16f; minHeight = dp(52)
        setTextColor(foregroundColor); backgroundTintList = ColorStateList.valueOf(surface)
        setOnClickListener { action() }
    }
    private fun column() = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL; setPadding(dp(24), dp(16), dp(24), dp(24)); setBackgroundColor(backgroundColor)
    }
    @SuppressLint("SetJavaScriptEnabled")
    private fun showWeb() {
        controlling = false; editing = false; drafts = emptyMap(); pad?.clearVisuals(); pad = null
        connection.engine.closeSession()
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        val wv = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            webViewClient = object : WebViewClientCompat() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                    loader.shouldInterceptRequest(request.url)
            }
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
                .put("width", b.width.toDouble()).put("height", b.height.toDouble()))
        }
        return arr
    }

    private fun handleBridge(json: String, replyProxy: JavaScriptReplyProxy) {
        try {
            val root = JSONObject(json)
            val id = root.getString("id")
            val type = root.getString("type")
            val payload = root.optJSONObject("payload")
            when (type) {
                "getStatus" -> {
                    replyOk(replyProxy, id, JSONObject().put("state", connection.state.name).put("detail", connection.detail))
                }
                "enable" -> {
                    enable()
                    replyOk(replyProxy, id, JSONObject())
                }
                "discoverable" -> {
                    discoverable()
                    replyOk(replyProxy, id, JSONObject())
                }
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
                    else { connection.connect(device); replyOk(replyProxy, id, JSONObject()) }
                }
                "disconnect" -> {
                    connection.disconnect()
                    replyOk(replyProxy, id, JSONObject())
                }
                "openController" -> {
                    val direction = orientation()
                    val layout = layouts.current.getValue(direction)
                    if (layout.buttons.isEmpty()) {
                        replyError(replyProxy, id, "空布局，请先添加按键")
                    } else {
                        val mapping = layout.buttons.associate { it.id to KeyCatalog.usages.getValue(it.key) }
                        val token = connection.engine.openSession(mapping)
                        if (token == null) {
                            replyError(replyProxy, id, "未连接，无法开始控制")
                        } else {
                            val buttons = JSONArray()
                            layout.buttons.forEach { b ->
                                buttons.put(JSONObject().put("id", b.id).put("label", b.label)
                                    .put("x", b.x.toDouble()).put("y", b.y.toDouble())
                                    .put("width", b.width.toDouble()).put("height", b.height.toDouble()))
                            }
                            replyOk(replyProxy, id, JSONObject().put("sessionId", token).put("orientation", direction).put("buttons", buttons))
                        }
                    }
                }
                "pointerDown" -> {
                    val sessionId = payload?.optLong("sessionId", -1L) ?: -1L
                    val pointerId = payload?.optInt("pointerId", -1) ?: -1
                    val buttonId = payload?.optString("buttonId", "") ?: ""
                    val result = connection.engine.down(sessionId, pointerId, buttonId)
                    replyOk(replyProxy, id, JSONObject().put("result", result.name))
                }
                "pointerUp" -> {
                    val sessionId = payload?.optLong("sessionId", -1L) ?: -1L
                    val pointerId = payload?.optInt("pointerId", -1) ?: -1
                    connection.engine.up(sessionId, pointerId)
                    replyOk(replyProxy, id, JSONObject())
                }
                "releaseAll" -> {
                    connection.engine.releaseAll()
                    replyOk(replyProxy, id, JSONObject())
                }
                "closeController" -> {
                    connection.engine.closeSession()
                    replyOk(replyProxy, id, JSONObject())
                }
                "editorLoad" -> {
                    if (!editing) {
                        connection.engine.closeSession()
                        editing = true
                        drafts = layouts.current.mapValues { LayoutEditorState(it.value) }
                    }
                    val state = drafts.getValue(orientation())
                    replyOk(replyProxy, id, JSONObject().put("orientation", orientation())
                        .put("buttons", buttonsJson(state.layout)).put("canUndo", state.canUndo))
                }
                "editorBeginDrag" -> {
                    val keyId = payload?.optString("id", "") ?: ""
                    val ok = drafts.getValue(orientation()).beginDrag(keyId)
                    replyOk(replyProxy, id, JSONObject().put("ok", ok))
                }
                "editorMoveBy" -> {
                    val dx = payload?.optDouble("dx", 0.0)?.toFloat() ?: 0f
                    val dy = payload?.optDouble("dy", 0.0)?.toFloat() ?: 0f
                    val snap = payload?.optBoolean("snap", false) ?: false
                    val state = drafts.getValue(orientation())
                    state.moveBy(dx, dy, snap)
                    replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)))
                }
                "editorFinishDrag" -> {
                    val commit = payload?.optBoolean("commit", true) ?: true
                    val state = drafts.getValue(orientation())
                    state.finishDrag(commit)
                    replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)).put("canUndo", state.canUndo))
                }
                "editorSave" -> {
                    val variants = drafts.mapValues { it.value.layout }
                    val error = variants.values.mapNotNull { it.validate() }.firstOrNull()
                    if (error != null) {
                        replyError(replyProxy, id, error)
                    } else if (persist(layouts.replaceCurrent(variants))) {
                        editing = false; drafts = emptyMap()
                        replyOk(replyProxy, id, JSONObject())
                    } else {
                        replyError(replyProxy, id, "保存失败")
                    }
                }
                "editorCancel" -> {
                    editing = false
                    drafts = emptyMap()
                    replyOk(replyProxy, id, JSONObject())
                }
                "editorResizeBy" -> {
                    val dw = payload?.optDouble("dw", 0.0)?.toFloat() ?: 0f
                    val dh = payload?.optDouble("dh", 0.0)?.toFloat() ?: 0f
                    val minW = payload?.optDouble("minW", 0.03)?.toFloat() ?: 0.03f
                    val minH = payload?.optDouble("minH", 0.03)?.toFloat() ?: 0.03f
                    val state = drafts.getValue(orientation())
                    state.resizeBy(dw, dh, minW, minH)
                    replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)))
                }
                "editorUndo" -> {
                    val state = drafts.getValue(orientation())
                    state.undo()
                    replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)).put("canUndo", state.canUndo))
                }
                "editorReset" -> {
                    val state = drafts.getValue(orientation())
                    state.reset()
                    replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)).put("canUndo", state.canUndo))
                }
                "editorAddKey" -> {
                    val keyName = payload?.optString("key", "") ?: ""
                    if (KeyCatalog.usages[keyName] == null) {
                        replyError(replyProxy, id, "未知按键：$keyName")
                    } else {
                        val state = drafts.getValue(orientation())
                        val w = 0.24f; val h = 0.18f
                        val keyId = uniqueId(state.layout, keyName)
                        val (x, y) = freeSpot(state.layout, w, h)
                        if (state.addKey(PadKey(keyId, KeyCatalog.displayLabel(keyName), keyName, x, y, w, h))) {
                            replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)).put("canUndo", state.canUndo))
                        } else replyError(replyProxy, id, "添加失败")
                    }
                }
                "editorRemove" -> {
                    val keyId = payload?.optString("id", "") ?: ""
                    val state = drafts.getValue(orientation())
                    if (state.removeKey(keyId)) {
                        replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)).put("canUndo", state.canUndo))
                    } else replyError(replyProxy, id, "删除失败（至少保留一个按键）")
                }
                "editorSetKey" -> {
                    val keyId = payload?.optString("id", "") ?: ""
                    val keyName = payload?.optString("key", "") ?: ""
                    val state = drafts.getValue(orientation())
                    if (state.setKeyValue(keyId, keyName)) {
                        state.setLabel(keyId, KeyCatalog.displayLabel(keyName))
                        replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)))
                    } else replyError(replyProxy, id, "改键值失败")
                }
                "editorSetLabel" -> {
                    val keyId = payload?.optString("id", "") ?: ""
                    val label = payload?.optString("label", "") ?: ""
                    val state = drafts.getValue(orientation())
                    if (state.setLabel(keyId, label)) {
                        replyOk(replyProxy, id, JSONObject().put("buttons", buttonsJson(state.layout)))
                    } else replyError(replyProxy, id, "改文字失败（1-24 个字符）")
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
                    if (name !in layouts.profiles) replyError(replyProxy, id, "布局不存在")
                    else if (persist(layouts.copy(selected = name))) replyOk(replyProxy, id, JSONObject())
                    else replyError(replyProxy, id, "切换失败")
                }
                "createLayout" -> {
                    val name = payload?.optString("name", "")?.trim() ?: ""
                    val template = payload?.optString("template", "方向键") ?: "方向键"
                    if (name.isEmpty() || name.length > 40 || name in layouts.profiles) replyError(replyProxy, id, "请输入 1-40 个字符且未使用的名称")
                    else if (persist(LayoutCollection(name, layouts.profiles + (name to templateVariants(template))))) replyOk(replyProxy, id, JSONObject())
                    else replyError(replyProxy, id, "创建失败")
                }
                "copyLayout" -> {
                    val name = payload?.optString("name", "")?.trim() ?: ""
                    if (name.isEmpty() || name.length > 40 || name in layouts.profiles) replyError(replyProxy, id, "请输入 1-40 个字符且未使用的名称")
                    else if (persist(LayoutCollection(name, layouts.profiles + (name to layouts.current)))) replyOk(replyProxy, id, JSONObject())
                    else replyError(replyProxy, id, "复制失败")
                }
                "renameLayout" -> {
                    val name = payload?.optString("name", "")?.trim() ?: ""
                    if (name.isEmpty() || name.length > 40 || (name != layouts.selected && name in layouts.profiles)) replyError(replyProxy, id, "请输入 1-40 个字符且未使用的名称")
                    else {
                        val variants = layouts.profiles.getValue(layouts.selected)
                        val profiles = layouts.profiles - layouts.selected + (name to variants)
                        if (persist(LayoutCollection(name, profiles))) replyOk(replyProxy, id, JSONObject())
                        else replyError(replyProxy, id, "重命名失败")
                    }
                }
                "deleteLayout" -> {
                    if (layouts.profiles.size <= 1) replyError(replyProxy, id, "至少保留一个布局")
                    else {
                        val profiles = layouts.profiles - layouts.selected
                        if (persist(LayoutCollection(profiles.keys.first(), profiles))) replyOk(replyProxy, id, JSONObject())
                        else replyError(replyProxy, id, "删除失败")
                    }
                }
                "exportLayouts" -> {
                    try {
                        val dir = getExternalFilesDir(null) ?: filesDir
                        val out = File(dir, "keypad-export.json")
                        out.writeText(LayoutRepository.encodeCollection(layouts))
                        replyOk(replyProxy, id, JSONObject().put("path", out.absolutePath))
                    } catch (e: Exception) { replyError(replyProxy, id, "导出失败：${e.message}") }
                }
                "importLayouts" -> {
                    val dir = getExternalFilesDir(null) ?: filesDir
                    val src = File(dir, "keypad-import.json")
                    if (!src.exists()) replyError(replyProxy, id, "未找到导入文件：${src.absolutePath}")
                    else {
                        try {
                            val imported = LayoutRepository.decodeCollection(src.readText())
                            var profiles = layouts.profiles
                            var selected = layouts.selected
                            imported.profiles.forEach { (name, variants) ->
                                val unique = uniqueProfileName(name, profiles)
                                profiles = profiles + (unique to variants)
                                if (name == imported.selected) selected = unique
                            }
                            if (persist(LayoutCollection(selected, profiles))) replyOk(replyProxy, id, JSONObject())
                            else replyError(replyProxy, id, "导入失败")
                        } catch (e: Exception) { replyError(replyProxy, id, "导入失败（文件损坏）") }
                    }
                }
                else -> replyError(replyProxy, id, "未知请求类型：$type")
            }
        } catch (e: Exception) {
            try { replyProxy.postMessage(JSONObject().put("ok", false).put("error", "桥接解析失败：${e.message}").toString()) }
            catch (_: Exception) {}
        }
    }

    private fun showHome() {
        controlling = false; editing = false; drafts = emptyMap(); pad?.clearVisuals(); pad = null
        connection.engine.closeSession()
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_VISIBLE
        val body = column()
        body.addView(text("KEYPAD  /  M0", 13f, accent).apply { letterSpacing = .16f })
        body.addView(text("把手机变成\n你的控制器。", 32f).apply { setTypeface(null, Typeface.BOLD) })
        body.addView(text("先验证蓝牙，再自由定制。\n五键位置现可拖动并保存。", 16f, muted))
        body.addView(button("当前布局 · ${layouts.selected}") { manageLayouts() })
        body.addView(button("编辑布局") { openEditor(layouts.current) })
        layoutRepository.warning?.let { body.addView(text(it, 14f, Color.rgb(255,180,145))) }
        status = text("", 16f, accent).apply { accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
        body.addView(status)
        body.addView(button("1  检查并启用蓝牙键盘") { enable() })
        body.addView(button("2  让电脑发现手机（120 秒）") { discoverable() })
        body.addView(button("3  选择已配对电脑") { selectDevice() })
        enter = button("进入五键控制器") { showController() }.apply {
            setTextColor(backgroundColor); backgroundTintList = ColorStateList.valueOf(accent)
        }
        body.addView(enter)
        val row = LinearLayout(this)
        row.addView(button("系统蓝牙设置") { launch(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) }, LinearLayout.LayoutParams(0, -2, 1f))
        row.addView(button("断开连接") { stopPairing(); connection.disconnect() }, LinearLayout.LayoutParams(0, -2, 1f))
        body.addView(row)
        body.addView(text("验证顺序", 20f))
        body.addView(text("首次或连接超时：先在两端删除旧配对。点击上方第 2 步并允许发现，返回 KeyPad 保持此页打开，再从 Windows 添加这部手机。不要在手机蓝牙设置里主动连接电脑。\n\n配对完成后点第 3 步连接。在电脑检测页按住 → 10 秒，再同时按 SPACE，分别松开。\n\n配对期间会短暂显示通知（最多 3 分钟）。后台与失焦仍会释放所有按键。", 15f, muted))
        body.addView(text("本地运行 · 无网络权限 · 无电脑接收端\n${BuildConfig.VERSION_NAME}  /  Android ${Build.VERSION.RELEASE} · API ${Build.VERSION.SDK_INT}", 12f, muted))
        setContentView(ScrollView(this).apply { isFillViewport = true; addView(body) })
        updateStatus()
    }
    private fun manageLayouts() {
        val names = layouts.profiles.keys.sorted()
        val dialog = AlertDialog.Builder(this).setTitle("布局管理").setNegativeButton("取消", null).create()
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val list = ListView(dialog.context).apply {
            adapter = ArrayAdapter(dialog.context, android.R.layout.simple_list_item_1,
                names.map { if (it == layouts.selected) "$it · 当前" else it })
            setOnItemClickListener { _, _, position, _ ->
                if (persist(layouts.copy(selected = names[position]))) { dialog.dismiss(); showHome() }
            }
        }
        box.addView(list, LinearLayout.LayoutParams(-1, dp(52) * names.size.coerceIn(1, 6)))
        val actions = LinearLayout(this)
        box.addView(actions, LinearLayout.LayoutParams(-1, -2))
        actions.addView(button("新建") { dialog.dismiss(); createLayout() }, LinearLayout.LayoutParams(0, -2, 1f))
        actions.addView(button("复制") { dialog.dismiss(); copyLayout() }, LinearLayout.LayoutParams(0, -2, 1f))
        actions.addView(button("重命名") { dialog.dismiss(); renameLayout() }, LinearLayout.LayoutParams(0, -2, 1f))
        actions.addView(button("删除") { dialog.dismiss(); deleteLayout() }, LinearLayout.LayoutParams(0, -2, 1f))
        val actions2 = LinearLayout(this)
        box.addView(actions2, LinearLayout.LayoutParams(-1, -2))
        actions2.addView(button("导出") { dialog.dismiss(); exportLayouts() }, LinearLayout.LayoutParams(0, -2, 1f))
        actions2.addView(button("导入") { dialog.dismiss(); importLayouts() }, LinearLayout.LayoutParams(0, -2, 1f))
        dialog.setView(box)
        dialog.show()
    }

    private fun templateVariants(name: String): Map<String, PadLayout> = when (name) {
        "WASD" -> listOf("portrait", "landscape").associateWith { PadLayout.wasd(it) }
        "阅读" -> listOf("portrait", "landscape").associateWith { PadLayout.reading(it) }
        "空白" -> listOf("portrait", "landscape").associateWith { PadLayout.empty(it) }
        else -> LayoutRepository.defaults()
    }

    private fun createLayout() {
        val templates = listOf("方向键", "WASD", "阅读", "空白")
        AlertDialog.Builder(this).setTitle("选择模板")
            .setItems(templates.toTypedArray()) { _, i -> askNewName(templates[i]) }
            .setNegativeButton("取消", null).show()
    }

    private fun askNewName(template: String) {
        val input = EditText(this).apply { hint = "布局名称"; setSingleLine() }
        val dialog = AlertDialog.Builder(this).setTitle("新建布局 · $template").setView(input)
            .setPositiveButton("创建", null).setNegativeButton("取消", null).show()
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val name = input.text.toString().trim()
            if (name.isEmpty() || name.length > 40 || name in layouts.profiles) {
                input.error = "请输入 1 至 40 个字符且未使用的名称"
            } else if (persist(LayoutCollection(name, layouts.profiles + (name to templateVariants(template))))) {
                dialog.dismiss()
                showHome()
            }
        }
    }

    private fun copyLayout() {
        val input = EditText(this).apply { hint = "新布局名称"; setSingleLine() }
        val dialog = AlertDialog.Builder(this).setTitle("复制「${layouts.selected}」").setView(input)
            .setPositiveButton("复制", null).setNegativeButton("取消", null).show()
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val name = input.text.toString().trim()
            if (name.isEmpty() || name.length > 40 || name in layouts.profiles) {
                input.error = "请输入 1 至 40 个字符且未使用的名称"
            } else if (persist(LayoutCollection(name, layouts.profiles + (name to layouts.current)))) {
                dialog.dismiss()
                showHome()
            }
        }
    }

    private fun renameLayout() {
        val input = EditText(this).apply { hint = "新名称"; setSingleLine(); setText(layouts.selected) }
        val dialog = AlertDialog.Builder(this).setTitle("重命名「${layouts.selected}」").setView(input)
            .setPositiveButton("重命名", null).setNegativeButton("取消", null).show()
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val name = input.text.toString().trim()
            if (name.isEmpty() || name.length > 40 || (name != layouts.selected && name in layouts.profiles)) {
                input.error = "请输入 1 至 40 个字符且未使用的名称"
            } else {
                val variants = layouts.profiles.getValue(layouts.selected)
                val profiles = layouts.profiles - layouts.selected + (name to variants)
                if (persist(LayoutCollection(name, profiles))) { dialog.dismiss(); showHome() }
            }
        }
    }

    private fun deleteLayout() {
        if (layouts.profiles.size <= 1) { toast("至少保留一个布局"); return }
        AlertDialog.Builder(this).setTitle("删除布局")
            .setMessage("删除「${layouts.selected}」？此操作不可撤销。")
            .setPositiveButton("删除") { _, _ ->
                val profiles = layouts.profiles - layouts.selected
                if (persist(LayoutCollection(profiles.keys.first(), profiles))) showHome()
            }
            .setNegativeButton("取消", null).show()
    }

    private fun exportLayouts() {
        try {
            val dir = getExternalFilesDir(null) ?: filesDir
            val out = File(dir, "keypad-export.json")
            out.writeText(LayoutRepository.encodeCollection(layouts))
            toast("已导出 ${layouts.profiles.size} 个布局到 ${out.absolutePath}")
        } catch (e: Exception) { toast("导出失败：${e.message}") }
    }

    private fun importLayouts() {
        val dir = getExternalFilesDir(null) ?: filesDir
        val src = File(dir, "keypad-import.json")
        if (!src.exists()) { toast("未找到导入文件：${src.absolutePath}"); return }
        try {
            val imported = LayoutRepository.decodeCollection(src.readText())
            var profiles = layouts.profiles
            var selected = layouts.selected
            imported.profiles.forEach { (name, variants) ->
                val unique = uniqueProfileName(name, profiles)
                profiles = profiles + (unique to variants)
                if (name == imported.selected) selected = unique
            }
            if (persist(LayoutCollection(selected, profiles))) { showHome(); toast("导入成功：新增 ${imported.profiles.size} 个布局") }
        } catch (e: Exception) { toast("导入失败（文件损坏）：${e.message}") }
    }

    private fun uniqueProfileName(name: String, profiles: Map<String, Map<String, PadLayout>>): String {
        if (name !in profiles) return name
        var n = 2
        while ("$name ($n)" in profiles) n++
        return "$name ($n)"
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
        if (!::status.isInitialized) return
        if (controlling && !connection.engine.connected) { showHome(); return }
        maybeAutoReconnect()
        if (connection.state == ConnectionManager.State.CONNECTED) {
            val addr = connection.connectedAddress
            if (addr.isNotEmpty()) prefs.edit().putString("lastDevice", addr).apply()
        }
        status.text = "${connection.state}\n${connection.detail}"
        enter.isEnabled = connection.state == ConnectionManager.State.CONNECTED && connection.engine.connected
        enter.alpha = if (enter.isEnabled) 1f else .45f
        if (connection.state == ConnectionManager.State.READY || connection.state == ConnectionManager.State.CONNECTING || controlling || editing)
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
    private fun maybeAutoReconnect() {
        if (!autoReconnectPending) return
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
        // Wait for startForeground acknowledgement before the system dialog can cover this Activity.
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
    @Deprecated("Platform activity result for M0")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 20) {
            if (resultCode == RESULT_CANCELED) stopPairing()
            else toast("请保持此页打开，从 Windows 添加手机并确认配对")
        }
    }
    @SuppressLint("MissingPermission")
    private fun selectDevice() {
        if (connection.state != ConnectionManager.State.READY) { toast("请先检查并启用，等待 READY；已有连接请先断开"); return }
        val devices = connection.pairedDevices()
        if (devices.isEmpty()) { toast("没有已配对设备，请从 Windows 添加蓝牙设备"); return }
        try {
            AlertDialog.Builder(this).setTitle("选择 Windows 电脑")
                .setItems(devices.map { "${it.name ?: "未命名设备"}\n${it.address}" }.toTypedArray()) { _, which -> connection.connect(devices[which]) }
                .setNegativeButton("取消", null).show()
        } catch (_: SecurityException) { enable() }
    }
    private fun launch(intent: Intent) {
        try { startActivity(intent) } catch (_: RuntimeException) { toast("无法打开系统页面，请手动打开蓝牙设置") }
    }
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }) {
            if (requestCode == 11) discoverable() else connection.start()
        } else toast("权限未授权，可以再次点击启用或到系统设置授权")
    }
    private fun showController() {
        val direction = orientation()
        val layout = layouts.current.getValue(direction)
        if (layout.buttons.isEmpty()) { toast("空布局，请先添加按键"); return }
        val token = connection.engine.openSession(layout.buttons.associate { it.id to KeyCatalog.usages.getValue(it.key) }) ?: return
        stopPairing()
        controlling = true
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        val body = column().apply { setPadding(dp(16), dp(8), dp(16), dp(16)); fitsSystemWindows = true }
        val toolbar = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL }
        toolbar.addView(text("五键控制器", 18f, accent), LinearLayout.LayoutParams(0, -2, 1f))
        toolbar.addView(button("释放全部") { connection.engine.releaseAll(); pad?.clearVisuals() })
        var vibrateButton: Button? = null
        vibrateButton = button(if (vibrateEnabled) "震动开" else "震动关") {
            vibrateEnabled = !vibrateEnabled
            prefs.edit().putBoolean("vibrate", vibrateEnabled).apply()
            vibrateButton?.text = if (vibrateEnabled) "震动开" else "震动关"
        }
        toolbar.addView(vibrateButton)
        toolbar.addView(button("退出") { showHome() })
        body.addView(toolbar)
        displayedDirection = direction
        pad = PadView(token, layout)
        body.addView(pad, LinearLayout.LayoutParams(-1, 0, 1f))
        body.addView(text("按住保持 · 支持多指 · 滑出仍保持原键", 12f, muted))
        setContentView(body)
    }
    private fun orientation() = if (resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE) "landscape" else "portrait"

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // WebView 的 JS 通过 resize 事件处理横竖屏切换，原生侧无需重新渲染。
    }

    private fun openEditor(variants: Map<String, PadLayout>) {
        connection.engine.closeSession()
        editing = true
        drafts = variants.mapValues { LayoutEditorState(it.value) }
        renderEditor()
    }

    private fun renderEditor() {
        displayedDirection = orientation()
        val state = drafts.getValue(displayedDirection)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val wide = displayedDirection == "landscape"
        var selected = editorSelectedId
        if (state.layout.buttons.none { it.id == selected }) selected = state.layout.buttons.firstOrNull()?.id ?: ""
        editorSelectedId = selected
        var snap = false
        val body = column().apply { setPadding(dp(12),dp(8),dp(12),dp(12)) }
        val heading = LinearLayout(this).apply { gravity=Gravity.CENTER_VERTICAL }
        heading.addView(text("布局编辑 · ${if (state.layout.orientation == "landscape") "横屏" else "竖屏"}",20f,accent), LinearLayout.LayoutParams(0,-2,1f))
        heading.addView(button("取消") { showHome() })
        heading.addView(button("保存") {
            val variants = drafts.mapValues { it.value.layout }
            for ((direction, layout) in variants) {
                val error = layout.validate() ?: continue
                toast("${if (direction == "landscape") "横屏" else "竖屏"}：$error")
                return@button
            }
            if (persist(layouts.replaceCurrent(variants))) { showHome(); toast("横竖屏布局已保存") }
        })
        // Put editing controls beside the canvas when height is limited.
        val controls = if (wide) LinearLayout(this).apply { orientation = LinearLayout.VERTICAL } else body
        if (wide) {
            body.orientation = LinearLayout.HORIZONTAL
            heading.orientation = LinearLayout.VERTICAL
            heading.getChildAt(0).layoutParams = LinearLayout.LayoutParams(-1, -2)
            for (i in 1 until heading.childCount) heading.getChildAt(i).layoutParams = LinearLayout.LayoutParams(-1, -2)
        }
        controls.addView(heading)
        val notice = text("拖动键面移动，拖动选中键的右下角调整大小。",14f,muted)
        if (!wide) controls.addView(notice)
        val canvas = EditPadView(state, selected) { id -> selected=id; editorSelectedId=id }
        if (wide) {
            body.addView(canvas, LinearLayout.LayoutParams(0, -1, 1f))
            body.addView(ScrollView(this).apply { addView(controls) },
                LinearLayout.LayoutParams(dp(208), -1))
        } else body.addView(canvas, LinearLayout.LayoutParams(-1,0,1f))
        val tools = LinearLayout(this)
        tools.addView(button("撤销") { state.undo(); renderEditor() }, LinearLayout.LayoutParams(0,-2,1f))
        tools.addView(button("重置") { state.reset(); renderEditor() }, LinearLayout.LayoutParams(0,-2,1f))
        val snapButton = button("网格：关") {}
        snapButton.setOnClickListener { snap=!snap; canvas.snap=snap; snapButton.text=if (snap) "网格：开" else "网格：关"; canvas.invalidate() }
        tools.addView(snapButton, LinearLayout.LayoutParams(0,-2,1f))
        controls.addView(tools)
        val keyRow = LinearLayout(this)
        keyRow.addView(button("添加按键") { pickKey { name ->
            val w = 0.24f; val h = 0.18f
            val id = uniqueId(state.layout, name)
            val (x, y) = freeSpot(state.layout, w, h)
            if (state.addKey(PadKey(id, KeyCatalog.displayLabel(name), name, x, y, w, h))) {
                editorSelectedId = id
                renderEditor()
            }
        } }, LinearLayout.LayoutParams(0, -2, 1f))
        keyRow.addView(button("删除") {
            if (state.layout.buttons.size <= 1) toast("至少保留一个按键")
            else if (state.removeKey(selected)) renderEditor()
        }, LinearLayout.LayoutParams(0, -2, 1f))
        controls.addView(keyRow)
        val editRow = LinearLayout(this)
        editRow.addView(button("改键值") { pickKey { name ->
            if (state.setKeyValue(selected, name)) {
                state.setLabel(selected, KeyCatalog.displayLabel(name))
                renderEditor()
            }
        } }, LinearLayout.LayoutParams(0, -2, 1f))
        editRow.addView(button("改文字") { askLabel(state, selected) }, LinearLayout.LayoutParams(0, -2, 1f))
        controls.addView(editRow)
        val arrows = LinearLayout(this)
        var sizing = false
        fun updateArrows() {
            arrows.removeAllViews()
            val labels = if (sizing) listOf("宽−", "高−", "高+", "宽+") else listOf("←", "↑", "↓", "→")
            val descriptions = if (sizing) listOf("减小宽度","减小高度","增加高度","增加宽度")
                else listOf("向左微调","向上微调","向下微调","向右微调")
            val steps = listOf(-.01f to 0f, 0f to -.01f, 0f to .01f, .01f to 0f)
            labels.forEachIndexed { index, label ->
                val (dx, dy) = steps[index]
                val control = button(label) {
                    if (sizing) canvas.adjustSize(selected, dx, dy)
                    else { state.nudge(selected, dx, dy); canvas.render() }
                }.apply { contentDescription = descriptions[index]; setPadding(0, 0, 0, 0) }
                arrows.addView(control, LinearLayout.LayoutParams(0, -2, 1f))
            }
        }
        val mode = ToggleButton(this).apply {
            textOff = "微调位置 · 切换到尺寸"
            textOn = "微调尺寸 · 切换到位置"
            text = textOff
            setOnCheckedChangeListener { _, checked -> sizing = checked; updateArrows() }
        }
        controls.addView(mode)
        updateArrows()
        controls.addView(arrows)
        controls.addView(text("选中键右下角可拖动缩放。重叠标红，分开后可保存。",12f,muted))
        setContentView(body)
    }
    private fun pickKey(onPick: (String) -> Unit) {
        val names = KeyCatalog.usages.keys.sorted()
        AlertDialog.Builder(this).setTitle("选择按键")
            .setItems(names.map { KeyCatalog.displayLabel(it) }.toTypedArray()) { _, i -> onPick(names[i]) }
            .setNegativeButton("取消", null).show()
    }
    private fun uniqueId(layout: PadLayout, name: String): String {
        val base = name.lowercase().replace(Regex("[^a-z0-9]"), "_").ifEmpty { "key" }
        var id = base
        var n = 2
        while (layout.buttons.any { it.id == id }) { id = "$base$n"; n++ }
        return id
    }
    private fun freeSpot(layout: PadLayout, w: Float, h: Float): Pair<Float, Float> {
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
        return 0.02f to 0.02f
    }
    private fun askLabel(state: LayoutEditorState, id: String) {
        val current = state.layout.buttons.firstOrNull { it.id == id } ?: return
        val input = EditText(this).apply { setSingleLine(); setText(current.label) }
        val dialog = AlertDialog.Builder(this).setTitle("修改键面文字").setView(input)
            .setPositiveButton("确定", null).setNegativeButton("取消", null).show()
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val label = input.text.toString().trim()
            if (label.isBlank() || label.length > 24) input.error = "请输入 1 至 24 个字符"
            else if (state.setLabel(id, label)) { dialog.dismiss(); renderEditor() }
        }
    }
    private inner class EditPadView(private val state: LayoutEditorState, initialSelected: String, private val onSelect: (String)->Unit) : FrameLayout(this@MainActivity) {
        var snap = false
        private val keys = linkedMapOf<String,Button>()
        private var selectedId = if (state.layout.buttons.any { it.id == initialSelected }) initialSelected else state.layout.buttons.firstOrNull()?.id ?: ""
        private var activeId: String? = null
        private var activePointer = -1
        private var startTouchX = 0f
        private var startTouchY = 0f
        private var startX = 0f
        private var startY = 0f
        private var resizing = false
        private val handlePaint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val gridPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(50, 255, 255, 255); strokeWidth = dp(1).toFloat()
        }
        private fun handleRadius(key: View) = minOf(dp(9).toFloat(), key.width / 5f, key.height / 5f)
        private fun drawGrid(canvas: Canvas) {
            val frame = LayoutGeometry.fit(width, height, state.layout.orientation)
            var x = 0f
            while (x <= 1.0001f) {
                val px = frame.left + x * frame.width
                canvas.drawLine(px, frame.top, px, frame.top + frame.height, gridPaint)
                x += 0.025f
            }
            var y = 0f
            while (y <= 1.0001f) {
                val py = frame.top + y * frame.height
                canvas.drawLine(frame.left, py, frame.left + frame.width, py, gridPaint)
                y += 0.025f
            }
        }
        override fun dispatchDraw(canvas: Canvas) {
            if (snap) drawGrid(canvas)
            super.dispatchDraw(canvas)
            val key = keys[selectedId] ?: return
            val radius = handleRadius(key)
            val cx = key.x + key.width - radius - dp(2)
            val cy = key.y + key.height - radius - dp(2)
            handlePaint.color = backgroundColor
            canvas.drawCircle(cx, cy, radius, handlePaint)
            handlePaint.color = foregroundColor
            handlePaint.strokeWidth = dp(2).toFloat()
            val d = radius / 2
            canvas.drawLine(cx-d, cy-d, cx+d, cy+d, handlePaint)
            canvas.drawLine(cx+d, cy, cx+d, cy+d, handlePaint)
            canvas.drawLine(cx, cy+d, cx+d, cy+d, handlePaint)
        }
        private fun resize(dx: Float, dy: Float) {
            val frame = LayoutGeometry.fit(width, height, state.layout.orientation)
            if (frame.width > 0 && frame.height > 0) {
                state.resizeBy(dx, dy, dp(44) / frame.width, dp(44) / frame.height)
                render()
            }
        }
        fun adjustSize(id: String, dx: Float, dy: Float) {
            if (state.beginDrag(id)) {
                resize(dx, dy)
                state.finishDrag(true)
            }
        }
        init {
            setBackgroundColor(Color.rgb(25,34,43))
            state.layout.buttons.forEach { item ->
                val key=button(item.label) {}.apply {
                    textSize=if (item.id=="space") 20f else 28f
                    contentDescription="移动 ${item.label}"
                    setOnClickListener { selectedId=item.id; onSelect(item.id); render() }
                }
                keys[item.id]=key; addView(key)
            }
            render()
        }
        // The stationary canvas owns touch coordinates. A moving child would feed its own
        // translation back into the next MotionEvent and amplify the finger's movement.
        override fun onInterceptTouchEvent(event: MotionEvent): Boolean = true
        override fun onTouchEvent(event: MotionEvent): Boolean {
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    val current = keys[selectedId] ?: return true
                    val cornerWidth = minOf(dp(36).toFloat(), current.width * .45f)
                    val cornerHeight = minOf(dp(36).toFloat(), current.height * .45f)
                    resizing = event.x in (current.right - cornerWidth)..current.right.toFloat() &&
                        event.y in (current.bottom - cornerHeight)..current.bottom.toFloat()
                    val id = if (resizing) selectedId else keys.entries.toList().asReversed().firstOrNull { (_,view) ->
                        event.x >= view.left+view.translationX && event.x < view.right+view.translationX &&
                            event.y >= view.top+view.translationY && event.y < view.bottom+view.translationY
                    }?.key ?: return true
                    if (!state.beginDrag(id)) return true
                    activeId=id; activePointer=event.getPointerId(0)
                    startTouchX=event.x; startTouchY=event.y
                    val startKey=state.layout.buttons.first { it.id==id }
                    startX=startKey.x; startY=startKey.y
                    selectedId=id; onSelect(id); render(false)
                }
                MotionEvent.ACTION_MOVE -> {
                    val id=activeId ?: return true
                    val index=event.findPointerIndex(activePointer)
                    val frame=LayoutGeometry.fit(width,height,state.layout.orientation)
                    if (index>=0 && frame.width>0 && frame.height>0) {
                        val dx = (event.getX(index)-startTouchX)/frame.width
                        val dy = (event.getY(index)-startTouchY)/frame.height
                        if (resizing) { resize(dx, dy); return true }
                        state.moveBy(dx,dy,snap)
                        val moved=state.layout.buttons.first { it.id==id }
                        keys[id]?.apply {
                            translationX=(moved.x-startX)*frame.width
                            translationY=(moved.y-startY)*frame.height
                        }
                        render(false)
                    }
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP, MotionEvent.ACTION_CANCEL -> {
                    if (activeId != null && (event.actionMasked==MotionEvent.ACTION_CANCEL ||
                            event.getPointerId(event.actionIndex)==activePointer)) {
                        if (resizing && event.actionMasked != MotionEvent.ACTION_CANCEL) {
                            val frame = LayoutGeometry.fit(width, height, state.layout.orientation)
                            if (frame.width > 0 && frame.height > 0) {
                                resize((event.getX(event.actionIndex) - startTouchX) / frame.width,
                                    (event.getY(event.actionIndex) - startTouchY) / frame.height)
                            }
                        }
                        state.finishDrag(event.actionMasked!=MotionEvent.ACTION_CANCEL)
                        keys[activeId]?.apply { translationX=0f; translationY=0f }
                        activeId=null; activePointer=-1; render()
                    }
                }
            }
            return true
        }
        fun render(relayout: Boolean = true) {
            val overlaps=state.layout.overlappingIds()
            state.layout.buttons.forEach { b ->
                val view=keys[b.id] ?: return@forEach
                view.backgroundTintList=ColorStateList.valueOf(if (b.id in overlaps) Color.rgb(150,59,62) else if (selectedId==b.id) accent else surface)
                view.setTextColor(if (selectedId==b.id && b.id !in overlaps) backgroundColor else foregroundColor)
            }
            if (relayout) requestLayout()
            invalidate()
        }
        override fun onMeasure(widthMeasureSpec: Int,heightMeasureSpec: Int) {
            val w=MeasureSpec.getSize(widthMeasureSpec); val h=MeasureSpec.getSize(heightMeasureSpec)
            setMeasuredDimension(w,h)
            val frame=LayoutGeometry.fit(w,h,state.layout.orientation)
            state.layout.buttons.forEach { b -> keys[b.id]?.measure(
                MeasureSpec.makeMeasureSpec((b.width*frame.width).toInt(),MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec((b.height*frame.height).toInt(),MeasureSpec.EXACTLY)) }
        }
        override fun onLayout(changed:Boolean,left:Int,top:Int,right:Int,bottom:Int) {
            val f=LayoutGeometry.fit(width,height,state.layout.orientation)
            state.layout.buttons.forEach { b -> keys[b.id]?.let { view ->
                val x=(f.left+b.x*f.width).toInt(); val y=(f.top+b.y*f.height).toInt()
                view.layout(x,y,x+view.measuredWidth,y+view.measuredHeight)
            } }
        }
    }
    private inner class PadView(private val token: Long, private val layout: PadLayout) : android.widget.FrameLayout(this@MainActivity) {
        private val keys = linkedMapOf<String, Button>()
        private val touches = mutableMapOf<Int, String>()
        private val mapping = layout.buttons.associate { it.id to KeyCatalog.usages.getValue(it.key) }
        init {
            isMotionEventSplittingEnabled = true
            layout.buttons.forEachIndexed { index, item ->
                val id=item.id; val label=item.label
                val key = button(label) {}.apply {
                    textSize = if (id == "space") 24f else 32f
                    contentDescription = mapOf("up" to "方向上", "left" to "方向左", "down" to "方向下", "right" to "方向右", "space" to "空格")[id] ?: item.label
                    setPadding(0, 0, 0, 0)
                    // Accessibility activation is a short, bounded tap, never a latched key.
                    setOnClickListener {
                        val pointer = 10000 + index
                        connection.engine.down(token, pointer, id)
                        postDelayed({ connection.engine.up(token, pointer); paintKeys() }, 80)
                        paintKeys()
                    }
                    @SuppressLint("ClickableViewAccessibility")
                    setOnTouchListener { _, event ->
                        val pointer = event.getPointerId(event.actionIndex)
                        when (event.actionMasked) {
                            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> {
                                val result = connection.engine.down(token, pointer, id)
                                if (result == KeyboardEngine.Result.ACCEPTED) {
                                    touches[pointer] = id
                                    if (vibrateEnabled) vibrate()
                                } else if (result == KeyboardEngine.Result.ROLLOVER_LIMIT) toast("已达到 6 个普通键上限")
                            }
                            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> {
                                connection.engine.up(token, pointer); touches.remove(pointer)
                            }
                            MotionEvent.ACTION_CANCEL -> touches.filterValues { it == id }.keys.toList().forEach {
                                connection.engine.up(token, it); touches.remove(it)
                            }
                        }
                        paintKeys(); true
                    }
                }
                keys[id] = key; addView(key)
            }
        }
        private fun paintKeys() {
            keys.forEach { (id, key) ->
                val pressed = mapping[id] in connection.engine.pressedUsages
                key.isPressed = pressed
                key.backgroundTintList = ColorStateList.valueOf(if (pressed) accent else surface)
                key.setTextColor(if (pressed) backgroundColor else foregroundColor)
                if (Build.VERSION.SDK_INT >= 30) key.stateDescription = if (pressed) "已按下" else "已释放"
            }
        }
        fun clearVisuals() { touches.clear(); paintKeys() }
        override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
            val w = MeasureSpec.getSize(widthMeasureSpec)
            val h = MeasureSpec.getSize(heightMeasureSpec)
            setMeasuredDimension(w, h)
            val frame=LayoutGeometry.fit(w,h,layout.orientation)
            keys.values.forEachIndexed { i, view ->
                val p = layout.buttons[i]
                view.measure(MeasureSpec.makeMeasureSpec((p.width*frame.width).toInt(), MeasureSpec.EXACTLY),
                    MeasureSpec.makeMeasureSpec((p.height*frame.height).toInt(), MeasureSpec.EXACTLY))
            }
        }
        override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
            val frame=LayoutGeometry.fit(width,height,layout.orientation)
            keys.values.forEachIndexed { i, view ->
                val p=layout.buttons[i]
                val x=(frame.left+p.x*frame.width).toInt(); val y=(frame.top+p.y*frame.height).toInt()
                view.layout(x,y,x+view.measuredWidth,y+view.measuredHeight)
            }
        }
    }
    private fun toast(message: String) = Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    private fun vibrate() {
        vibrator?.vibrate(VibrationEffect.createOneShot(20, VibrationEffect.DEFAULT_AMPLITUDE))
    }
    override fun onResume() {
        super.onResume()
        webView?.onResume()
        resumed = true
        connection.onResume()
        autoReconnectPending = prefs.getString("lastDevice", null) != null
        maybeAutoReconnect()
    }
    override fun onPause() {
        webView?.onPause()
        resumed = false
        connection.onPause()
        if (controlling) showHome()
        super.onPause()
    }
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (::connection.isInitialized && controlling) {
            if (!hasFocus) {
                connection.engine.closeSession()
                pad?.clearVisuals()
            } else if (resumed && connection.engine.connected &&
                (connection.engine.session == null || displayedDirection != orientation())) showController()
        }
    }
    @Deprecated("M0 uses platform Activity back navigation")
    override fun onBackPressed() { if (controlling || editing) showHome() else super.onBackPressed() }
    override fun onDestroy() { stopPairing(); webView?.destroy(); connection.close(); super.onDestroy() }
}
