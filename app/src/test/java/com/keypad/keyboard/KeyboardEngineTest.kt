package com.keypad.keyboard

import org.junit.Assert.*
import org.junit.Test

class KeyboardEngineTest {
    @Test fun previewAndUnapprovedReconnectCannotSend() {
        val transport = Fake()
        val engine = KeyboardEngine(transport)
        val keys = mapOf("key" to 4)
        engine.connected()
        val original = engine.connectionId
        assertNull(engine.openControllerSession(keys, true, original))
        assertNull(engine.openControllerSession(keys, false, 0))
        assertNull(engine.openControllerSession(emptyMap(), false, original))
        assertTrue(transport.reports.all { report -> report.all { it == 0.toByte() } })
        val token = requireNotNull(engine.openControllerSession(keys, false, original))
        assertEquals(KeyboardEngine.Result.ACCEPTED, engine.down(token, 1, "key"))
        assertNull(engine.openControllerSession(keys, true, original))
        assertTrue(engine.pressedUsages.isEmpty())
        engine.disconnected()
        engine.connected()
        assertNull(engine.openControllerSession(keys, false, original))
        assertEquals(KeyboardEngine.Result.IGNORED, engine.down(token, 2, "key"))
        assertNotNull(engine.openControllerSession(keys, false, engine.connectionId))
    }

    private class Fake : HidTransport {
        val reports = mutableListOf<ByteArray>()
        val consumerReports = mutableListOf<ByteArray>()
        val mouseReports = mutableListOf<ByteArray>()
        var succeed = true
        var consumerSucceed = true
        var supportsConsumer = true
        var mouseSucceed = true
        var supportsWheel = true
        override fun send(report: ByteArray): Boolean { reports.add(report.copyOf()); return succeed }
        override fun sendConsumer(report: ByteArray): Boolean { consumerReports.add(report.copyOf()); return consumerSucceed }
        override fun consumerSupported() = supportsConsumer
        override fun sendMouse(report: ByteArray): Boolean { mouseReports.add(report.copyOf()); return mouseSucceed }
        override fun wheelSupported() = supportsWheel
    }
    private val fake = Fake()
    private val engine = KeyboardEngine(fake)
    private fun start(mapping: Map<String, Int> = KeyCatalog.fiveKeys): Long {
        assertTrue(engine.connected())
        return engine.openSession(mapping)!!
    }
    private fun keys(vararg usage: Int) = assertArrayEquals(HidReportEncoder.encode(usage.toList()), engine.report)

