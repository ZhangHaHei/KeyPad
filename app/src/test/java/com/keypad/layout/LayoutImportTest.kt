package com.keypad.layout

import org.junit.Assert.*
import org.junit.Test

class LayoutImportTest {
    private val variants = listOf("portrait", "landscape").associateWith { PadLayout.reading(it) }
    private val initial = LayoutCollection.legacy("阅读", mapOf("阅读" to variants))

    @Test fun repeatedImportAddsRecognisableCopiesWithoutChangingTheSource() {
        val first = initial.planImport(initial, skipped = 2)
        assertSame(initial, first.before)
        assertEquals(1, initial.profiles.size)
        assertEquals(2, first.skipped)
        assertEquals(listOf("阅读" to "阅读（2）"), first.renamed)
        val second = first.after.planImport(initial, skipped = 0)
        assertEquals(listOf("阅读" to "阅读（3）"), second.renamed)
        assertEquals(3, second.after.profiles.size)
        assertEquals(variants, second.after.profiles.getValue(initial.selected))
        assertEquals("阅读（3）", second.after.nameOf(second.after.selected))
        assertNotEquals(first.after.selected, second.after.selected)
    }

    @Test fun previewKeepsTheBackupsSelectedLayoutAndHandlesDuplicatesWithinOneFile() {
        val one = initial.add("阅读", variants)
        val backup = one.copy(selected = initial.selected)
        val plan = initial.planImport(backup, skipped = 0)
        assertEquals(2, plan.count)
        assertEquals("阅读（2）", plan.after.nameOf(plan.after.selected))
        assertEquals(listOf("阅读（2）", "阅读（3）"), plan.renamed.map { it.second })
    }

    @Test fun suffixRespectsLengthLimitAndDoesNotSplitASurrogatePair() {
        val label = "读".repeat(36) + "📖读读"
        val existing = initial.add(label, variants)
        val added = existing.addImported(label, variants)
        assertEquals("读".repeat(36) + "（2）", added.nameOf(added.selected))
    }

    @Test fun nonConflictingNamesStayIntact() {
        val incoming = LayoutCollection.legacy("演示", mapOf("演示" to variants))
        val plan = initial.planImport(incoming, skipped = 0)
        assertTrue(plan.renamed.isEmpty())
        assertEquals("演示", plan.after.nameOf(plan.after.selected))
    }

    @Test(expected = IllegalArgumentException::class)
    fun fullCollectionRejectsImportBeforeConfirming() {
        val full = LayoutCollection("0", (0..255).associate { it.toString() to variants })
        full.planImport(initial, skipped = 0)
    }
}
