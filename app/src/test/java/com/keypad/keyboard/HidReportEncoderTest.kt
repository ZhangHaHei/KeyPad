package com.keypad.keyboard

import org.junit.Assert.*
import org.junit.Test

class HidReportEncoderTest {
    @Test fun exactRightSpaceBytes() {
        assertArrayEquals(byteArrayOf(0,0,0x4F,0x2C,0,0,0,0), HidReportEncoder.encode(listOf(0x4F,0x2C)))
    }
    @Test fun modifiersHaveIndependentBits() {
        assertArrayEquals(byteArrayOf(0xFF.toByte(),0,4,0,0,0,0,0), HidReportEncoder.encode((0xE0..0xE7).toList() + 4))
    }
    @Test fun deduplicatesUsages() { assertEquals(4.toByte(), HidReportEncoder.encode(listOf(4,4))[2]) }
    @Test(expected = IllegalArgumentException::class) fun rejectsSevenOrdinaryKeys() { HidReportEncoder.encode((4..10).toList()) }
    @Test(expected = IllegalArgumentException::class) fun rejectsInvalidUsage() { HidReportEncoder.encode(listOf(0x100)) }
    @Test fun keyCatalogKnownBoundaries() {
        val k = KeyCatalog.usages
        assertEquals(4, k["A"]); assertEquals(29, k["Z"]); assertEquals(0x27, k["0"])
        assertEquals(0x45, k["F12"]); assertEquals(0x52, k["ARROW_UP"])
        assertEquals(0x62, k["NUM_0"]); assertEquals(0x65, k["MENU"])
        assertEquals(0xE7, k["RIGHT_WIN"])
        assertEquals(k.size, k.values.toSet().size)
    }
    @Test fun catalogFitsDescriptorRange() {
        KeyCatalog.usages.values.forEach {
            if (KeyCatalog.isMouse(it)) HidReportEncoder.encodeMouse(KeyCatalog.mouseBit(it))
            else if (KeyCatalog.isWheel(it)) HidReportEncoder.encodeWheel(if (it == KeyCatalog.WHEEL_UP) 1 else -1)
            else if (KeyCatalog.isConsumer(it)) HidReportEncoder.encodeConsumer(listOf(it))
            else HidReportEncoder.encode(listOf(it))
        }
    }
    @Test fun consumerFieldsHaveSeparateIdAndIndependentBits() {
        assertEquals(1, HidReportEncoder.REPORT_ID)
        assertEquals(2, HidReportEncoder.CONSUMER_REPORT_ID)
        assertEquals(0, HidReportEncoder.BOOT_REPORT_ID)
        assertArrayEquals(byteArrayOf(0), HidReportEncoder.encodeConsumer(emptyList()))
        assertArrayEquals(byteArrayOf(7), HidReportEncoder.encodeConsumer(KeyCatalog.consumerUsages))
        assertArrayEquals(byteArrayOf(1), HidReportEncoder.encodeConsumer(listOf(KeyCatalog.usages.getValue("VOLUME_UP"))))
        val ids = HidReportEncoder.descriptor.toList().zipWithNext().filter { (a, _) -> a.toInt() and 0xff == 0x85 }.map { it.second.toInt() }
        assertEquals(listOf(1,2,3), ids)
    }
    @Test fun wheelDeltaDoesNotMoveOrClickMouse() {
        assertEquals(3, HidReportEncoder.MOUSE_REPORT_ID)
        assertArrayEquals(byteArrayOf(0,0,0,1,0), HidReportEncoder.encodeWheel(1))
        assertArrayEquals(byteArrayOf(0,0,0,-1,0), HidReportEncoder.encodeWheel(-1))
        assertArrayEquals(ByteArray(5), HidReportEncoder.encodeWheel(0))
    }
    @Test(expected = IllegalArgumentException::class) fun rejectsWheelOverflow() { HidReportEncoder.encodeWheel(128) }
}
