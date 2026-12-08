package com.keypad.layout

import org.junit.Assert.*
import org.junit.Test

class PadLayoutTest {
    private fun slider() = PadKey(
        "level", "音量", "", .1f, .1f, .3f, .7f, kind = "relative_slider",
        slider = RelativeSliderConfig(positive = "ARROW_UP", negative = "ARROW_DOWN", center = "ENTER")
    )

    @Test fun relativeSliderValidatesActionsAndFiniteBoundedStep() {
        val valid = slider()
        assertNull(PadLayout("portrait", listOf(valid)).validate())
        val config = valid.slider!!
        val invalid = listOf(
            config.copy(positive = "NOT_A_KEY"), config.copy(negative = "NOT_A_KEY"),
            config.copy(center = "NOT_A_KEY"), config.copy(step = Float.NaN),
            config.copy(step = Float.POSITIVE_INFINITY), config.copy(step = 3.9f),
            config.copy(step = 128.1f), config.copy(axis = "diagonal"), config.copy(icon = "custom.png")
        )
        invalid.forEach { assertNotNull(PadLayout("portrait", listOf(valid.copy(slider = it))).validate()) }
        for (step in listOf(4f, 128f)) {
            assertNull(PadLayout("portrait", listOf(valid.copy(slider = config.copy(step = step)))).validate())
        }
        assertNull(PadLayout("portrait", listOf(valid.copy(slider = RelativeSliderConfig()))).validate())
    }

    @Test fun elementKindsRejectForeignConfiguration() {
        val valid = slider()
        for (invalid in listOf(
            valid.copy(slider = null),
            valid.copy(key = "SPACE"),
            valid.copy(gestures = mapOf("up" to "ENTER")),
            gesture().copy(slider = RelativeSliderConfig()),
            PadKey("space", "Space", "SPACE", .1f, .1f, .2f, .2f, slider = RelativeSliderConfig())
        )) assertNotNull(PadLayout("portrait", listOf(invalid)).validate())
        assertTrue(PadLayout.default("portrait").buttons.all { it.kind == "key" && it.slider == null })
        assertNull(PadLayout.default("portrait").validate())
    }

    @Test fun slidersShareActionsAndMetadataButAllowIndependentAxisAndGeometry() {
        val vertical = slider()
        val horizontal = vertical.copy(x = .2f, y = .3f, width = .7f, height = .2f,
            slider = vertical.slider!!.copy(axis = "horizontal"))
        val portrait = PadLayout("portrait", listOf(vertical))
        fun pair(other: PadKey) = mapOf("portrait" to portrait, "landscape" to PadLayout("landscape", listOf(other)))
        assertNull(PadLayout.validateVariants(pair(horizontal)))
        val config = horizontal.slider!!
        for (other in listOf(
            horizontal.copy(id = "different"), horizontal.copy(label = "Another"),
            horizontal.copy(slider = config.copy(positive = "PAGE_UP")),
            horizontal.copy(slider = config.copy(negative = "PAGE_DOWN")),
            horizontal.copy(slider = config.copy(center = "")),
            horizontal.copy(slider = config.copy(step = 32f)),
            horizontal.copy(slider = config.copy(invert = true)),
            horizontal.copy(slider = config.copy(haptic = true)),
            horizontal.copy(slider = config.copy(icon = "volume"))
        )) assertNotNull(PadLayout.validateVariants(pair(other)))
        assertNotNull(PadLayout.validateVariants(mapOf("portrait" to portrait,
            "landscape" to PadLayout.empty("landscape"))))
    }

    @Test fun sliderAndGestureBackgroundsCanOverlapKeysButOrdinaryKeysStillCannot() {
        val level = slider()
        val key = PadKey("space", "Space", "SPACE", .15f, .15f, .2f, .2f)
        val mixed = PadLayout("portrait", listOf(level, key, gesture()))
        assertNull(mixed.validate())
        val duplicateKey = key.copy(id = "enter", key = "ENTER")
        assertNotNull(mixed.copy(buttons = mixed.buttons + duplicateKey).validate())
        assertEquals(setOf("space", "enter"), mixed.copy(buttons = mixed.buttons + duplicateKey).overlappingIds())
    }

    private fun gesture(id: String = "pages") = PadKey(
        id, "翻页", "", .1f, .1f, .4f, .3f, kind = "gesture",
        gestures = mapOf("left" to "PAGE_DOWN", "right" to "PAGE_UP")
    )

    @Test fun mixedKeysAndGestureRegionAreValid() {
        val layout = PadLayout("portrait", listOf(
            gesture(), PadKey("space", "Space", "SPACE", .1f, .5f, .6f, .2f)
        ))
        assertNull(layout.validate())
        assertNull(layout.copy(buttons = layout.buttons.map {
            if (it.id == "space") it.copy(y = .2f) else it
        }).validate())
    }

