package com.keypad.layout

import org.junit.Assert.*
import org.junit.Test

class TouchpadLayoutTest {
    @Test fun templatesHaveValidDistinctPortraitAndLandscapeGeometryWithoutOverlap() {
        for (volume in listOf(false,true)) {
            val variants=listOf("portrait","landscape").associateWith { PadLayout.touchpad(it,volume) }
            assertNull(PadLayout.validateVariants(variants))
            val portrait=variants.getValue("portrait");val landscape=variants.getValue("landscape")
            assertEquals(1,portrait.buttons.count { it.kind=="touchpad" })
            assertNotEquals(portrait.buttons.first().width,landscape.buttons.first().width)
            for (layout in variants.values) for (i in layout.buttons.indices) for (j in i+1 until layout.buttons.size) {
                val a=layout.buttons[i];val b=layout.buttons[j]
                assertFalse("template controls overlap", a.x<b.x+b.width && a.x+a.width>b.x && a.y<b.y+b.height && a.y+a.height>b.y)
            }
            if (volume) {
                assertEquals("horizontal",portrait.buttons.first { it.kind=="relative_slider" }.slider!!.axis)
                assertEquals("vertical",landscape.buttons.first { it.kind=="relative_slider" }.slider!!.axis)
            }
        }
    }
    @Test fun advancedConfigurationValidatesBindingsAndSharesThemBetweenOrientations() {
        val config=TouchpadConfig(longPressToDrag=true,pinchEnabled=true,pinchOut="CTRL+SHIFT+Z")
        assertNull(config.validate())
        assertEquals(setOf("pinchOut", "pinchIn"),config.actions().keys)
        assertNotNull(config.copy(pinchOut="A+B").validate())
        val p=pad().copy(touchpad=config)
        assertNotNull(PadLayout.validateVariants(mapOf("portrait" to PadLayout("portrait",listOf(p)),
            "landscape" to PadLayout("landscape",listOf(p.copy(touchpad=config.copy(pointerAcceleration=true)))))))
    }
    private fun pad() = PadKey("pad", "鼠标触控板", "", .02f, .02f, .85f, .7f,
        kind = "touchpad", touchpad = TouchpadConfig())

    @Test fun defaultsAndSensitivityBoundariesAreValid() {
        val config = TouchpadConfig()
        assertEquals(2.5f, config.pointerSensitivity, 0f)
        assertEquals(16f, config.scrollStepDp, 0f)
        assertTrue(config.naturalScroll && config.tapToClick && config.twoFingerRightClick && config.showMouseButtons && config.showTouchTrace)
        assertFalse(config.hapticFeedback)
        for (speed in listOf(.5f, 3f)) for (step in listOf(8f, 40f))
            assertNull(config.copy(pointerSensitivity = speed, scrollStepDp = step).validate())
        for (speed in listOf(.49f, 3.01f, Float.NaN, Float.POSITIVE_INFINITY))
            assertNotNull(config.copy(pointerSensitivity = speed).validate())
        for (step in listOf(7.99f, 40.01f, Float.NaN, Float.NEGATIVE_INFINITY))
            assertNotNull(config.copy(scrollStepDp = step).validate())
    }

    @Test fun touchpadCannotContainForeignBindingsAndOtherKindsCannotContainTouchpadConfig() {
        val valid = pad()
        assertNull(PadLayout("portrait", listOf(valid)).validate())
        for (invalid in listOf(valid.copy(touchpad = null), valid.copy(key = "SPACE"),
            valid.copy(gestures = mapOf("up" to "ENTER")), valid.copy(slider = RelativeSliderConfig()),
            valid.copy(kind = "key", key = "SPACE"), valid.copy(kind = "gesture")))
            assertNotNull(PadLayout("portrait", listOf(invalid)).validate())
        assertTrue(PadLayout.default("portrait").buttons.all { it.touchpad == null })
    }

    @Test fun orientationsShareConfigurationButKeepIndependentGeometry() {
        val portrait = pad()
        val landscape = portrait.copy(x = .1f, y = .1f, width = .6f, height = .8f)
        fun pair(other: PadKey) = mapOf("portrait" to PadLayout("portrait", listOf(portrait)),
            "landscape" to PadLayout("landscape", listOf(other)))
        assertNull(PadLayout.validateVariants(pair(landscape)))
        assertNotNull(PadLayout.validateVariants(pair(landscape.copy(label = "其他"))))
        assertNotNull(PadLayout.validateVariants(pair(landscape.copy(touchpad = TouchpadConfig(naturalScroll = false)))))
        assertNotNull(PadLayout.validateVariants(pair(landscape.copy(id = "other"))))
    }

    @Test fun mixedControlsAndDeleteUndoPreserveTouchpadConfiguration() {
        val control = pad().copy(touchpad = TouchpadConfig(pointerSensitivity = .7f, showMouseButtons = false))
        val key = PadKey("left", "鼠标左键", "MOUSE_LEFT", .1f, .1f, .2f, .2f)
        val layout = PadLayout("portrait", listOf(control, key))
        assertNull(layout.validate())
        val editor = LayoutEditorState(layout)
        assertTrue(editor.removeKey(control.id))
        assertEquals(listOf(key), editor.layout.buttons)
        editor.undo()
        assertEquals(layout, editor.layout)
        assertEquals(control.touchpad, layout.move(control.id, .1f, .2f).buttons.first().touchpad)
    }
}
