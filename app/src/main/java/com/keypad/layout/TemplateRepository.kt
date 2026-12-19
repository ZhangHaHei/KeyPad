package com.keypad.layout

import android.content.Context
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException
import java.util.UUID

class TemplateRepository(context: Context) {
    data class Template(val id: String, val name: String, val variants: Map<String, PadLayout>)
    private val file = AtomicFile(File(context.filesDir, "templates.json"))
    fun load(): List<Template> = try {
        val raw = file.openRead().bufferedReader().use { it.readText() }
        require(raw.length < LayoutRepository.MAX_COLLECTION_CHARS) { "模板文件过大" }
        val root = JSONObject(raw); require(root.getInt("version") == 1)
        val items = root.getJSONArray("items"); require(items.length() <= 128)
        (0 until items.length()).map { i ->
            val item = items.getJSONObject(i)
            Template(item.getString("id"), item.getString("name"), LayoutRepository.decode(item.getJSONObject("layout").toString(), true))
        }.also { itemsList -> validate(itemsList) }
    } catch (_: FileNotFoundException) {
        listOf("方向键", "WASD", "阅读", "触控板＋常用按键", "触控板＋音量", "空白", "鼠标触控板").mapIndexed { index, name ->
            Template("builtin-$index", name, listOf("portrait", "landscape").associateWith {
                when (index) { 1 -> PadLayout.wasd(it); 2 -> PadLayout.reading(it); 3 -> PadLayout.touchpad(it)
                    4 -> PadLayout.touchpad(it, true); 5 -> PadLayout.empty(it); 6 -> PadLayout.mouse(it)
                    else -> PadLayout.default(it) }
            })
        }
    }
    private fun validate(items: List<Template>) {
        require(items.size <= 128 && items.map { it.id }.distinct().size == items.size) { "模板数量或标识无效" }
        items.forEach { require(it.id.isNotBlank() && it.id.length <= 80 && it.name.isNotBlank() && it.name.length <= 40) { "模板名称应为 1 至 40 个字符" }
            require(PadLayout.validateVariants(it.variants) == null) { "模板布局无效" } }
    }
    fun save(items: List<Template>) {
        validate(items)
        val raw = JSONObject().put("version", 1).put("items", JSONArray().apply {
            items.forEach { put(JSONObject().put("id", it.id).put("name", it.name).put("layout", JSONObject(LayoutRepository.encode(it.variants)))) }
        }).toString()
        require(raw.length < LayoutRepository.MAX_COLLECTION_CHARS) { "模板集合过大" }
        val stream = file.startWrite()
        try { stream.write(raw.toByteArray(Charsets.UTF_8)); file.finishWrite(stream) }
        catch (error: Exception) { file.failWrite(stream); throw error }
    }
    fun snapshot(name: String, variants: Map<String, PadLayout>) = Template(UUID.randomUUID().toString(), name,
        LayoutRepository.decode(LayoutRepository.encode(variants), true))
}