    @Test fun lastElementCanBeDeletedAndUndone() {
        for (element in listOf(gesture(), PadKey("a", "A", "A", .1f, .1f, .2f, .2f))) {
            val original = PadLayout("portrait", listOf(element))
            val editor = LayoutEditorState(original)
            assertTrue(editor.removeKey(element.id))
            assertTrue(editor.layout.buttons.isEmpty())
            assertNull(editor.layout.validate())
            editor.undo()
            assertEquals(original, editor.layout)
        }
    }

    @Test fun gestureRegionsRejectUnknownDirectionsUsagesAndOrdinaryKeyValues() {
        val valid = gesture()
        val invalid = listOf(
            valid.copy(kind = "trackpad"),
            valid.copy(key = "SPACE"),
            valid.copy(gestures = mapOf("diagonal" to "PAGE_DOWN")),
            valid.copy(gestures = mapOf("left" to "")),
            valid.copy(gestures = mapOf("left" to "INVALID"))
        )
        invalid.forEach { assertNotNull(PadLayout("portrait", listOf(it)).validate()) }
        assertNull(PadLayout("portrait", listOf(valid.copy(gestures = emptyMap()))).validate())
        val key = PadKey("space", "Space", "SPACE", .1f, .1f, .2f, .2f)
        assertNotNull(PadLayout("portrait", listOf(key.copy(gestures = valid.gestures))).validate())
    }

    @Test fun sharedGestureMetadataAllowsIndependentGeometryAndOrdinaryKeys() {
        val region = gesture()
        val portrait = PadLayout("portrait", listOf(region))
        val landscape = PadLayout("landscape", listOf(
            region.copy(x = .4f, y = .4f, width = .5f, height = .4f),
            PadKey("enter", "Enter", "ENTER", .02f, .02f, .2f, .2f)
        ))
        assertNull(PadLayout.validateVariants(mapOf("portrait" to portrait, "landscape" to landscape)))
        for (replacement in listOf(
            region.copy(id = "other"),
            region.copy(label = "另一名称"),
            region.copy(gestures = mapOf("left" to "PAGE_UP"))
        )) {
            assertNotNull(PadLayout.validateVariants(mapOf("portrait" to portrait,
                "landscape" to PadLayout("landscape", listOf(replacement)))))
        }
        assertNotNull(PadLayout.validateVariants(mapOf("portrait" to portrait,
            "landscape" to PadLayout.empty("landscape"))))
    }

    @Test fun gestureMappingEditsCanClearAndUndoWithoutAffectingGeometry() {
        val original = gesture()
        val state = LayoutEditorState(PadLayout("portrait", listOf(original)))
        assertFalse(state.setKeyValue(original.id, "SPACE"))
        assertFalse(state.setGestureMapping(original.id, "diagonal", "SPACE"))
        assertFalse(state.setGestureMapping(original.id, "up", "INVALID"))
        assertFalse(state.canUndo)
        assertTrue(state.setGestureMapping(original.id, "up", "ENTER"))
        assertEquals(original.copy(gestures = original.gestures + ("up" to "ENTER")), state.layout.buttons.single())
        assertTrue(state.setGestureMapping(original.id, "left", ""))
        assertFalse("left" in state.layout.buttons.single().gestures)
        state.undo()
        assertEquals("PAGE_DOWN", state.layout.buttons.single().gestures["left"])
        state.undo()
        assertEquals(original, state.layout.buttons.single())
        assertFalse(state.canUndo)
    }

    @Test fun resizeUsesInitialDimensionsAndKeepsAnchorAndNeighbors() {
        val original = PadLayout.default("landscape")
        val state = LayoutEditorState(original)
        val space = original.buttons.last()
        state.beginDrag("space")
        state.resizeBy(-.1f, .05f, .05f, .05f)
        state.resizeBy(-.02f, 0f, .05f, .05f)
        state.finishDrag(true)
        assertEquals(original.buttons.dropLast(1), state.layout.buttons.dropLast(1))
        assertEquals(space.copy(width = space.width - .02f), state.layout.buttons.last())
        state.undo()
        assertEquals(original, state.layout)
        assertFalse(state.canUndo)
    }

    @Test fun resizeClampsToBoundsAndMinimumAndCanBeCancelled() {
        val original = PadLayout.default("portrait")
        val state = LayoutEditorState(original)
        state.beginDrag("space")
        state.resizeBy(8f, -2f, .1f, .12f)
        val space = state.layout.buttons.last()
        assertEquals(1f - space.x, space.width, .00001f)
        assertEquals(.12f, space.height, .00001f)
        state.finishDrag(false)
        assertEquals(original, state.layout)
        assertFalse(state.canUndo)
    }