    @Test fun emptyReportOnConnect() { start(); assertTrue(fake.reports.all { it.contentEquals(ByteArray(8)) }) }
    @Test fun rightAndSpaceReleaseIndependently() {
        val s = start(); engine.down(s, 1, "right"); engine.down(s, 2, "space"); keys(0x4F, 0x2C)
        engine.up(s, 2); keys(0x4F); engine.up(s, 1); keys()
    }
    @Test fun lastTouchReleasesSameKey() {
        val s = start(); engine.down(s, 1, "right"); val count = fake.reports.size
        engine.down(s, 2, "right"); assertEquals(count, fake.reports.size)
        engine.up(s, 1); keys(0x4F); engine.up(s, 2); keys()
    }
    @Test fun duplicateButtonMappingsReferenceCounted() {
        val s = start(mapOf("one" to 4, "two" to 4))
        engine.down(s, 1, "one"); engine.down(s, 2, "two"); engine.up(s, 1); keys(4)
        engine.up(s, 2); keys()
    }
    @Test fun duplicateDownCannotChangeCapturedKey() {
        val s = start(); engine.down(s, 1, "right")
        assertEquals(KeyboardEngine.Result.IGNORED, engine.down(s, 1, "space")); keys(0x4F)
    }
    @Test fun duplicateUpDoesNotSend() {
        val s = start(); val count = fake.reports.size
        engine.up(s, 999); assertEquals(count, fake.reports.size)
    }
    @Test fun cancelUsesSameReleasePath() {
        val s = start(); engine.down(s, 1, "up"); engine.up(s, 1); keys()
    }
    @Test fun sixKeyLimitPreservesExistingAndDoesNotReplayRejectedTouch() {
        val s = start(KeyCatalog.usages)
        ('A'..'F').forEachIndexed { i, c -> engine.down(s, i, c.toString()) }
        assertEquals(KeyboardEngine.Result.ROLLOVER_LIMIT, engine.down(s, 6, "G")); keys(4,5,6,7,8,9)
        engine.up(s, 0); keys(5,6,7,8,9)
        engine.up(s, 6); keys(5,6,7,8,9)
        assertEquals(KeyboardEngine.Result.ACCEPTED, engine.down(s, 6, "G")); keys(5,6,7,8,9,10)
    }
    @Test fun duplicateUsageAllowedAtSixKeys() {
        val s = start(KeyCatalog.usages)
        ('A'..'F').forEachIndexed { i, c -> engine.down(s, i, c.toString()) }
        assertEquals(KeyboardEngine.Result.ACCEPTED, engine.down(s, 7, "A"))
        engine.up(s, 0); keys(4,5,6,7,8,9)
    }
    @Test fun modifierDoesNotConsumeSlot() {
        val s = start(KeyCatalog.usages)
        ('A'..'F').forEachIndexed { i, c -> engine.down(s, i, c.toString()) }
        assertEquals(KeyboardEngine.Result.ACCEPTED, engine.down(s, 8, "SHIFT")); keys(4,5,6,7,8,9,0xE1)
    }
    @Test fun oldSessionCannotReactivateKeys() {
        val old = start(); engine.closeSession(); val current = engine.openSession(KeyCatalog.fiveKeys)!!
        assertNotEquals(old, current)
        assertEquals(KeyboardEngine.Result.IGNORED, engine.down(old, 1, "right")); keys()
        engine.down(current, 1, "space"); engine.up(old, 1); keys(0x2C)
    }
    @Test fun releaseAllClearsPointers() {
        val s = start(); engine.down(s, 1, "right"); engine.releaseAll(); keys()
        assertEquals(KeyboardEngine.Result.ACCEPTED, engine.down(s, 1, "space")); keys(0x2C)
    }
    @Test fun disconnectInvalidatesSessionAndReconnectionStartsEmpty() {
        val old = start(); engine.down(old, 1, "right"); engine.disconnected()
        assertNull(engine.session); keys()
        assertEquals(KeyboardEngine.Result.DISCONNECTED, engine.down(old, 2, "space"))
        engine.connected(); assertArrayEquals(ByteArray(8), fake.reports.last())
        val current = engine.openSession(KeyCatalog.fiveKeys)!!; assertNotEquals(old, current)
        engine.down(old, 1, "right"); keys()
    }
    @Test fun failedSendClosesSession() {
        val s = start(); fake.succeed = false
        assertEquals(KeyboardEngine.Result.DISCONNECTED, engine.down(s, 1, "right"))
        assertFalse(engine.connected); assertNull(engine.session); keys()
    }
    @Test fun failedInitialEmptyReportBlocksInput() {
        fake.succeed = false; assertFalse(engine.connected()); assertNull(engine.openSession(KeyCatalog.fiveKeys))
    }
    @Test fun throwingTransportFailsClosed() {
        val other = KeyboardEngine(HidTransport { throw IllegalStateException("transport gone") })
        assertFalse(other.connected()); assertFalse(other.connected)
    }
    @Test fun unknownButtonAndNegativePointerRejected() {
        val s = start()
        assertEquals(KeyboardEngine.Result.INVALID_BUTTON, engine.down(s, 1, "bad"))
        assertEquals(KeyboardEngine.Result.IGNORED, engine.down(s, -1, "right")); keys()
    }
    @Test fun holdingDoesNotGenerateRepeatReports() {
        val s = start(); engine.down(s, 1, "right"); val count = fake.reports.size
        repeat(100) { engine.down(s, 1, "right") }; assertEquals(count, fake.reports.size)
    }
    @Test fun synchronizationSendsCurrentState() {
        val s = start(); engine.down(s, 1, "right"); val count = fake.reports.size
        assertTrue(engine.synchronize()); assertEquals(count + 1, fake.reports.size)
        assertArrayEquals(engine.report, fake.reports.last())
    }
    @Test fun newLayoutReleasesOldKeysBeforeOpening() {
        val s = start(); engine.down(s, 1, "right"); engine.openSession(mapOf("a" to 4)); keys()
    }

    @Test fun mediaAndKeyboardReportsReleaseIndependently() {
        val s = start(KeyCatalog.usages)
        assertTrue(fake.consumerReports.all { it.contentEquals(byteArrayOf(0)) })
        engine.down(s, 1, "A")
        engine.down(s, 2, "VOLUME_UP")
        keys(4)
        assertArrayEquals(byteArrayOf(1), engine.consumerReport)
        engine.up(s, 2)
        keys(4)
        assertArrayEquals(byteArrayOf(0), engine.consumerReport)
        engine.up(s, 1)
        keys()
    }

