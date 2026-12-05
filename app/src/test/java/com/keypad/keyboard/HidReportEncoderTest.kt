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
    @Test fun catalogFitsDescriptorRange() { KeyCatalog.usages.values.forEach { HidReportEncoder.encode(listOf(it)) } }
}
