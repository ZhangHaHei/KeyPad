package com.keypad.layout

/** The editor, offline preview and HID controller use the exact same content frame. */
data class LayoutGeometry(val left: Float, val top: Float, val width: Float, val height: Float) {
    companion object {
        fun fit(width: Int, height: Int, orientation: String): LayoutGeometry {
            val aspect = if (orientation == "landscape") 16f/9f else 9f/16f
            val w = minOf(width.toFloat(), height*aspect).coerceAtLeast(0f)
            val h = w/aspect
            return LayoutGeometry((width-w)/2f,(height-h)/2f,w,h)
        }
    }
}
