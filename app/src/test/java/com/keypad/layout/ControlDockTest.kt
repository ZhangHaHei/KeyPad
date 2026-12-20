package com.keypad.layout

import com.keypad.keyboard.HidTransport
import com.keypad.keyboard.KeyboardEngine
import com.keypad.keyboard.KeyCatalog
import org.junit.Assert.*
import org.junit.Test

class ControlDockTest {
    private fun variants() = listOf("portrait", "landscape").associateWith { PadLayout.default(it) }
    @Test fun autoAlternatesLastTwoSelectionsEvenWithAMouseLayout() {
        val mouse = variants().keys.associateWith { PadLayout.mouse(it) }
        assertNull(PadLayout.validateVariants(mouse))
        val layouts = LayoutCollection("keys", mapOf("keys" to variants(), "book" to variants(), "mouse" to mouse))
        assertNull(layouts.quickTarget("auto", null))
        assertNull(layouts.quickTarget("auto", "deleted"))
        assertEquals("mouse", layouts.quickTarget("id:mouse", "book"))
        val history = LayoutHistory().apply { restore(layouts, null, null) }
        history.use("book")
        for (expected in listOf("keys", "book", "keys", "book")) {
            val current = layouts.copy(selected = history.current!!)
            assertEquals(expected, current.quickTarget("auto", history.previous))
            history.use(expected)
        }
        history.use("mouse")
        history.use("keys")
        assertEquals("mouse", layouts.quickTarget("auto", history.previous))
        val active = layouts.copy(selected = "mouse")
        assertEquals("book", active.quickTarget("auto", "book"))
        assertEquals("keys", active.quickTarget("back", "keys"))
        assertNull(active.quickTarget("back", "deleted"))
        assertNull(active.quickTarget("back", "mouse"))
    }
    @Test fun restoreOnlyUsesHistoryForTheCurrentSelectionAndExistingLayouts() {
        val layouts = LayoutCollection("keys", mapOf("keys" to variants(), "book" to variants(), "other" to variants()))
        val history = LayoutHistory()
        history.restore(layouts, "keys", "book")
        history.use("keys")
        assertEquals("book", history.previous)
        for ((last, from) in listOf("other" to "book", "keys" to "deleted", "keys" to "keys", null to null)) {
            history.restore(layouts, last, from)
            assertEquals("keys", history.current)
            assertNull(history.previous)
        }
    }
    @Test fun pinnedTargetUsesStableIdAndNeverRetargetsAfterRemoval() {
        val layouts = LayoutCollection("a", mapOf("a" to variants(), "b" to variants()),
            mapOf("a" to "同名", "b" to "同名"))
        assertEquals("b", layouts.quickTarget("id:b", null))
        assertEquals("b", layouts.quickTarget("auto", null))
        assertNull(layouts.quickTarget("id:a", "b"))
        assertNull(layouts.quickTarget("id:deleted", "b"))
        assertNull(layouts.copy(profiles=layouts.profiles - "b").quickTarget("auto", "b"))
    }
    @Test fun legacyIdsAreStableAndKeepBothOrientationsExactly() {
        val profiles = mapOf("阅读" to variants(), "游戏" to variants())
        val a = LayoutCollection.legacy("阅读", profiles)
        val b = LayoutCollection.legacy("阅读", profiles)
        assertEquals(a, b)
        assertNotEquals("阅读", a.selected)
        assertEquals("阅读", a.nameOf(a.selected))
        assertEquals(profiles.getValue("阅读"), a.current)
    }
    @Test fun duplicateNamesHaveDistinctIdsAndRenameDoesNotChangeHistory() {
        val a = LayoutCollection.legacy("阅读", mapOf("阅读" to variants()))
        val b = a.add("阅读", a.current)
        assertEquals(2, b.profiles.size)
        assertNotEquals(a.selected, b.selected)
        val history = LayoutHistory().apply { use(a.selected); use(b.selected) }
        val renamed = b.copy(names = b.names + (a.selected to "已改名"))
        history.reconcile(renamed.profiles.keys)
        assertEquals(a.selected, history.previous)
        assertEquals("已改名", renamed.nameOf(history.previous!!))
    }
    @Test fun previousSwapsActualLayoutsAndSameSelectionDoesNotOverwriteIt() {
        val history = LayoutHistory()
        history.use("a"); assertNull(history.previous)
        history.use("b"); history.use("b"); assertEquals("a", history.previous)
        history.use(history.previous!!); assertEquals("a", history.current); assertEquals("b", history.previous)
        history.use(history.previous!!); assertEquals("b", history.current); assertEquals("a", history.previous)
        history.reconcile(setOf("b")); assertNull(history.previous)
        history.reconcile(emptySet()); assertNull(history.current)
    }
    @Test fun newProfilesDoNotModifyOldGeometryOrShareIdentity() {
        val a = LayoutCollection.legacy("阅读", mapOf("阅读" to variants()))
        val b = a.add("副本", a.current)
        assertEquals(a.current, b.profiles.getValue(a.selected))
        assertEquals(a.current, b.current)
        assertEquals(a.selected, a.copy(names = a.names + (a.selected to "重命名")).selected)
    }
    @Test fun sessionBoundaryReleasesAllReportsAndRejectsLateInputAndMotion() {
        val keyboard = mutableListOf<ByteArray>(); val consumer = mutableListOf<ByteArray>(); val mouse = mutableListOf<ByteArray>()
        val engine = KeyboardEngine(object : HidTransport {
            override fun send(report: ByteArray) = true.also { keyboard.add(report.copyOf()) }
            override fun sendConsumer(report: ByteArray) = true.also { consumer.add(report.copyOf()) }
            override fun sendMouse(report: ByteArray) = true.also { mouse.add(report.copyOf()) }
        })
        engine.connected()
        val mapping = mapOf("key" to KeyCatalog.usages.getValue("CTRL"), "media" to KeyCatalog.usages.getValue("VOLUME_UP"), "left" to KeyCatalog.MOUSE_LEFT)
        val token = engine.openSession(mapping)!!
        engine.down(token,1,"key"); engine.down(token,2,"media"); engine.down(token,3,"left")
        engine.moveMouse(token,"pad",.75,.75,0)
        engine.closeSession()
        assertTrue(keyboard.last().all { it == 0.toByte() }); assertTrue(consumer.last().all { it == 0.toByte() })
        assertTrue(mouse.last().all { it == 0.toByte() }); assertNull(engine.session)
        val fresh = engine.openSession(mapping)!!
        assertEquals(KeyboardEngine.Result.IGNORED,engine.down(token,4,"left"))
        assertEquals(KeyboardEngine.Result.IGNORED,engine.moveMouse(token,"pad",20.0,20.0,3))
        assertEquals(KeyboardEngine.Result.ACCEPTED,engine.down(fresh,5,"key"))
        assertEquals(0,engine.heldMouseButtons)
    }
}
