package com.keypad.layout

import org.junit.Assert.*
import org.junit.Test

class PadLayoutTest {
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
        assertNotNull(original.copy(buttons=original.buttons.map { if(it.id=="up") it.copy(key="SPACE") else it }).validate())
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
}
