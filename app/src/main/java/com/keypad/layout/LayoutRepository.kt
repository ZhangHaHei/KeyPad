package com.keypad.layout

import com.keypad.keyboard.ActionStep
import android.content.Context
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException

class LayoutRepository(context: Context) {
    private val baseFile = File(context.filesDir, "five-key-layouts.json")
    private val file = AtomicFile(baseFile)
    var warning: String? = null
        private set
    private fun single(variants: Map<String, PadLayout> = defaults()) =
        LayoutCollection.legacy("默认五键", mapOf("默认五键" to variants))

    fun load(): LayoutCollection = try {
        val raw = file.openRead().bufferedReader().use { it.readText() }
        decodeCollection(raw)
    } catch (_: FileNotFoundException) {
        LayoutCollection.legacy("默认五键", mapOf("默认五键" to defaults(),
            "鼠标触控板" to listOf("portrait", "landscape").associateWith { PadLayout.mouse(it) }))
    }
      catch (_: Exception) {
          val source = if (baseFile.exists()) baseFile else File(baseFile.path + ".bak")
          val copied = runCatching {
              source.copyTo(File(baseFile.parentFile, "five-key-layouts.damaged-${System.currentTimeMillis()}.json"))
          }.isSuccess
          warning = if (copied) "布局读取失败，已临时显示默认布局；原文件已留存供恢复" else
              "布局读取失败，已临时显示默认布局；请先备份原文件"
          single()
      }

