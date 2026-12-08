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
    private var mapping = emptyMap<String, Int>()
    private var nextSession = 0L
    private var nextPulsePointer = -1
    data class Pulse(val result: Result, val pointer: Int? = null)
    var session: Long? = null
        private set
    var connected = false
        private set
    var report = ByteArray(8)
        private set
    var consumerReport = ByteArray(1)
        private set
    val pressedUsages: Set<Int> get() = pointers.values.toSet()

    fun connected(): Boolean {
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
    fun beginPulse(token: Long, button: String): Pulse {
        if (!connected) return Pulse(Result.DISCONNECTED)
        if (token != session) return Pulse(Result.IGNORED)
        val usage = mapping[button] ?: return Pulse(Result.INVALID_BUTTON)
        if (KeyCatalog.isConsumer(usage) && !transport.consumerSupported()) return Pulse(Result.IGNORED)
        if (KeyCatalog.isWheel(usage) && !transport.wheelSupported()) return Pulse(Result.IGNORED)
        val previous = pointers.filter { (pointer, held) -> pointer < 0 && held == usage }.keys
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
        if (KeyCatalog.isWheel(usage) && !transport.wheelSupported()) return Result.IGNORED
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
        if (pointers.remove(pointer) != null) publish()
    }
    fun releaseAll() {
        pointers.clear()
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
        val active = pressedUsages.filterNot { KeyCatalog.isConsumer(it) || KeyCatalog.isWheel(it) }.toSet()
        val held = report.drop(2).map { it.toInt() and 0xFF }.filter { it in active }
        val updated = HidReportEncoder.encode(held + active.filter { it !in held })
        if (!updated.contentEquals(report)) transmit(updated)
        if (!connected) return
        val consumer = HidReportEncoder.encodeConsumer(pressedUsages.filter { KeyCatalog.isConsumer(it) })
        if (!consumer.contentEquals(consumerReport)) transmitConsumer(consumer)
    }
    private fun transmit(bytes: ByteArray): Boolean {
        report = bytes.copyOf()
        val sent = try { transport.send(bytes.copyOf()) } catch (_: Exception) { false }
        if (!sent) { disconnected(); onFailure() }
        return sent
    }
    private fun invalidate() {
        pointers.clear(); mapping = emptyMap(); session = null; report = ByteArray(8); consumerReport = ByteArray(1)
    }
    private fun transmitConsumer(bytes: ByteArray): Boolean {
        consumerReport = bytes.copyOf()
        val sent = try { transport.sendConsumer(bytes.copyOf()) } catch (_: Exception) { false }
        if (!sent) { disconnected(); onFailure() }
        return sent
    }
    private fun transmitWheel(delta: Int): Boolean {
        val sent = try { transport.sendMouse(HidReportEncoder.encodeWheel(delta)) } catch (_: Exception) { false }
        if (!sent) { disconnected(); onFailure() }
        return sent
    }
}
