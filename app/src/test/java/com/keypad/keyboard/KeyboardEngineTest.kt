package com.keypad.keyboard

import org.junit.Assert.*
import org.junit.Test

class KeyboardEngineTest {
    private class Fake : HidTransport {
        val reports = mutableListOf<ByteArray>()
        var succeed = true
        override fun send(report: ByteArray): Boolean { reports.add(report.copyOf()); return succeed }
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
}