    @Test fun mediaPulsePreservesHeldAliasAndOldTimerCannotReleaseRetrigger() {
        val s = start(KeyCatalog.usages)
        engine.down(s, 1, "MUTE")
        val pulse = engine.beginPulse(s, "MUTE")
        engine.up(s, pulse.pointer!!)
        assertArrayEquals(byteArrayOf(4), engine.consumerReport)
        engine.up(s, 1)
        val first = engine.beginPulse(s, "VOLUME_DOWN")
        val count = fake.consumerReports.size
        val second = engine.beginPulse(s, "VOLUME_DOWN")
        assertEquals(count + 2, fake.consumerReports.size)
        engine.up(s, first.pointer!!)
        assertArrayEquals(byteArrayOf(2), engine.consumerReport)
        engine.up(s, second.pointer!!)
        assertArrayEquals(byteArrayOf(0), engine.consumerReport)
    }

    @Test fun mediaDoesNotConsumeSixKeyboardSlotsAndReconnectStartsBothEmpty() {
        val s = start(KeyCatalog.usages)
        ('A'..'F').forEachIndexed { i, c -> engine.down(s, i, c.toString()) }
        assertEquals(KeyboardEngine.Result.ACCEPTED, engine.down(s, 9, "VOLUME_UP"))
        assertEquals(KeyboardEngine.Result.ROLLOVER_LIMIT, engine.down(s, 10, "G"))
        engine.disconnected()
        engine.connected()
        keys()
        assertArrayEquals(byteArrayOf(0), engine.consumerReport)
        assertArrayEquals(byteArrayOf(0), fake.consumerReports.last())
    }

    @Test fun consumerSuppressionLeavesOrdinaryHeldKeyAndNoFailure() {
        val s = start(KeyCatalog.usages)
        engine.down(s, 1, "A")
        engine.down(s, 2, "VOLUME_UP")
        fake.supportsConsumer = false
        engine.cancelConsumer()
        keys(4)
        assertArrayEquals(byteArrayOf(0), engine.consumerReport)
        assertEquals(KeyboardEngine.Result.IGNORED, engine.beginPulse(s, "MUTE").result)
        assertTrue(engine.connected)
    }

    @Test fun consumerTransportFailureInvalidatesWholeSession() {
        val s = start(KeyCatalog.usages)
        fake.consumerSucceed = false
        assertEquals(KeyboardEngine.Result.DISCONNECTED, engine.down(s, 1, "VOLUME_UP"))
        assertFalse(engine.connected)
        assertNull(engine.session)
        assertArrayEquals(ByteArray(8), engine.report)
        assertArrayEquals(byteArrayOf(0), engine.consumerReport)
    }

    @Test fun gesturePulseReleasesOnlyItsOwnReference() {
        val s = start(mapOf("held" to 4, "swipe" to 5))
        engine.down(s, 1, "held")
        val pulse = engine.beginPulse(s, "swipe")
        assertEquals(KeyboardEngine.Result.ACCEPTED, pulse.result)
        keys(4, 5)
        engine.up(s, pulse.pointer!!)
        keys(4)
        engine.up(s, 1)
        keys()
    }

    @Test fun wheelEventsNeverRepeatOnUpSynchronizeOrReconnect() {
        val s = start(KeyCatalog.usages)
        val count = fake.mouseReports.size
        val first = engine.beginPulse(s, "WHEEL_UP")
        assertEquals(KeyboardEngine.Result.ACCEPTED, first.result)
        assertArrayEquals(byteArrayOf(0,0,0,1,0), fake.mouseReports.last())
        engine.up(s, first.pointer!!)
        assertEquals(count + 1, fake.mouseReports.size)
        val second = engine.beginPulse(s, "WHEEL_UP")
        assertEquals(count + 2, fake.mouseReports.size)
        engine.up(s, second.pointer!!)
        engine.beginPulse(s, "WHEEL_DOWN")
        assertArrayEquals(byteArrayOf(0,0,0,-1,0), fake.mouseReports.last())
        engine.synchronize()
        engine.releaseAll()
        engine.disconnected(); engine.connected()
        assertTrue(fake.mouseReports.drop(count + 3).all { it.contentEquals(ByteArray(5)) })
        assertEquals(KeyboardEngine.Result.IGNORED, engine.beginPulse(s, "WHEEL_DOWN").result)
    }

