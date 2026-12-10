package com.keypad.keyboard

object KeyCatalog {
    const val CONSUMER_TAG = 0x10000
    val consumerUsages = listOf(CONSUMER_TAG or 0xE9, CONSUMER_TAG or 0xEA, CONSUMER_TAG or 0xE2)
    fun isConsumer(usage: Int) = usage in consumerUsages
    const val WHEEL_UP = 0x20001
    const val WHEEL_DOWN = 0x20002
    fun isWheel(usage: Int) = usage == WHEEL_UP || usage == WHEEL_DOWN
    val usages: Map<String, Int> = buildMap {
        ('A'..'Z').forEachIndexed { i, c -> put(c.toString(), 4 + i) }
        ('1'..'9').forEachIndexed { i, c -> put(c.toString(), 0x1E + i) }
        put("0", 0x27)
        listOf("ENTER", "ESC", "BACKSPACE", "TAB", "SPACE", "MINUS", "EQUAL",
            "BRACKET_LEFT", "BRACKET_RIGHT", "BACKSLASH", "NON_US_HASH", "SEMICOLON",
            "QUOTE", "GRAVE", "COMMA", "PERIOD", "SLASH", "CAPS_LOCK")
            .forEachIndexed { i, name -> put(name, 0x28 + i) }
        (1..12).forEach { put("F$it", 0x39 + it) }
        listOf("PRINT_SCREEN", "SCROLL_LOCK", "PAUSE", "INSERT", "HOME", "PAGE_UP",
            "DELETE", "END", "PAGE_DOWN", "ARROW_RIGHT", "ARROW_LEFT", "ARROW_DOWN", "ARROW_UP",
            "NUM_LOCK", "NUM_DIVIDE", "NUM_MULTIPLY", "NUM_SUBTRACT", "NUM_ADD", "NUM_ENTER",
            "NUM_1", "NUM_2", "NUM_3", "NUM_4", "NUM_5", "NUM_6", "NUM_7", "NUM_8", "NUM_9",
            "NUM_0", "NUM_DECIMAL", "NON_US_BACKSLASH", "MENU")
            .forEachIndexed { i, name -> put(name, 0x46 + i) }
        listOf("CTRL", "SHIFT", "ALT", "WIN", "RIGHT_CTRL", "RIGHT_SHIFT", "RIGHT_ALT", "RIGHT_WIN")
            .forEachIndexed { i, name -> put(name, 0xE0 + i) }
        put("VOLUME_UP", consumerUsages[0])
        put("VOLUME_DOWN", consumerUsages[1])
        put("MUTE", consumerUsages[2])
        put("MOUSE_LEFT", MOUSE_LEFT)
        put("MOUSE_RIGHT", MOUSE_RIGHT)
        put("WHEEL_UP", WHEEL_UP)
        put("WHEEL_DOWN", WHEEL_DOWN)
    }
    const val MOUSE_LEFT = 0x30001
    const val MOUSE_RIGHT = 0x30002
    fun isMouse(usage: Int) = usage == MOUSE_LEFT || usage == MOUSE_RIGHT
    fun mouseBit(usage: Int) = when (usage) { MOUSE_LEFT -> 1; MOUSE_RIGHT -> 2; else -> 0 }
    val fiveKeys = linkedMapOf("up" to 0x52, "left" to 0x50, "down" to 0x51, "right" to 0x4F, "space" to 0x2C)

    private val labels = mapOf(
        "MOUSE_LEFT" to "鼠标左键", "MOUSE_RIGHT" to "鼠标右键",
        "VOLUME_UP" to "Volume Up", "VOLUME_DOWN" to "Volume Down", "MUTE" to "Mute",
        "WHEEL_UP" to "Wheel Up", "WHEEL_DOWN" to "Wheel Down",
        "ENTER" to "Enter", "ESC" to "Esc", "BACKSPACE" to "Backspace", "TAB" to "Tab", "SPACE" to "Space",
        "CAPS_LOCK" to "Caps Lock", "PRINT_SCREEN" to "PrtSc", "SCROLL_LOCK" to "Scroll Lock", "PAUSE" to "Pause",
        "INSERT" to "Insert", "HOME" to "Home", "PAGE_UP" to "Page Up", "DELETE" to "Delete", "END" to "End", "PAGE_DOWN" to "Page Down",
        "ARROW_RIGHT" to "→", "ARROW_LEFT" to "←", "ARROW_DOWN" to "↓", "ARROW_UP" to "↑",
        "CTRL" to "Ctrl", "SHIFT" to "Shift", "ALT" to "Alt", "WIN" to "Win",
        "RIGHT_CTRL" to "Right Ctrl", "RIGHT_SHIFT" to "Right Shift", "RIGHT_ALT" to "Right Alt", "RIGHT_WIN" to "Right Win",
        "MINUS" to "-", "EQUAL" to "=", "BRACKET_LEFT" to "[", "BRACKET_RIGHT" to "]",
        "BACKSLASH" to "\\", "NON_US_HASH" to "#", "SEMICOLON" to ";", "QUOTE" to "'",
        "GRAVE" to "`", "COMMA" to ",", "PERIOD" to ".", "SLASH" to "/",
        "NON_US_BACKSLASH" to "\\|", "MENU" to "Menu",
        "NUM_LOCK" to "Num Lock", "NUM_DIVIDE" to "Num/", "NUM_MULTIPLY" to "Num*", "NUM_SUBTRACT" to "Num-",
        "NUM_ADD" to "Num+", "NUM_ENTER" to "Num Enter", "NUM_DECIMAL" to "Num.",
        "NUM_1" to "Num1", "NUM_2" to "Num2", "NUM_3" to "Num3", "NUM_4" to "Num4", "NUM_5" to "Num5",
        "NUM_6" to "Num6", "NUM_7" to "Num7", "NUM_8" to "Num8", "NUM_9" to "Num9", "NUM_0" to "Num0"
    )

    fun displayLabel(name: String): String = labels[name] ?: name
}
