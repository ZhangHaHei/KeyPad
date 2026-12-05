package com.keypad.keyboard

object KeyCatalog {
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
    }
    val fiveKeys = linkedMapOf("up" to 0x52, "left" to 0x50, "down" to 0x51, "right" to 0x4F, "space" to 0x2C)
}
