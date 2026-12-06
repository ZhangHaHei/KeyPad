package com.keypad.layout

import android.content.Context
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException

data class LayoutCollection(
    val selected: String,
    val profiles: Map<String, Map<String, PadLayout>>
) {
    val current get() = profiles.getValue(selected)
    fun replaceCurrent(variants: Map<String, PadLayout>) =
        copy(profiles = profiles + (selected to variants))
}

class LayoutRepository(context: Context) {
    private val file = AtomicFile(File(context.filesDir, "five-key-layouts.json"))
    var warning: String? = null
        private set
    private fun single(variants: Map<String, PadLayout> = defaults()) =
        LayoutCollection("默认五键", mapOf("默认五键" to variants))

    fun load(): LayoutCollection = try {
        val raw = file.openRead().bufferedReader().use { it.readText() }
        decodeCollection(raw)
    } catch (_: FileNotFoundException) { single() }
      catch (_: Exception) { warning="布局文件损坏，暂时使用默认布局；保存可修复"; single() }

    fun save(collection: LayoutCollection) {
        val data = encodeCollection(collection)
        val stream = file.startWrite()
        try { stream.write(data.toByteArray(Charsets.UTF_8)); file.finishWrite(stream); warning = null }
        catch (e: Exception) { file.failWrite(stream); throw e }
    }
    companion object {
        fun defaults() = listOf("portrait","landscape").associateWith { PadLayout.default(it) }

        fun encodeCollection(collection: LayoutCollection): String {
            require(collection.selected in collection.profiles)
            val entries = JSONObject()
            collection.profiles.forEach { (name, variants) ->
                require(PadLayout.validateVariants(variants) == null) { PadLayout.validateVariants(variants) ?: "无效布局" }
                entries.put(name, JSONObject(encode(variants)))
            }
            return JSONObject().put("version", 3).put("selected", collection.selected).put("profiles", entries).toString()
        }

        fun decodeCollection(raw: String): LayoutCollection {
            val root = JSONObject(raw)
            return when (root.getInt("version")) {
                1 -> LayoutCollection("默认五键", mapOf("默认五键" to decode(raw, validate = true)))
                2, 3 -> {
                    val entries = root.getJSONObject("profiles")
                    val profiles = entries.keys().asSequence().associateWith { name ->
                        decode(entries.getJSONObject(name).toString(), validate = true)
                    }
                    val selected = root.getString("selected")
                    require(selected in profiles)
                    LayoutCollection(selected, profiles)
                }
                else -> error("不支持的布局版本")
            }
        }

        fun encode(layouts: Map<String, PadLayout>): String = JSONObject().put("version",3).apply {
            layouts.forEach { (orientation,layout) -> put(orientation, JSONArray().apply {
                layout.buttons.forEach { b -> put(JSONObject().put("id",b.id).put("label",b.label).put("key",b.key)
                    .put("x",b.x.toDouble()).put("y",b.y.toDouble()).put("width",b.width.toDouble()).put("height",b.height.toDouble())
                    .put("color",b.color).put("corner",b.corner.toDouble()).put("opacity",b.opacity.toDouble())
                    .put("kind", b.kind).put("gestures", JSONObject(b.gestures))) }
            }) }
        }.toString()
        fun decode(raw: String, validate: Boolean): Map<String, PadLayout> {
            require(raw.length < 64_000) { "布局文件过大" }
            val root=JSONObject(raw); require(root.getInt("version") in setOf(1, 3)) { "不支持的布局版本" }
            val variants = defaults().keys.associateWith { orientation ->
                val a=root.getJSONArray(orientation)
                PadLayout(orientation, (0 until a.length()).map { index ->
                    val b=a.getJSONObject(index)
                    val mapping = if (b.has("gestures")) b.getJSONObject("gestures") else JSONObject()
                    val gestures = mapping.keys().asSequence().associateWith { direction -> mapping.getString(direction) }
                    PadKey(b.getString("id"),b.getString("label"),b.getString("key"),b.getDouble("x").toFloat(),
                        b.getDouble("y").toFloat(),b.getDouble("width").toFloat(),b.getDouble("height").toFloat(),
                        b.optString("color", "#223a49"), b.optDouble("corner", 0.2).toFloat(), b.optDouble("opacity", 1.0).toFloat(),
                        b.optString("kind", "key"), gestures)
                })
            }
            if (validate) require(PadLayout.validateVariants(variants) == null) { PadLayout.validateVariants(variants) ?: "无效布局" }
            return variants
        }
    }
}