    @Test fun wheelDoesNotConsumeKeyboardSlotsOrReleaseHeldMedia() {
        val s = start(KeyCatalog.usages)
        ('A'..'F').forEachIndexed { i, c -> engine.down(s, i, c.toString()) }
        engine.down(s, 7, "VOLUME_UP")
        val pulse = engine.beginPulse(s, "WHEEL_DOWN")
        assertEquals(KeyboardEngine.Result.ACCEPTED, pulse.result)
        engine.up(s, pulse.pointer!!)
        keys(4,5,6,7,8,9)
        assertArrayEquals(byteArrayOf(1), engine.consumerReport)
        assertEquals(KeyboardEngine.Result.ROLLOVER_LIMIT, engine.down(s, 8, "G"))
    }

    @Test fun wheelBootSuppressionAndSendFailureRespectSession() {
        val s = start(KeyCatalog.usages)
        engine.down(s, 1, "A")
        fake.supportsWheel = false
        val count = fake.mouseReports.size
        assertEquals(KeyboardEngine.Result.IGNORED, engine.beginPulse(s, "WHEEL_UP").result)
        assertEquals(count, fake.mouseReports.size)
        keys(4)
        fake.supportsWheel = true; fake.mouseSucceed = false
        assertEquals(KeyboardEngine.Result.DISCONNECTED, engine.beginPulse(s, "WHEEL_UP").result)
        assertNull(engine.session); assertTrue(engine.pressedUsages.isEmpty()); keys()
    }

    @Test fun wheelStepsSendAccumulatedRelativeDistanceWithoutHeldState() {
        val s = start(mapOf("up" to KeyCatalog.WHEEL_UP, "down" to KeyCatalog.WHEEL_DOWN))
        assertEquals(KeyboardEngine.Result.ACCEPTED, engine.wheelSteps(s, "up", 4))
        assertArrayEquals(HidReportEncoder.encodeWheel(4), fake.mouseReports.last())
        assertEquals(KeyboardEngine.Result.ACCEPTED, engine.wheelSteps(s, "down", 3))
        assertArrayEquals(HidReportEncoder.encodeWheel(-3), fake.mouseReports.last())
        assertTrue(engine.pressedUsages.isEmpty())
        assertEquals(KeyboardEngine.Result.IGNORED, engine.wheelSteps(s + 1, "up", 2))
        engine.synchronize()
        assertArrayEquals(HidReportEncoder.encodeWheel(0), fake.mouseReports.last())
    }

    @Test fun gestureForHeldSameKeyNeverReleasesPhysicalFinger() {
        val s = start(mapOf("held" to 4, "swipe" to 4))
        engine.down(s, 1, "held")
        val count = fake.reports.size
        val pulse = engine.beginPulse(s, "swipe")
        engine.up(s, pulse.pointer!!)
        keys(4)
        assertEquals(count, fake.reports.size)
        engine.up(s, 1)
        keys()
    }

    @Test fun rapidSwipesOfSameKeyCreateTwoTapsAndOldTimerCannotReleaseNewPulse() {
        val s = start(mapOf("swipe" to 4))
        val first = engine.beginPulse(s, "swipe")
        val count = fake.reports.size
        val second = engine.beginPulse(s, "swipe")
        assertEquals(count + 2, fake.reports.size)
        assertArrayEquals(ByteArray(8), fake.reports[fake.reports.lastIndex - 1])
        engine.up(s, first.pointer!!)
        keys(4)
        engine.up(s, second.pointer!!)
        keys()
    }

    @Test fun gestureRespectsSixKeyLimitAndOldSessionCannotReleaseFreshPulse() {
        val s = start(KeyCatalog.usages)
        ('A'..'F').forEachIndexed { i, key -> engine.down(s, i, key.toString()) }
        assertEquals(KeyboardEngine.Result.ROLLOVER_LIMIT, engine.beginPulse(s, "G").result)
        val alias = engine.beginPulse(s, "A")
        assertEquals(KeyboardEngine.Result.ACCEPTED, alias.result)
        engine.closeSession()
        val current = engine.openSession(mapOf("swipe" to 5))!!
        val pulse = engine.beginPulse(current, "swipe")
        engine.up(s, alias.pointer!!)
        keys(5)
        assertEquals(KeyboardEngine.Result.IGNORED, engine.beginPulse(s, "swipe").result)
        engine.up(current, pulse.pointer!!)
        keys()
    }
}
