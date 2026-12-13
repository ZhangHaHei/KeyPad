package com.keypad.keyboard

import com.keypad.layout.PadKey
import com.keypad.layout.PadLayout
import org.junit.Assert.*
import org.junit.Test

class ActionSequenceTest {
    private class Fixture {
        val reports=mutableListOf<ByteArray>()
        val engine=KeyboardEngine(HidTransport { reports.add(it.copyOf()); true })
        var now=0L
        val queue=mutableListOf<Pair<Long,()->Unit>>()
        val runner=ActionSequenceRunner(engine) { delay, task -> queue.add(now+delay to task) }
        val token: Long
        init { engine.connected();token=engine.openSession(mapOf("ctrl" to 0xE0,"c" to 6,"v" to 25,"a" to 4,"shift" to 0xE1))!! }
        fun advance(ms:Long) {
            val target=now+ms
            while(queue.any { it.first<=target }) { val next=queue.minBy { it.first };queue.remove(next);now=next.first;next.second() }
            now=target
        }
    }
    @Test fun chordHoldsUntilReleaseAndPreservesIndependentlyHeldModifier() {
        val f=Fixture();f.engine.down(f.token,1,"ctrl")
        assertEquals(KeyboardEngine.Result.ACCEPTED,f.engine.downChord(f.token,2,listOf("ctrl","c")))
        assertEquals(setOf(0xE0,6),f.engine.pressedUsages)
        f.engine.up(f.token,2);assertEquals(setOf(0xE0),f.engine.pressedUsages)
        f.engine.up(f.token,1);assertTrue(f.engine.pressedUsages.isEmpty())
    }
    @Test fun ordinaryPulseCannotStealHeldChordSource() {
        val f=Fixture();f.engine.downChord(f.token,2,listOf("ctrl","c"))
        val pulse=f.engine.beginPulse(f.token,"c");f.engine.up(f.token,pulse.pointer!!)
        assertEquals(setOf(0xE0,6),f.engine.pressedUsages)
        assertEquals(KeyboardEngine.Result.IGNORED,f.engine.beginActionPulse(f.token,listOf("ctrl","c")).result)
        f.engine.up(f.token,2);assertTrue(f.engine.pressedUsages.isEmpty())
    }
    @Test fun sequenceHonoursHoldDelayAndReleasesBetweenSteps() {
        val f=Fixture();val steps=listOf(ActionSequenceRunner.Step(listOf("ctrl","c"),60,200),ActionSequenceRunner.Step(listOf("ctrl","v"),60,0))
        assertEquals(KeyboardEngine.Result.ACCEPTED,f.runner.start(f.token,steps))
        assertEquals(setOf(0xE0,6),f.engine.pressedUsages)
        f.advance(59);assertTrue(6 in f.engine.pressedUsages)
        f.advance(1);assertTrue(f.engine.pressedUsages.isEmpty())
        f.advance(199);assertTrue(f.engine.pressedUsages.isEmpty())
        f.advance(1);assertEquals(setOf(0xE0,25),f.engine.pressedUsages)
        f.advance(60);assertTrue(f.engine.pressedUsages.isEmpty())
    }
    @Test fun cancellationReleasesOnlyMacroSourcesAndInvalidatesFutureSteps() {
        val f=Fixture();f.engine.down(f.token,4,"shift")
        f.runner.start(f.token,listOf(ActionSequenceRunner.Step(listOf("ctrl","c"),100,100),ActionSequenceRunner.Step(listOf("v"),100,0)))
        f.runner.cancel();f.advance(1000)
        assertEquals(setOf(0xE1),f.engine.pressedUsages)
    }
    @Test fun newSessionCannotReceiveDelayedMacroOrChordRelease() {
        val f=Fixture();f.runner.start(f.token,listOf(ActionSequenceRunner.Step(listOf("ctrl","c"),60,100),ActionSequenceRunner.Step(listOf("v"),60,0)))
        f.engine.closeSession();val token=f.engine.openSession(mapOf("a" to 4))!!;f.engine.down(token,1,"a")
        f.advance(1000);f.engine.up(f.token,1);assertEquals(setOf(4),f.engine.pressedUsages)
    }
    @Test fun restartCancelsPriorMacroWithoutReplayingOldTimers() {
        val f=Fixture();f.runner.start(f.token,listOf(ActionSequenceRunner.Step(listOf("c"),200,0)))
        f.runner.start(f.token,listOf(ActionSequenceRunner.Step(listOf("v"),60,0)))
        assertEquals(setOf(25),f.engine.pressedUsages);f.advance(300);assertTrue(f.engine.pressedUsages.isEmpty())
    }
    @Test fun onlyLongSequencesReportProgressAndStopIsFinal() {
        val f = Fixture()
        val events = mutableListOf<Pair<Int, Int>>()
        f.runner.progress = { session, step, total ->
            assertEquals(f.token, session)
            events += step to total
        }
        val step = ActionSequenceRunner.Step(listOf("c"), 100, 500)
        f.runner.start(f.token, listOf(step))
        f.advance(100)
        assertTrue(events.isEmpty())
        f.runner.start(f.token, List(3) { step })
        f.advance(300)
        f.runner.cancel()
        val count = f.reports.size
        f.advance(2000)
        assertTrue(f.engine.pressedUsages.isEmpty())
        assertEquals(count, f.reports.size)
        assertEquals(listOf(1 to 3, 0 to 0), events)
        events.clear()
        f.runner.start(f.token, listOf(step, step))
        f.advance(700)
        assertEquals(listOf(1 to 2, 2 to 2, 0 to 0), events)
    }

    @Test fun disconnectPreventsFutureMacroInput() {
        val f=Fixture();f.runner.start(f.token,listOf(ActionSequenceRunner.Step(listOf("c"),60,100),ActionSequenceRunner.Step(listOf("v"),60,0)))
        f.engine.disconnected();val size=f.reports.size;f.advance(1000);assertEquals(size,f.reports.size)
    }
    @Test fun actionValidationRejectsOverflowAndUnsupportedBindings() {
        assertNull(ActionStep.validate(listOf(ActionStep("CTRL+C"),ActionStep("V"))))
        for(step in listOf(ActionStep("MOUSE_LEFT"),ActionStep("A+B"),ActionStep("C",19),ActionStep("C",60,5001)))assertNotNull(step.validate())
        assertNotNull(ActionStep.validate(emptyList()));assertNotNull(ActionStep.validate(List(33){ActionStep("C")}))
        assertNotNull(ActionStep.validate(List(8){ActionStep("C",2000,5000)}))
    }
    @Test fun macroAndChordLayoutsValidateAsNormalPhysicalKeys() {
        val chord=PadKey("chord","Ctrl+C","",.1f,.1f,.2f,.2f,kind="chord",actions=listOf(ActionStep("CTRL+C")))
        assertNull(PadLayout("portrait",listOf(chord)).validate())
        assertNotNull(PadLayout("portrait",listOf(chord.copy(actions=listOf(ActionStep("C"))))).validate())
        assertNotNull(PadLayout("portrait",listOf(chord,chord.copy(id="macro",kind="macro"))).validate())
    }
}