    fun save(collection: LayoutCollection) {
        val data = encodeCollection(collection)
        val stream = file.startWrite()
        try { stream.write(data.toByteArray(Charsets.UTF_8)); file.finishWrite(stream); warning = null }
        catch (e: Exception) { file.failWrite(stream); throw e }
    }
    companion object {
        const val MAX_COLLECTION_CHARS = 2_000_000
        private const val MAX_PROFILE_CHARS = 64_000
        fun defaults() = listOf("portrait","landscape").associateWith { PadLayout.default(it) }

        fun encodeCollection(collection: LayoutCollection): String {
            require(collection.selected in collection.profiles)
            require(collection.profiles.size <= 256) { "布局数量不能超过 256 套" }
            val entries = JSONObject()
            collection.profiles.forEach { (id, variants) ->
                val name = collection.nameOf(id)
                require(id.isNotBlank() && id.length <= 80) { "布局 ID 无效" }
                require(name.isNotBlank() && name.length <= 40) { "布局名称应为 1 至 40 个字符" }
                require(PadLayout.validateVariants(variants) == null) { PadLayout.validateVariants(variants) ?: "无效布局" }
                val encoded = encode(variants)
                require(encoded.length < MAX_PROFILE_CHARS) { "布局「$name」过大，无法安全保存" }
                entries.put(id, JSONObject(encoded))
            }
            val result = JSONObject().put("version", 8).put("selected", collection.selected).put("names", JSONObject(collection.profiles.keys.associateWith { collection.nameOf(it) })).put("profiles", entries).toString()
            require(result.length < MAX_COLLECTION_CHARS) { "布局集合过大，无法安全保存" }
            return result
        }

        fun decodeCollection(raw: String, onSkippedControl: () -> Unit = {}): LayoutCollection {
            require(raw.length < MAX_COLLECTION_CHARS) { "布局文件过大" }
            val root = JSONObject(raw)
            return when (root.getInt("version")) {
                1 -> LayoutCollection.legacy("默认五键", mapOf("默认五键" to decode(raw, true, onSkippedControl)))
                2, 3, 4, 5, 6, 7, 8 -> {
                    val entries = root.getJSONObject("profiles")
                    require(entries.length() in 1..256) { "布局数量无效" }
                    val profiles = entries.keys().asSequence().associateWith { name ->
                        require(name.isNotBlank() && name.length <= 80) { "布局标识无效" }
                        decode(entries.getJSONObject(name).toString(), true, onSkippedControl)
                    }
                    val selected = root.getString("selected")
                    require(selected in profiles)
                    if (root.getInt("version") < 6) LayoutCollection.legacy(selected, profiles)
                    else {
                        val labels = root.getJSONObject("names")
                        val names = profiles.keys.associateWith { labels.getString(it).also { name ->
                            require(name.isNotBlank() && name.length <= 40) { "布局名称无效" }
                        } }
                        LayoutCollection(selected, profiles, names)
                    }
                }
                else -> error("不支持的布局版本")
            }
        }

        fun encode(layouts: Map<String, PadLayout>): String = JSONObject().put("version",7).apply {
            layouts.forEach { (orientation,layout) -> put(orientation, JSONArray().apply {
                layout.buttons.forEach { b -> put(JSONObject().put("id",b.id).put("label",b.label).put("key",b.key)
                    .put("x",b.x.toDouble()).put("y",b.y.toDouble()).put("width",b.width.toDouble()).put("height",b.height.toDouble())
                    .put("color",b.color).put("corner",b.corner.toDouble()).put("opacity",b.opacity.toDouble()).put("customColor",b.customColor)
                    .put("kind", b.kind).put("gestures", JSONObject(b.gestures)).apply {
                        if (b.actions.isNotEmpty()) put("actions", actionsJson(b.actions))
                        b.touchpad?.let { put("touchpad", touchpadJson(it)) }
                        b.slider?.let { slider ->
                            put("slider", JSONObject().put("positive", slider.positive).put("negative", slider.negative)
                                .put("center", slider.center).put("step", slider.step.toDouble())
                                .put("invert", slider.invert).put("haptic", slider.haptic)
                                .put("icon", slider.icon).put("axis", slider.axis))
                        }
                    }) }
            }) }
        }.toString()
        fun actionsJson(steps: List<ActionStep>) = JSONArray().apply {
            steps.forEach { put(JSONObject().put("action", it.action).put("holdMs", it.holdMs).put("delayMs", it.delayMs)) }
        }
        fun decodeActions(array: JSONArray): List<ActionStep> {
            require(array.length() in 1..32) { "动作应包含 1 至 32 个步骤" }
            return (0 until array.length()).map { i ->
                val step = array.getJSONObject(i)
                for (field in listOf("holdMs", "delayMs")) if (step.has(field)) require(step.get(field) is Number && step.getDouble(field) == step.getInt(field).toDouble())
                ActionStep(step.getString("action"), step.optInt("holdMs", 60), step.optInt("delayMs", 100))
            }.also { require(ActionStep.validate(it) == null) { ActionStep.validate(it) ?: "动作无效" } }
        }

        fun touchpadJson(config: TouchpadConfig) = JSONObject()
            .put("pointerSensitivity", config.pointerSensitivity.toDouble()).put("scrollStepDp", config.scrollStepDp.toDouble())
            .put("naturalScroll", config.naturalScroll).put("tapToClick", config.tapToClick)
            .put("twoFingerRightClick", config.twoFingerRightClick).put("showMouseButtons", config.showMouseButtons)
            .put("hapticFeedback", config.hapticFeedback).put("showTouchTrace", config.showTouchTrace)
            .put("longPressToDrag", config.longPressToDrag).put("horizontalScroll", config.horizontalScroll)
            .put("pointerAcceleration", config.pointerAcceleration).put("pinchEnabled", config.pinchEnabled)
            .put("pinchOut", config.pinchOut).put("pinchIn", config.pinchIn)

        fun decodeTouchpad(config: JSONObject): TouchpadConfig {
            for (name in listOf("pointerSensitivity", "scrollStepDp"))
                require(!config.has(name) || config.get(name) is Number) { "触控板参数应为数值" }
            for (name in listOf("naturalScroll", "tapToClick", "twoFingerRightClick", "showMouseButtons", "hapticFeedback", "showTouchTrace",
                "longPressToDrag", "doubleTapToDrag", "horizontalScroll", "pointerAcceleration", "pinchEnabled"))
                require(!config.has(name) || config.get(name) is Boolean) { "触控板参数应为开关" }
            for (name in listOf("pinchOut", "pinchIn")) require(!config.has(name) || config.get(name) is String) { "手势动作应为按键名称" }
            return TouchpadConfig(config.optDouble("pointerSensitivity", 2.5).toFloat(), config.optDouble("scrollStepDp", 16.0).toFloat(),
                config.optBoolean("naturalScroll", true), config.optBoolean("tapToClick", true), config.optBoolean("twoFingerRightClick", true),
                config.optBoolean("showMouseButtons", true), config.optBoolean("hapticFeedback", false), config.optBoolean("showTouchTrace", true),
                config.optBoolean("longPressToDrag", config.optBoolean("doubleTapToDrag", false)), config.optBoolean("horizontalScroll", true),
                config.optBoolean("pointerAcceleration", false), config.optBoolean("pinchEnabled", false),
                config.optString("pinchOut", "CTRL+WHEEL_UP"), config.optString("pinchIn", "CTRL+WHEEL_DOWN"))
        }

        fun decode(raw: String, validate: Boolean, onSkippedControl: () -> Unit = {}): Map<String, PadLayout> {
            require(raw.length < MAX_PROFILE_CHARS) { "布局文件过大" }
            val root=JSONObject(raw); require(root.getInt("version") in setOf(1, 3, 4, 5, 6, 7)) { "不支持的布局版本" }
            val variants = defaults().keys.associateWith { orientation ->
                val a=root.getJSONArray(orientation)
                PadLayout(orientation, (0 until a.length()).mapNotNull { index ->
                    val b=a.getJSONObject(index)
                    // Retired in 1.10.2: discard only text controls, preserving the rest of the layout.
                    if (b.optString("kind", "key") == "text") {
                        onSkippedControl()
                        return@mapNotNull null
                    }
                    val mapping = if (b.has("gestures")) b.getJSONObject("gestures") else JSONObject()
                    val gestures = mapping.keys().asSequence().associateWith { direction -> mapping.getString(direction) }
                    val slider = if (!b.has("slider") || b.isNull("slider")) null else {
                        val config = b.getJSONObject("slider")
                        for (name in listOf("positive", "negative", "center", "icon", "axis")) {
                            require(!config.has(name) || config.get(name) is String) { "滑条 $name 应为文字" }
                        }
                        for (name in listOf("invert", "haptic")) {
                            require(!config.has(name) || config.get(name) is Boolean) { "滑条 $name 应为开关" }
                        }
                        require(!config.has("step") || config.get("step") is Number) { "滑条步长应为数值" }
                        RelativeSliderConfig(
                            positive = config.optString("positive", ""),
                            negative = config.optString("negative", ""),
                            center = config.optString("center", ""),
                            step = config.optDouble("step", 16.0).toFloat(),
                            invert = config.optBoolean("invert", false),
                            haptic = config.optBoolean("haptic", false),
                            icon = config.optString("icon", "adjust"),
                            axis = config.optString("axis", "vertical")
                        )
                    }
                    require(!b.has("customColor") || b.get("customColor") is Boolean) { "自定义颜色标记应为开关" }
                    PadKey(b.getString("id"),b.getString("label"),b.getString("key"),b.getDouble("x").toFloat(),
                        b.getDouble("y").toFloat(),b.getDouble("width").toFloat(),b.getDouble("height").toFloat(),
                        b.optString("color", "#223a49"), b.optDouble("corner", 0.2).toFloat(), b.optDouble("opacity", 1.0).toFloat(),
                        b.optString("kind", "key"), gestures, slider, b.optBoolean("customColor", false),
                        if (b.has("touchpad") && !b.isNull("touchpad")) decodeTouchpad(b.getJSONObject("touchpad")) else null,
                        if (b.has("actions")) decodeActions(b.getJSONArray("actions")) else emptyList())
                })
            }
            if (validate) require(PadLayout.validateVariants(variants) == null) { PadLayout.validateVariants(variants) ?: "无效布局" }
            return variants
        }
    }
}
