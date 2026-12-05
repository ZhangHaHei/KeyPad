package com.keypad.layout

import android.content.Context
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException

class LayoutRepository(context: Context) {
    private val file = AtomicFile(File(context.filesDir, "five-key-layouts.json"))
    var warning: String? = null
        private set
    fun load(): Map<String, PadLayout> = try {
        decode(file.openRead().bufferedReader().use { it.readText() }, validate = true)
    } catch (_: FileNotFoundException) { defaults() }
      catch (_: Exception) { warning="布局文件损坏，暂时使用默认布局；保存可修复"; defaults() }
    fun save(layouts: Map<String, PadLayout>) {
        require(layouts.keys == defaults().keys) { "布局方向不完整" }
        layouts.forEach { (orientation, layout) ->
            require(orientation == layout.orientation) { "布局方向不一致" }
            require(layout.validate() == null) { layout.validate() ?: "无效布局" }
        }
        val stream = file.startWrite()
        try { stream.write(encode(layouts).toByteArray(Charsets.UTF_8)); file.finishWrite(stream) }
        catch (e: Exception) { file.failWrite(stream); throw e }
    }
    companion object {
        fun defaults() = listOf("portrait","landscape").associateWith { PadLayout.default(it) }
        fun encode(layouts: Map<String, PadLayout>): String = JSONObject().put("version",1).apply {
            layouts.forEach { (orientation,layout) -> put(orientation, JSONArray().apply {
                layout.buttons.forEach { b -> put(JSONObject().put("id",b.id).put("label",b.label).put("key",b.key)
                    .put("x",b.x.toDouble()).put("y",b.y.toDouble()).put("width",b.width.toDouble()).put("height",b.height.toDouble())) }
            }) }
        }.toString()
        fun decode(raw: String, validate: Boolean): Map<String, PadLayout> {
            require(raw.length < 64_000) { "布局文件过大" }
            val root=JSONObject(raw); require(root.getInt("version")==1) { "不支持的布局版本" }
            return defaults().keys.associateWith { orientation ->
                val a=root.getJSONArray(orientation); require(a.length()==5)
                PadLayout(orientation, (0 until a.length()).map { index ->
                    val b=a.getJSONObject(index)
                    PadKey(b.getString("id"),b.getString("label"),b.getString("key"),b.getDouble("x").toFloat(),
                        b.getDouble("y").toFloat(),b.getDouble("width").toFloat(),b.getDouble("height").toFloat())
                }).also { if (validate) require(it.validate()==null) { it.validate() ?: "无效布局" } }
            }
        }
    }
}