    @Test fun expandingIntoNeighborBlocksSaveUntilShrunk() {
        val state = LayoutEditorState(PadLayout.default("landscape"))
        state.beginDrag("left")
        state.resizeBy(.2f, 0f, .05f, .05f)
        assertNotNull(state.layout.validate())
        state.resizeBy(0f, 0f, .05f, .05f)
        assertNull(state.layout.validate())
    }
    @Test fun defaultsAreValidForBothOrientations() {
        assertNull(PadLayout.default("portrait").validate())
        assertNull(PadLayout.default("landscape").validate())
    }
    @Test fun draggedKeyIsClampedToCanvas() {
        val moved=PadLayout.default("portrait").move("space",5f,-3f)
        val b=moved.buttons.last()
        assertEquals(1f-b.width,b.x,0.0001f)
        assertEquals(0f,b.y,0.0001f)
    }
    @Test fun overlappingButtonsCannotBeSaved() {
        val layout=PadLayout.default("landscape").move("up",.03f,.46f)
        assertTrue(layout.overlappingIds().containsAll(listOf("up","left")))
        assertNotNull(layout.validate())
    }
    @Test fun cancelledDragRestoresOriginalAndDoesNotCreateUndoStep() {
        val state=LayoutEditorState(PadLayout.default("portrait"))
        val original=state.layout
        assertTrue(state.beginDrag("up")); state.moveTo(.1f,.8f,false); state.finishDrag(false)
        assertEquals(original,state.layout); assertFalse(state.canUndo)
    }
    @Test fun nudgeUndoAndReset() {
        val state=LayoutEditorState(PadLayout.default("portrait"))
        val original=state.layout
        state.nudge("up",-.05f,0f); assertNotEquals(original,state.layout)
        state.undo(); assertEquals(original,state.layout)
        state.nudge("up",-.05f,0f); state.reset(); assertEquals(original,state.layout)
    }
    @Test fun rejectsUnknownKeyAndNonFiniteCoordinates() {
        val original=PadLayout.default("portrait")
        assertEquals(original,original.move("up",Float.NaN,.1f))
        assertNotNull(original.copy(buttons=original.buttons.map { if(it.id=="up") it.copy(key="NOT_A_KEY") else it }).validate())
    }
    @Test fun arbitraryNumberOfKeysWithValidUsagesIsAllowed() {
        val layout = PadLayout("portrait", listOf(
            PadKey("a", "A", "A", .1f, .1f, .2f, .2f),
            PadKey("b", "B", "B", .4f, .1f, .2f, .2f)
        ))
        assertNull(layout.validate())
    }
    @Test fun remappingAKeyToAnotherUsageIsAllowed() {
        val remapped = PadLayout.default("portrait").copy(
            buttons = PadLayout.default("portrait").buttons.map {
                if (it.id == "up") it.copy(key = "ENTER") else it
            })
        assertNull(remapped.validate())
    }
    @Test fun emptyLayoutIsAllowedButDuplicateIdsAreRejected() {
        assertNull(PadLayout("portrait", emptyList()).validate())
        val dup = PadLayout.default("portrait").copy(
            buttons = PadLayout.default("portrait").buttons.map {
                if (it.id == "up") it.copy(id = "space") else it
            })
        assertNotNull(dup.validate())
    }
    @Test fun wasdAndEmptyTemplatesAreValid() {
        assertNull(PadLayout.wasd("portrait").validate())
        assertNull(PadLayout.wasd("landscape").validate())
        assertEquals(listOf("w", "a", "s", "d"), PadLayout.wasd("portrait").buttons.map { it.id })
        assertNull(PadLayout.empty("portrait").validate())
        assertTrue(PadLayout.empty("landscape").buttons.isEmpty())
    }
    @Test fun readingTemplateIsValid() {
        assertNull(PadLayout.reading("portrait").validate())
        assertNull(PadLayout.reading("landscape").validate())
        assertEquals(listOf("page_up", "page_down"), PadLayout.reading("portrait").buttons.map { it.id })
    }
    @Test fun resetRestoresBaselineNotHardcodedDefault() {
        val wasd = PadLayout.wasd("portrait")
        val state = LayoutEditorState(wasd)
        state.nudge("w", -.05f, 0f)
        state.reset()
        assertEquals(wasd, state.layout)
    }
    @Test fun sameNormalizedPositionSurvivesCanvasResize() {
        val moved=PadLayout.default("landscape").move("up",.51f,.21f)
        val a=LayoutGeometry.fit(1200,600,"landscape")
        val b=LayoutGeometry.fit(600,1200,"landscape")
        val key=moved.buttons.first()
        assertEquals(.51f,(a.left+key.x*a.width-a.left)/a.width,.0001f)
        assertEquals(.51f,(b.left+key.x*b.width-b.left)/b.width,.0001f)
    }
    @Test fun dragUsesOriginalTouchPositionInsteadOfAccumulatingMoves() {
        val state=LayoutEditorState(PadLayout.default("landscape"))
        val initial=state.layout.buttons.first().x
        state.beginDrag("up")
        state.moveBy(.04f,0f,false)
        state.moveBy(.06f,0f,false)
        assertEquals(initial+.06f,state.layout.buttons.first().x,.0001f)
        state.finishDrag(true)
    }
    @Test fun addKeyInsertsAndUndoRemovesIt() {
        val state = LayoutEditorState(PadLayout.default("portrait"))
        val before = state.layout
        assertTrue(state.addKey(PadKey("a", "A", "A", .5f, .02f, .2f, .2f)))
        assertEquals(6, state.layout.buttons.size)
        assertEquals(before.buttons, state.layout.buttons.dropLast(1))
        state.undo()
        assertEquals(before, state.layout)
        assertFalse(state.canUndo)
    }
    @Test fun addKeyRejectsDuplicateId() {
        val state = LayoutEditorState(PadLayout.default("portrait"))
        assertFalse(state.addKey(PadKey("up", "A", "A", .5f, .02f, .2f, .2f)))
        assertEquals(5, state.layout.buttons.size)
    }
    @Test fun removeKeyDeletesAndUndoRestoresIt() {
        val state = LayoutEditorState(PadLayout.default("portrait"))
        assertTrue(state.addKey(PadKey("a", "A", "A", .5f, .02f, .2f, .2f)))
        val withA = state.layout
        assertTrue(state.removeKey("a"))
        assertEquals(PadLayout.default("portrait").buttons, state.layout.buttons)
        state.undo()
        assertEquals(withA, state.layout)
    }
    @Test fun removeUnknownKeyKeepsExistingLayout() {
        val five = LayoutEditorState(PadLayout.default("portrait"))
        assertFalse(five.removeKey("nonexistent"))
        assertEquals(5, five.layout.buttons.size)
    }
    @Test fun setKeyValueChangesUsageAndUndoRestoresIt() {
        val state = LayoutEditorState(PadLayout.default("portrait"))
        val original = state.layout
        assertTrue(state.setKeyValue("up", "ENTER"))
        assertEquals("ENTER", state.layout.buttons.first { it.id == "up" }.key)
        assertNotEquals(original, state.layout)
        state.undo()
        assertEquals(original, state.layout)
    }
    @Test fun setKeyValueRejectsInvalidOrUnknown() {
        val state = LayoutEditorState(PadLayout.default("portrait"))
        assertFalse(state.setKeyValue("up", "NOT_A_KEY"))
        assertFalse(state.setKeyValue("nope", "ENTER"))
        assertEquals(PadLayout.default("portrait"), state.layout)
    }
    @Test fun setLabelChangesTextAndUndoRestoresIt() {
        val state = LayoutEditorState(PadLayout.default("portrait"))
        val original = state.layout
        assertTrue(state.setLabel("up", "跳"))
        assertEquals("跳", state.layout.buttons.first { it.id == "up" }.label)
        state.undo()
        assertEquals(original, state.layout)
    }
    @Test fun setStyleChangesAppearanceAndUndoRestoresIt() {
        val state = LayoutEditorState(PadLayout.default("portrait"))
        val original = state.layout
        assertTrue(state.setStyle("up", "#4a6b52", 0.5f, 0.7f))
        val up = state.layout.buttons.first { it.id == "up" }
        assertEquals("#4a6b52", up.color)
        assertEquals(0.5f, up.corner, 0.0001f)
        assertEquals(0.7f, up.opacity, 0.0001f)
        state.undo()
        assertEquals(original, state.layout)
    }
    @Test fun setStyleRejectsInvalidValues() {
        val state = LayoutEditorState(PadLayout.default("portrait"))
        assertFalse(state.setStyle("up", "red", 0.5f, 1f))
        assertFalse(state.setStyle("up", "#4a6b52", 2f, 1f))
        assertFalse(state.setStyle("up", "#4a6b52", 0.5f, 0f))
        assertEquals(PadLayout.default("portrait"), state.layout)
    }
    @Test fun colorOverrideCanBeUndoneAndShapeChangePreservesColorSource() {
        val state = LayoutEditorState(PadLayout.default("portrait"))
        val original = state.layout
        assertTrue(state.setStyle("up", "#a6593e", .2f, .7f, true))
        assertTrue(state.layout.buttons.first { it.id == "up" }.customColor)
        assertTrue(state.setStyle("up", "#a6593e", 1f, .7f))
        assertTrue(state.layout.buttons.first { it.id == "up" }.customColor)
        assertTrue(state.setStyle("up", "#a6593e", 1f, .7f, false))
        assertFalse(state.layout.buttons.first { it.id == "up" }.customColor)
        repeat(3) { state.undo() }
        assertEquals(original, state.layout)
    }
}
