package com.keypad.keyboard

fun interface HidTransport { fun send(report: ByteArray): Boolean }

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
    val pressedUsages: Set<Int> get() = pointers.values.toSet()

    fun connected(): Boolean {
        invalidate()
        connected = true
        return transmit(ByteArray(8)) // Empty state MUST precede opening a new session.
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
        val previous = pointers.filter { (pointer, held) -> pointer < 0 && held == usage }.keys
        if (previous.isNotEmpty()) {
            previous.forEach { pointers.remove(it) }
            publish()
        }
        val pointer = nextPulsePointer--
        val result = press(token, pointer, button)
        return Pulse(result, pointer.takeIf { result == Result.ACCEPTED })
    }
    private fun press(token: Long, pointer: Int, button: String): Result {
        if (!connected) return Result.DISCONNECTED
        if (token != session || pointers.containsKey(pointer)) return Result.IGNORED
        val usage = mapping[button] ?: return Result.INVALID_BUTTON
        val active = pressedUsages
        if (usage < 0xE0 && usage !in active && active.count { it < 0xE0 } >= 6) return Result.ROLLOVER_LIMIT
        pointers[pointer] = usage
        publish()
        return if (connected) Result.ACCEPTED else Result.DISCONNECTED
    }
    fun up(token: Long, pointer: Int) {
        if (token != session) return
        if (pointers.remove(pointer) != null) publish()
    }
    fun releaseAll() {
        pointers.clear()
        if (connected) transmit(ByteArray(8)) else report = ByteArray(8)
    }
    fun synchronize(): Boolean = connected && transmit(report.copyOf())
    private fun publish() {
        // Retain slot order while an existing usage remains held (including alias buttons).
        val active = pressedUsages
        val held = report.drop(2).map { it.toInt() and 0xFF }.filter { it in active }
        val updated = HidReportEncoder.encode(held + active.filter { it !in held })
        if (!updated.contentEquals(report)) transmit(updated)
    }
    private fun transmit(bytes: ByteArray): Boolean {
        report = bytes.copyOf()
        val sent = try { transport.send(bytes.copyOf()) } catch (_: Exception) { false }
        if (!sent) { disconnected(); onFailure() }
        return sent
    }
    private fun invalidate() {
        pointers.clear(); mapping = emptyMap(); session = null; report = ByteArray(8)
    }
}
