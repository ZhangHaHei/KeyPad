package com.keypad.layout

/** The editor, offline preview and HID controller use the exact same content frame. */
data class LayoutGeometry(val left: Float, val top: Float, val width: Float, val height: Float) {
    companion object {
        fun fit(width: Int, height: Int, orientation: String): LayoutGeometry =
            // Fill the whole view so keys use all available space. The editor and HID controller
            // share this frame, so they stay in sync regardless of screen aspect ratio.
            LayoutGeometry(0f, 0f, width.toFloat(), height.toFloat())
    }
}
