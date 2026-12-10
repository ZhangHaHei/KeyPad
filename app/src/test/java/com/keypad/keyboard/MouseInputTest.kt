package com.keypad.keyboard

import org.junit.Assert.*
import org.junit.Test

class MouseInputTest {
    private class Transport : HidTransport {
        val mouse = mutableListOf<ByteArray>()
        var succeed = true
        var supported = true
        override fun send(report: ByteArray) = true
        override fun sendMouse(report: ByteArray): Boolean { mouse.add(report.copyOf()); return succeed }
        override fun wheelSupported() = supported
    }
    private val transport = Transport()
    private val engine = KeyboardEngine(transport)
    private fun start(): Long {
        assertTrue(engine.connected())
        return engine.openSession(mapOf("left" to KeyCatalog.MOUSE_LEFT, "right" to KeyCatalog.MOUSE_RIGHT,
            "space" to 0x2C, "volume" to KeyCatalog.usages.getValue("VOLUME_UP"), "wheel" to KeyCatalog.WHEEL_UP))!!
    }
    private fun signed(report: ByteArray, index: Int) = report[index].toInt()

    @Test fun standardFiveByteMouseBodiesMatchDescriptor() {
        assertArrayEquals(byteArrayOf(0,10,-5,0,0), HidReportEncoder.encodeMouse(0,10,-5))
        assertArrayEquals(byteArrayOf(1,10,0,0,0), HidReportEncoder.encodeMouse(1,10))
        assertArrayEquals(byteArrayOf(2,0,0,-1,0), HidReportEncoder.encodeMouse(2,wheel=-1))
    }
    @Test fun splittingPreservesDistanceAndEveryDragButtonBit() {
        val token = start()
        engine.down(token,1,"left")
        transport.mouse.clear()
        assertEquals(KeyboardEngine.Result.ACCEPTED, engine.moveMouse(token,"pad",300.0,-280.0))
        assertEquals(3,transport.mouse.size)
        assertEquals(300,transport.mouse.sumOf { signed(it,1) })
        assertEquals(-280,transport.mouse.sumOf { signed(it,2) })
        assertTrue(transport.mouse.all { it.size == 5 && it[0].toInt() == 1 })
        assertArrayEquals(byteArrayOf(1,0,0,0,0),engine.mouseReport)
        engine.up(token,1)
        assertArrayEquals(ByteArray(5),transport.mouse.last())
    }
    @Test fun fractionalMovementIsIndependentPerPanelAndClearedAtEnd() {
        val token = start(); transport.mouse.clear()
        repeat(3) { engine.moveMouse(token,"one",.25,-.25) }
        assertTrue(transport.mouse.isEmpty())
        engine.moveMouse(token,"two",.25,-.25)
        engine.moveMouse(token,"one",.25,-.25)
        assertArrayEquals(byteArrayOf(0,1,-1,0,0),transport.mouse.single())
        engine.resetMouseMovement("two"); transport.mouse.clear()
        engine.moveMouse(token,"two",.75,-.75)
        assertTrue(transport.mouse.isEmpty())
    }
    @Test fun ordinaryAndPanelMouseSourcesDoNotReleaseEachOther() {
        val token = start(); engine.down(token,1,"left"); engine.down(token,2,"left")
        engine.up(token,1); assertEquals(1,engine.mouseButtons)
        engine.down(token,3,"right"); assertEquals(3,engine.mouseButtons)
        engine.wheelSteps(token,"wheel",2)
        assertArrayEquals(byteArrayOf(3,0,0,2,0),transport.mouse.last())
        engine.up(token,2); assertEquals(2,engine.mouseButtons)
        engine.up(token,3); assertEquals(0,engine.mouseButtons)
    }
    @Test fun keyboardMediaAndMouseMaintainIndependentStates() {
        val token = start(); engine.down(token,1,"space"); engine.down(token,2,"volume"); engine.down(token,3,"left")
        val keyboard = engine.report.copyOf(); val media = engine.consumerReport.copyOf()
        engine.moveMouse(token,"pad",4.0,5.0,1)
        assertArrayEquals(keyboard,engine.report); assertArrayEquals(media,engine.consumerReport)
        engine.closeSession()
        assertArrayEquals(ByteArray(5),engine.mouseReport); assertArrayEquals(ByteArray(8),engine.report)
    }
    @Test fun lateSessionAndFailedSendCannotLeaveHeldMouseOrReplayMovement() {
        val old = start(); engine.down(old,1,"left")
        val token = engine.openSession(mapOf("left" to KeyCatalog.MOUSE_LEFT))!!
        assertEquals(KeyboardEngine.Result.IGNORED,engine.moveMouse(old,"pad",10.0,20.0))
        engine.down(token,2,"left"); transport.succeed=false
        assertEquals(KeyboardEngine.Result.DISCONNECTED,engine.moveMouse(token,"pad",5.0,0.0))
        assertEquals(0,engine.mouseButtons); assertNull(engine.session)
        transport.succeed=true; engine.connected()
        assertArrayEquals(ByteArray(5),transport.mouse.last())
    }
    @Test fun bootModeSuppressesMouseWithoutBreakingKeyboard() {
        val token=start(); transport.supported=false
        assertEquals(KeyboardEngine.Result.IGNORED,engine.down(token,1,"left"))
        assertEquals(KeyboardEngine.Result.IGNORED,engine.moveMouse(token,"pad",2.0,3.0))
        assertEquals(KeyboardEngine.Result.ACCEPTED,engine.down(token,2,"space"))
    }
    @Test fun repeatedClicksCreateEdgesAndOldPulseReleaseDoesNotReleaseNewClick() {
        val token=start()
        val first=engine.beginPulse(token,"left").pointer!!
        val second=engine.beginPulse(token,"left").pointer!!
        assertEquals(1,engine.mouseButtons)
        engine.up(token,first); assertEquals(1,engine.mouseButtons)
        engine.up(token,second); assertEquals(0,engine.mouseButtons)
    }
    @Test fun failedReleaseInvalidatesStateAndOldCallbacksCannotReleaseNewInput() {
        val old = start()
        val pulse = engine.beginPulse(old,"left").pointer!!
        transport.succeed = false
        engine.up(old,pulse)
        assertFalse(engine.connected); assertNull(engine.session); assertEquals(0,engine.mouseButtons)
        transport.succeed = true; engine.connected()
        val token = engine.openSession(mapOf("left" to KeyCatalog.MOUSE_LEFT))!!
        assertArrayEquals(ByteArray(5),transport.mouse.last())
        engine.down(token,7,"left"); engine.up(old,pulse)
        assertEquals(1,engine.mouseButtons)
        engine.up(token,7); assertEquals(0,engine.mouseButtons)
    }
    @Test fun cancellingMouseLeavesHeldKeyboardAndMediaUnchanged() {
        val token = start(); engine.down(token,1,"space"); engine.down(token,2,"volume"); engine.down(token,3,"left")
        engine.moveMouse(token,"pad",.75,.75)
        val keyboard = engine.report.copyOf(); val media = engine.consumerReport.copyOf()
        engine.cancelMouse()
        assertEquals(0,engine.mouseButtons); assertArrayEquals(ByteArray(5),transport.mouse.last())
        assertArrayEquals(keyboard,engine.report); assertArrayEquals(media,engine.consumerReport)
        transport.mouse.clear(); engine.moveMouse(token,"pad",.5,.5)
        assertTrue(transport.mouse.isEmpty())
    }
    @Test(expected = IllegalArgumentException::class) fun rejectsWrappedAxis() { HidReportEncoder.encodeMouse(0,128) }
    @Test(expected = IllegalArgumentException::class) fun rejectsUndefinedButtonBits() { HidReportEncoder.encodeMouse(8) }
}
