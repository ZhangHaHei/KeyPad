package com.keypad.keyboard

/** Stored actions use existing key names, e.g. CTRL+WHEEL_UP or CTRL+SHIFT+Z. */
object TouchpadAction {
    private val modifiers = setOf("CTRL", "SHIFT", "ALT", "WIN", "RIGHT_CTRL", "RIGHT_SHIFT", "RIGHT_ALT", "RIGHT_WIN")
    fun keys(action: String): List<String> {
        if (action.isEmpty()) return emptyList()
        val keys = action.split('+')
        require(keys.size in 1..5 && keys.distinct().size == keys.size && keys.all { it in KeyCatalog.usages }) { "手势动作无效" }
        require(keys.none { KeyCatalog.isMouse(KeyCatalog.usages.getValue(it)) }) { "请使用拖拽开关控制鼠标保持" }
        if (keys.size > 1) {
            require(keys.dropLast(1).all { it in modifiers } && keys.last() !in modifiers) { "组合动作应由修饰键和一个按键或滚轮组成" }
            require(!KeyCatalog.isConsumer(KeyCatalog.usages.getValue(keys.last()))) { "媒体键请单独使用" }
        }
        return keys
    }
}
