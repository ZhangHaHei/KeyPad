package com.keypad.keyboard

fun interface HidTransport {
    fun send(report: ByteArray): Boolean
    fun sendConsumer(report: ByteArray): Boolean = true
    fun consumerSupported(): Boolean = true
    fun sendMouse(report: ByteArray): Boolean = true
    fun wheelSupported(): Boolean = true
}

/** The caller serializes every entry point. Android uses the main looper for UI and HID callbacks. */
class KeyboardEngine(private val transport: HidTransport, private val onFailure: () -> Unit = {}) {
    enum class Result { ACCEPTED, IGNORED, DISCONNECTED, INVALID_BUTTON, ROLLOVER_LIMIT }
    private val pointers = linkedMapOf<Int, Int>()
    private val chords = mutableMapOf<Int, List<Int>>()
    private var mapping = emptyMap<String, Int>()
    private var nextSession = 0L
    private var nextPulsePointer = -1
    data class Pulse(val result: Result, val pointer: Int? = null)
    var session: Long? = null
        private set
    private val mouseRemainders = mutableMapOf<String, DoubleArray>()
    private var sentMouseButtons = 0
    val mouseButtons: Int get() = pressedUsages.fold(0) { bits, usage -> bits or KeyCatalog.mouseBit(usage) }
    val heldMouseButtons: Int get() = pointers.filterKeys { it >= 0 }.values.fold(0) { bits, usage -> bits or KeyCatalog.mouseBit(usage) }
    val mouseReport: ByteArray get() = HidReportEncoder.encodeMouse(mouseButtons)
    var connected = false
        private set
    var report = ByteArray(8)
        private set
    var consumerReport = ByteArray(1)
        private set
    val pressedUsages: Set<Int> get() = pointers.values.toSet()

    // A reconnect (including the same host) must never revive an earlier approval.
    var connectionId = 0L
        private set

    fun openControllerSession(buttons: Map<String, Int>, preview: Boolean, approvedConnection: Long): Long? {
        if (preview || !connected || approvedConnection != connectionId || buttons.isEmpty()) {
            closeSession()
            return null
        }
        return openSession(buttons)
    }

