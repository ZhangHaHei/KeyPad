package com.keypad.layout

import com.keypad.keyboard.KeyCatalog
import kotlin.math.round

data class RelativeSliderConfig(
    val positive: String = "", val negative: String = "", val center: String = "",
    val step: Float = 16f, val invert: Boolean = false, val haptic: Boolean = false,
    val icon: String = "adjust", val axis: String = "vertical"
) {
    fun validate(): String? {
        if (listOf(positive, negative, center).any { it.isNotEmpty() && it !in KeyCatalog.usages })
            return "滑条动作映射无效"
        if (!step.isFinite() || step !in 4f..128f) return "滑条步长应为 4 至 128"
        if (axis !in setOf("vertical", "horizontal")) return "滑条方向无效"
        if (icon !in setOf("adjust", "volume", "scroll", "seek", "zoom", "choice")) return "滑条图标无效"
        return null
    }
}

data class PadKey(val id: String, val label: String, val key: String,
    val x: Float, val y: Float, val width: Float, val height: Float,
    val color: String = "#607254", val corner: Float = 0.2f, val opacity: Float = 1f,
    val kind: String = "key", val gestures: Map<String, String> = emptyMap(),
    val slider: RelativeSliderConfig? = null, val customColor: Boolean = false)

data class PadLayout(val orientation: String, val buttons: List<PadKey>) {
    fun validate(): String? {
        if (orientation !in listOf("portrait", "landscape")) return "布局方向无效"
        if (buttons.map { it.id }.toSet().size != buttons.size) return "按键 ID 重复"
        for (b in buttons) {
            if (b.id.isBlank() || b.id.length > 40) return "按键 ID 无效"
            when (b.kind) {
                "key" -> if (KeyCatalog.usages[b.key] == null || b.gestures.isNotEmpty() || b.slider != null) return "按键映射无效"
                "gesture" -> {
                    if (b.key.isNotEmpty() || b.slider != null) return "手势区应使用方向映射"
                    if (b.gestures.keys.any { it !in gestureDirections } ||
                        b.gestures.values.any { it !in KeyCatalog.usages }) return "手势方向映射无效"
                }
                "relative_slider" -> {
                    if (b.key.isNotEmpty() || b.gestures.isNotEmpty() || b.slider == null) return "滑条配置无效"
                    b.slider.validate()?.let { return it }
                }
                else -> return "布局元素类型无效"
            }
            if (b.label.isBlank() || b.label.length > 24) return "按键名称无效"
            if (!b.color.matches(Regex("^#[0-9a-fA-F]{6}$"))) return "按键颜色无效"
            if (!b.corner.isFinite() || b.corner < 0f || b.corner > 1f) return "按键圆角无效"
            if (!b.opacity.isFinite() || b.opacity < 0.1f || b.opacity > 1f) return "按键透明度无效"
            if (listOf(b.x,b.y,b.width,b.height).any { !it.isFinite() } || b.width <= 0 || b.height <= 0 ||
                b.x < 0 || b.y < 0 || b.x+b.width > 1.00001f || b.y+b.height > 1.00001f) return "按键超出画布"
        }
        if (overlappingIds().isNotEmpty()) return "按键重叠，请移动红色按键后再保存"
        return null
    }
    fun overlappingIds(): Set<String> = buildSet {
        for (i in buttons.indices) for (j in i+1 until buttons.size) {
            val a=buttons[i]; val b=buttons[j]
            if (a.kind != "key" || b.kind != "key") continue
            if (a.x < b.x+b.width-0.00001f && a.x+a.width > b.x+0.00001f &&
                a.y < b.y+b.height-0.00001f && a.y+a.height > b.y+0.00001f) { add(a.id); add(b.id) }
        }
    }
    fun move(id: String, x: Float, y: Float, snap: Boolean = false): PadLayout {
        if (!x.isFinite() || !y.isFinite()) return this
        fun align(v: Float) = if (snap) round(v / .025f) * .025f else v
        return copy(buttons = buttons.map { b -> if (b.id != id) b else b.copy(
            x=align(x).coerceIn(0f,1f-b.width), y=align(y).coerceIn(0f,1f-b.height)) })
    }
    companion object {
        val gestureDirections = setOf("up", "down", "left", "right")

        fun validateVariants(variants: Map<String, PadLayout>): String? {
            if (variants.keys != setOf("portrait", "landscape")) return "布局方向不完整"
            for ((direction, layout) in variants) {
                if (direction != layout.orientation) return "布局方向不一致"
                layout.validate()?.let { return (if (direction == "portrait") "竖屏：" else "横屏：") + it }
            }
            fun gestureBindings(layout: PadLayout) = layout.buttons.filter { it.kind == "gesture" }
                .associate { it.id to (it.label to it.gestures) }
            if (gestureBindings(variants.getValue("portrait")) != gestureBindings(variants.getValue("landscape")))
                return "横竖屏手势区名称或方向映射不一致"
            fun sliderBindings(layout: PadLayout) = layout.buttons.filter { it.kind == "relative_slider" }
                .associate { it.id to (it.label to it.slider?.copy(axis = "vertical")) }
            if (sliderBindings(variants.getValue("portrait")) != sliderBindings(variants.getValue("landscape")))
                return "横竖屏滑条名称或动作配置不一致"
            return null
        }

        fun default(orientation: String): PadLayout {
            require(orientation in listOf("portrait", "landscape"))
            val p = if (orientation == "landscape") listOf(
                listOf(.18f,.20f,.14f,.28f), listOf(.03f,.51f,.14f,.28f), listOf(.18f,.51f,.14f,.28f),
                listOf(.33f,.51f,.14f,.28f), listOf(.59f,.39f,.36f,.40f)
            ) else listOf(
                listOf(.36f,.15f,.28f,.18f), listOf(.05f,.36f,.28f,.18f), listOf(.36f,.36f,.28f,.18f),
                listOf(.67f,.36f,.28f,.18f), listOf(.08f,.64f,.84f,.22f)
            )
            val labels = listOf("↑","←","↓","→","Space")
            val names = listOf("ARROW_UP","ARROW_LEFT","ARROW_DOWN","ARROW_RIGHT","SPACE")
            return PadLayout(orientation, KeyCatalog.fiveKeys.keys.mapIndexed { i,id ->
                PadKey(id,labels[i],names[i],p[i][0],p[i][1],p[i][2],p[i][3],
                    color = if (id == "space") "#a6593e" else "#607254")
            })
        }
        fun wasd(orientation: String): PadLayout {
            require(orientation in listOf("portrait", "landscape"))
            val p = if (orientation == "landscape") listOf(
                listOf(.19f,.10f,.14f,.32f), listOf(.03f,.46f,.14f,.32f), listOf(.19f,.46f,.14f,.32f), listOf(.35f,.46f,.14f,.32f)
            ) else listOf(
                listOf(.36f,.05f,.28f,.18f), listOf(.04f,.26f,.28f,.18f), listOf(.36f,.26f,.28f,.18f), listOf(.68f,.26f,.28f,.18f)
            )
            val ids = listOf("w","a","s","d")
            val labels = listOf("W","A","S","D")
            val keys = listOf("W","A","S","D")
            return PadLayout(orientation, ids.mapIndexed { i,id -> PadKey(id,labels[i],keys[i],p[i][0],p[i][1],p[i][2],p[i][3]) })
        }
        fun empty(orientation: String): PadLayout {
            require(orientation in listOf("portrait", "landscape"))
            return PadLayout(orientation, emptyList())
        }
        fun reading(orientation: String): PadLayout {
            require(orientation in listOf("portrait", "landscape"))
            val p = if (orientation == "landscape") listOf(
                listOf(.10f,.25f,.38f,.50f), listOf(.52f,.25f,.38f,.50f)
            ) else listOf(
                listOf(.20f,.30f,.60f,.15f), listOf(.20f,.55f,.60f,.15f)
            )
            val ids = listOf("page_up","page_down")
            val labels = listOf("Page Up","Page Down")
            val keys = listOf("PAGE_UP","PAGE_DOWN")
            return PadLayout(orientation, ids.mapIndexed { i,id -> PadKey(id,labels[i],keys[i],p[i][0],p[i][1],p[i][2],p[i][3]) })
        }
    }
}

