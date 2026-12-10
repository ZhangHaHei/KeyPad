package com.keypad.keyboard

import org.junit.Assert.*
import org.junit.Test

class TouchpadActionTest {
    @Test fun acceptsKeysWheelAndModifierChordsButRejectsUnsafeBindings() {
        for (action in listOf("", "A", "CTRL", "VOLUME_UP", "CTRL+WHEEL_UP", "CTRL+SHIFT+Z", "CTRL+WIN+ARROW_LEFT"))
            assertTrue(runCatching { TouchpadAction.keys(action) }.isSuccess)
        for (action in listOf("MOUSE_LEFT", "CTRL+CTRL+A", "A+B", "CTRL+VOLUME_UP", "CTRL+", "NOT_A_KEY", "ALT+CTRL"))
            assertTrue(action, runCatching { TouchpadAction.keys(action) }.isFailure)
    }
    private class Transport : HidTransport {
        val keys=mutableListOf<ByteArray>(); val mouse=mutableListOf<ByteArray>()
        override fun send(report: ByteArray): Boolean { keys.add(report.copyOf()); return true }
        override fun sendMouse(report: ByteArray): Boolean { mouse.add(report.copyOf()); return true }
    }
    private val transport=Transport()
    private val engine=KeyboardEngine(transport)
    private fun start(): Long {
        engine.connected()
        return engine.openSession(mapOf("left" to KeyCatalog.MOUSE_LEFT,"ctrl" to 0xE0,"shift" to 0xE1,"tab" to 0x2B,"wheel" to KeyCatalog.WHEEL_UP))!!
    }
    @Test fun horizontalWheelRetainsHeldButtonsAndZeroesRelativeAxesOnQuery() {
        val token=start();engine.down(token,1,"left")
        engine.moveMouse(token,"pad",0.0,0.0,hWheel=-3)
        assertArrayEquals(byteArrayOf(1,0,0,0,-3),transport.mouse.last())
        assertArrayEquals(byteArrayOf(1,0,0,0,0),engine.mouseReport)
        assertTrue(HidReportEncoder.descriptor.toList().windowed(5).any { it==listOf(5,12,10,56,2).map(Int::toByte) })
    }
    @Test fun secondTapClosesFirstPulseBeforeHoldingAndLatePulseReleaseCannotEndDrag() {
        val token=start();val first=engine.beginPulse(token,"left").pointer!!
        transport.mouse.clear();assertEquals(KeyboardEngine.Result.ACCEPTED,engine.beginMouseDrag(token,2,"left"))
        assertEquals(listOf(0,1),transport.mouse.map { it[0].toInt() })
        engine.up(token,first);assertEquals(1,engine.mouseButtons)
        engine.up(token,2);assertEquals(0,engine.mouseButtons)
    }
    @Test fun syntheticDragCannotTakeOverAnIndependentLeftHold() {
        val token=start();engine.down(token,1,"left")
        assertEquals(KeyboardEngine.Result.IGNORED,engine.beginMouseDrag(token,2,"left"))
        assertEquals(1,engine.mouseButtons);engine.up(token,1);assertEquals(0,engine.mouseButtons)
    }
    @Test fun customChordReleasesItsOwnSourcesWithoutReleasingAnOrdinaryModifier() {
        val token=start();engine.down(token,1,"ctrl")
        val pulse=engine.beginActionPulse(token,listOf("ctrl","shift","tab"))
        assertEquals(KeyboardEngine.Result.ACCEPTED,pulse.result)
        assertEquals(3,engine.report[0].toInt());assertEquals(0x2B,engine.report[2].toInt())
        pulse.pointers.reversed().forEach { engine.up(token,it) }
        assertEquals(1,engine.report[0].toInt());assertEquals(0,engine.report[2].toInt())
        engine.up(token,1);assertArrayEquals(ByteArray(8),engine.report)
    }
    @Test fun ctrlWheelCountPreservesMouseHoldAndReleasesOnlyOwnedCtrl() {
        val token=start();engine.down(token,1,"left")
        val pulse=engine.beginActionPulse(token,listOf("ctrl","wheel"),4)
        assertEquals(1,engine.report[0].toInt());assertArrayEquals(byteArrayOf(1,0,0,4,0),transport.mouse.last())
        pulse.pointers.reversed().forEach { engine.up(token,it) }
        assertEquals(0,engine.report[0].toInt());assertEquals(1,engine.mouseButtons)
        engine.closeSession();assertArrayEquals(ByteArray(5),engine.mouseReport)
    }
    @Test fun heldTargetAndStaleSessionCannotSynthesizeAConflictingChord() {
        val token=start();engine.down(token,1,"tab")
        assertEquals(KeyboardEngine.Result.IGNORED,engine.beginActionPulse(token,listOf("ctrl","tab")).result)
        assertEquals(0,engine.report[0].toInt())
        engine.closeSession();assertEquals(KeyboardEngine.Result.IGNORED,engine.beginActionPulse(token,listOf("ctrl","tab")).result)
    }
}