    fun connected(): Boolean {
        connectionId++
        invalidate()
        connected = true
        return transmit(ByteArray(8)) && transmitConsumer(ByteArray(1)) && transmitWheel(0)
    }
    fun disconnected() { connected = false; invalidate() }
    fun openSession(buttons: Map<String, Int>): Long? {
        closeSession()
        if (!connected) return null
        require(buttons.values.all { it in KeyCatalog.usages.values })
        mapping = buttons.toMap()
        return (++nextSession).also { session = it }
    }
    fun closeSession() {
        releaseAll()
        session = null
        mapping = emptyMap()
    }
    fun down(token: Long, pointer: Int, button: String): Result {
        if (pointer < 0) return Result.IGNORED
        return press(token, pointer, button)
    }
    fun downChord(token: Long, pointer: Int, buttons: List<String>): Result {
        if (!connected) return Result.DISCONNECTED
        if (token != session || pointer < 0 || pointer in chords || pointer in pointers) return Result.IGNORED
        if (buttons.size !in 2..5 || buttons.any { it !in mapping }) return Result.INVALID_BUTTON
        val usages = buttons.map { mapping.getValue(it) }
        if (usages.dropLast(1).any { it !in 0xE0..0xE7 } || usages.last() !in 4..0xDF) return Result.INVALID_BUTTON
        val sources = mutableListOf<Int>()
        for (button in buttons) {
            val source = nextPulsePointer--
            val result = press(token, source, button)
            if (result != Result.ACCEPTED) { sources.forEach { up(token, it) }; return result }
            sources.add(source)
        }
        chords[pointer] = sources
        return Result.ACCEPTED
    }
    fun beginMouseDrag(token: Long, pointer: Int, button: String): Result {
        if (!connected) return Result.DISCONNECTED
        if (token != session || pointer < 0 || pointer in pointers || !transport.wheelSupported()) return Result.IGNORED
        if (mapping[button] != KeyCatalog.MOUSE_LEFT) return Result.INVALID_BUTTON
        if (heldMouseButtons and 1 != 0) return Result.IGNORED
        // Finish the first click before the second press, even within its pulse timer.
        val pulses = pointers.filter { it.key < 0 && it.value == KeyCatalog.MOUSE_LEFT }.keys
        if (pulses.isNotEmpty()) { pulses.forEach { pointers.remove(it) }; publish() }
        return down(token, pointer, button)
    }
    data class ActionPulse(val result: Result, val pointers: List<Int> = emptyList())
    fun beginActionPulse(token: Long, buttons: List<String>, count: Int = 1): ActionPulse {
        require(count in 1..127)
        if (!connected) return ActionPulse(Result.DISCONNECTED)
        if (token != session) return ActionPulse(Result.IGNORED)
        if (buttons.isEmpty() || buttons.size > 5 || buttons.any { it !in mapping }) return ActionPulse(Result.INVALID_BUTTON)
        val usages = buttons.map { mapping.getValue(it) }
        if (usages.dropLast(1).any { it !in 0xE0..0xE7 }) return ActionPulse(Result.INVALID_BUTTON)
        val target = usages.last()
        if (KeyCatalog.isMouse(target) || (buttons.size > 1 && KeyCatalog.isConsumer(target))) return ActionPulse(Result.INVALID_BUTTON)
        if (pointers.any { (it.key >= 0 || chords.values.any { sources -> it.key in sources }) && it.value == target }) return ActionPulse(Result.IGNORED)
        if (KeyCatalog.isWheel(target) && !transport.wheelSupported()) return ActionPulse(Result.IGNORED)
        val pressed = mutableListOf<Int>()
        for (button in buttons.dropLast(1)) {
            val pointer = nextPulsePointer--
            val result = press(token, pointer, button)
            if (result != Result.ACCEPTED) { pressed.reversed().forEach { up(token, it) }; return ActionPulse(result) }
            pressed.add(pointer)
        }
        val result = if (KeyCatalog.isWheel(target)) wheelSteps(token, buttons.last(), count) else {
            val pulse = beginPulse(token, buttons.last()); pulse.pointer?.let { pressed.add(it) }; pulse.result
        }
        if (result != Result.ACCEPTED) { pressed.reversed().forEach { up(token, it) }; return ActionPulse(result) }
        return ActionPulse(result, pressed)
    }
    fun beginPulse(token: Long, button: String): Pulse {
        if (!connected) return Pulse(Result.DISCONNECTED)
        if (token != session) return Pulse(Result.IGNORED)
        val usage = mapping[button] ?: return Pulse(Result.INVALID_BUTTON)
        if (KeyCatalog.isConsumer(usage) && !transport.consumerSupported()) return Pulse(Result.IGNORED)
        if ((KeyCatalog.isWheel(usage) || KeyCatalog.isMouse(usage)) && !transport.wheelSupported()) return Pulse(Result.IGNORED)
        val previous = pointers.filter { (pointer, held) -> pointer < 0 && chords.values.none { pointer in it } && held == usage }.keys
        if (previous.isNotEmpty()) {
            previous.forEach { pointers.remove(it) }
            publish()
        }
        val pointer = nextPulsePointer--
        val result = press(token, pointer, button)
        return Pulse(result, pointer.takeIf { result == Result.ACCEPTED })
    }
    fun wheelSteps(token: Long, button: String, count: Int): Result {
        require(count in 1..127)
        if (!connected) return Result.DISCONNECTED
        if (token != session) return Result.IGNORED
        val usage = mapping[button] ?: return Result.INVALID_BUTTON
        if (!KeyCatalog.isWheel(usage)) return Result.INVALID_BUTTON
        if (!transport.wheelSupported()) return Result.IGNORED
        val delta = if (usage == KeyCatalog.WHEEL_UP) count else -count
        return if (transmitWheel(delta) && connected) Result.ACCEPTED else Result.DISCONNECTED
    }
    private fun press(token: Long, pointer: Int, button: String): Result {
        if (!connected) return Result.DISCONNECTED
        if (token != session || pointers.containsKey(pointer)) return Result.IGNORED
        val usage = mapping[button] ?: return Result.INVALID_BUTTON
        if (KeyCatalog.isConsumer(usage) && !transport.consumerSupported()) return Result.IGNORED
        if ((KeyCatalog.isWheel(usage) || KeyCatalog.isMouse(usage)) && !transport.wheelSupported()) return Result.IGNORED
        val active = pressedUsages
        if (usage < 0xE0 && usage !in active && active.count { it < 0xE0 } >= 6) return Result.ROLLOVER_LIMIT
        pointers[pointer] = usage
        publish()
        // Relative movement is an event, never a held state. Up/sync must not replay it.
        if (connected && KeyCatalog.isWheel(usage)) transmitWheel(if (usage == KeyCatalog.WHEEL_UP) 1 else -1)
        return if (connected) Result.ACCEPTED else Result.DISCONNECTED
    }
    fun up(token: Long, pointer: Int) {
        if (token != session) return
        chords.remove(pointer)?.forEach { up(token, it) }
        if (pointers.remove(pointer) != null) publish()
    }
    fun releaseAll() {
        pointers.clear(); chords.clear()
        mouseRemainders.clear()
        if (connected) {
            if (transmit(ByteArray(8)) && transmitConsumer(ByteArray(1))) transmitWheel(0)
        } else {
            report = ByteArray(8)
            consumerReport = ByteArray(1)
        }
    }
    fun synchronize(): Boolean = connected && transmit(report.copyOf()) && transmitConsumer(consumerReport.copyOf()) && transmitWheel(0)
    fun cancelWheel() { pointers.entries.removeAll { KeyCatalog.isWheel(it.value) } }
    fun cancelConsumer() {
        pointers.entries.removeAll { KeyCatalog.isConsumer(it.value) }
        if (connected) publish() else consumerReport = ByteArray(1)
    }
    private fun publish() {
        // Retain slot order while an existing usage remains held (including alias buttons).
        val active = pressedUsages.filterNot { KeyCatalog.isConsumer(it) || KeyCatalog.isWheel(it) || KeyCatalog.isMouse(it) }.toSet()
        val held = report.drop(2).map { it.toInt() and 0xFF }.filter { it in active }
        val updated = HidReportEncoder.encode(held + active.filter { it !in held })
        if (!updated.contentEquals(report)) transmit(updated)
        if (!connected) return
        val consumer = HidReportEncoder.encodeConsumer(pressedUsages.filter { KeyCatalog.isConsumer(it) })
        if (!consumer.contentEquals(consumerReport)) transmitConsumer(consumer)
        if (connected && mouseButtons != sentMouseButtons) transmitWheel(0)
    }
    private fun transmit(bytes: ByteArray): Boolean {
        report = bytes.copyOf()
        val sent = try { transport.send(bytes.copyOf()) } catch (_: Exception) { false }
        if (!sent) { disconnected(); onFailure() }
        return sent
    }
    private fun invalidate() {
        pointers.clear(); chords.clear(); mapping = emptyMap(); session = null; report = ByteArray(8); consumerReport = ByteArray(1)
        mouseRemainders.clear(); sentMouseButtons = 0
    }
    private fun transmitConsumer(bytes: ByteArray): Boolean {
        consumerReport = bytes.copyOf()
        val sent = try { transport.sendConsumer(bytes.copyOf()) } catch (_: Exception) { false }
        if (!sent) { disconnected(); onFailure() }
        return sent
    }
    fun resetMouseMovement(source: String) { mouseRemainders.remove(source) }
    fun cancelMouse() {
        pointers.entries.removeAll { KeyCatalog.isMouse(it.value) }
        mouseRemainders.clear()
        if (connected) transmitWheel(0)
    }
    fun moveMouse(token: Long, source: String, dx: Double, dy: Double, wheel: Int = 0, hWheel: Int = 0): Result {
        if (!connected) return Result.DISCONNECTED
        if (token != session || !transport.wheelSupported()) return Result.IGNORED
        require(dx.isFinite() && dy.isFinite() && kotlin.math.abs(dx) <= 4096 && kotlin.math.abs(dy) <= 4096 && wheel in -127..127 && hWheel in -127..127)
        val remainder = mouseRemainders.getOrPut(source) { doubleArrayOf(0.0, 0.0) }
        val x = dx + remainder[0]; val y = dy + remainder[1]
        var ix = x.toInt(); var iy = y.toInt(); var iw = wheel; var ih = hWheel
        remainder[0] = x - ix; remainder[1] = y - iy
        // At most 33 reports per bounded input, with no deferred motion queue.
        while (ix != 0 || iy != 0 || iw != 0 || ih != 0) {
            val sx = ix.coerceIn(-127, 127); val sy = iy.coerceIn(-127, 127); val sw = iw.coerceIn(-127, 127)
            val sh = ih.coerceIn(-127, 127)
            if (!transmitMouse(sx, sy, sw, sh)) return Result.DISCONNECTED
            ix -= sx; iy -= sy; iw -= sw; ih -= sh
        }
        return Result.ACCEPTED
    }
    private fun transmitWheel(delta: Int) = transmitMouse(0, 0, delta)
    private fun transmitMouse(dx: Int, dy: Int, wheel: Int, hWheel: Int = 0): Boolean {
        val buttons = mouseButtons
        val sent = try { transport.sendMouse(HidReportEncoder.encodeMouse(buttons, dx, dy, wheel, hWheel)) } catch (_: Exception) { false }
        if (sent) sentMouseButtons = buttons
        if (!sent) { disconnected(); onFailure() }
        return sent
    }
}