class LayoutEditorState(initial: PadLayout) {
    var layout = initial
        private set
    private val baseline = initial
    private val history = ArrayDeque<PadLayout>()
    private var dragStart: PadLayout? = null
    private var dragId: String? = null
    val canUndo get() = history.isNotEmpty()
    fun beginDrag(id: String): Boolean {
        if (dragStart != null || layout.buttons.none { it.id == id }) return false
        dragStart = layout; dragId = id; return true
    }
    fun moveTo(x: Float, y: Float, snap: Boolean) {
        val id = dragId ?: return
        layout = layout.move(id,x,y,snap)
    }
    fun moveBy(deltaX: Float, deltaY: Float, snap: Boolean) {
        val before = dragStart ?: return
        val id = dragId ?: return
        val key = before.buttons.first { it.id == id }
        layout = before.move(id,key.x+deltaX,key.y+deltaY,snap)
    }
    fun resizeBy(deltaWidth: Float, deltaHeight: Float, minWidth: Float, minHeight: Float) {
        val before = dragStart ?: return
        if (!deltaWidth.isFinite() || !deltaHeight.isFinite()) return
        fun extent(original: Float, delta: Float, minimum: Float, available: Float): Float {
            if (delta == 0f) return original
            // Existing small keys may keep their size on a smaller canvas.
            return (original + delta).coerceIn(minOf(minimum, original, available), available)
        }
        layout = before.copy(buttons = before.buttons.map { key ->
            if (key.id != dragId) key else key.copy(
                width = extent(key.width, deltaWidth, minWidth, 1f - key.x),
                height = extent(key.height, deltaHeight, minHeight, 1f - key.y)
            )
        })
    }
    fun finishDrag(commit: Boolean) {
        val before = dragStart ?: return
        if (!commit) layout=before else if (before != layout) remember(before)
        dragStart=null; dragId=null
    }
    fun nudge(id: String, dx: Float, dy: Float) {
        val b=layout.buttons.find { it.id==id } ?: return
        if (beginDrag(id)) { moveTo(b.x+dx,b.y+dy,false); finishDrag(true) }
    }
    fun reset() {
        finishDrag(false)
        if (baseline != layout) { remember(layout); layout=baseline }
    }
    fun undo() { finishDrag(false); if (history.isNotEmpty()) layout=history.removeLast() }
    fun addKey(key: PadKey): Boolean {
        if (layout.buttons.any { it.id == key.id }) return false
        finishDrag(false)
        remember(layout)
        layout = layout.copy(buttons = layout.buttons + key)
        return true
    }
    fun removeKey(id: String): Boolean {
        if (layout.buttons.none { it.id == id }) return false
        finishDrag(false)
        remember(layout)
        layout = layout.copy(buttons = layout.buttons.filter { it.id != id })
        return true
    }
    fun setKeyValue(id: String, key: String): Boolean {
        if (KeyCatalog.usages[key] == null) return false
        val current = layout.buttons.firstOrNull { it.id == id } ?: return false
        if (current.kind != "key") return false
        if (current.key == key) return false
        finishDrag(false)
        remember(layout)
        layout = layout.copy(buttons = layout.buttons.map { if (it.id == id) it.copy(key = key) else it })
        return true
    }
    fun setGestureMapping(id: String, direction: String, key: String): Boolean {
        if (direction !in PadLayout.gestureDirections || (key.isNotEmpty() && key !in KeyCatalog.usages)) return false
        val current = layout.buttons.firstOrNull { it.id == id && it.kind == "gesture" } ?: return false
        val replacement = if (key.isEmpty()) current.gestures - direction else current.gestures + (direction to key)
        if (replacement == current.gestures) return false
        finishDrag(false)
        remember(layout)
        layout = layout.copy(buttons = layout.buttons.map {
            if (it.id == id) it.copy(gestures = replacement) else it
        })
        return true
    }
    fun setLabel(id: String, label: String): Boolean {
        if (label.isBlank() || label.length > 24) return false
        val current = layout.buttons.firstOrNull { it.id == id } ?: return false
        if (current.label == label) return false
        finishDrag(false)
        remember(layout)
        layout = layout.copy(buttons = layout.buttons.map { if (it.id == id) it.copy(label = label) else it })
        return true
    }
    fun setStyle(id: String, color: String, corner: Float, opacity: Float, customColor: Boolean? = null): Boolean {
        if (!color.matches(Regex("^#[0-9a-fA-F]{6}$"))) return false
        if (!corner.isFinite() || corner < 0f || corner > 1f) return false
        if (!opacity.isFinite() || opacity < 0.1f || opacity > 1f) return false
        val current = layout.buttons.firstOrNull { it.id == id } ?: return false
        val overrideColor = customColor ?: current.customColor
        if (current.color == color && current.corner == corner && current.opacity == opacity && current.customColor == overrideColor) return false
        finishDrag(false)
        remember(layout)
        layout = layout.copy(buttons = layout.buttons.map {
            if (it.id == id) it.copy(color = color, corner = corner, opacity = opacity, customColor = overrideColor) else it
        })
        return true
    }
    private fun remember(value: PadLayout) { if (history.size == 50) history.removeFirst(); history.addLast(value) }
}
