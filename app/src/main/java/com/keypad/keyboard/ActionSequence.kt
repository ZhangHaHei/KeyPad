package com.keypad.keyboard

data class ActionStep(val action: String, val holdMs: Int = 60, val delayMs: Int = 100) {
    fun validate(): String? = when {
        action.isEmpty() || runCatching { TouchpadAction.keys(action) }.isFailure -> "请选择有效的按键或组合键"
        holdMs !in 20..2000 -> "按住时间应为 20 至 2000 毫秒"
        delayMs !in 0..5000 -> "步骤间隔应为 0 至 5000 毫秒"
        else -> null
    }
    companion object {
        fun validate(steps: List<ActionStep>): String? = when {
            steps.size !in 1..32 -> "顺序宏应包含 1 至 32 个步骤"
            steps.any { it.validate() != null } -> steps.firstNotNullOf { it.validate() }
            steps.sumOf { it.holdMs + it.delayMs } > 30000 -> "顺序宏总时长不能超过 30 秒"
            else -> null
        }
    }
}

/** Runs on the engine's serial caller. Cancellation releases only this macro's sources. */
class ActionSequenceRunner(private val engine: KeyboardEngine, private val schedule: (Long, () -> Unit) -> Unit) {
    data class Step(val buttons: List<String>, val holdMs: Int, val delayMs: Int)
    private var generation = 0
    private var token: Long? = null
    private var held = emptyList<Int>()
    fun cancel() {
        generation++
        token?.let { session -> held.forEach { engine.up(session, it) } }
        held = emptyList(); token = null
    }
    fun start(session: Long, steps: List<Step>): KeyboardEngine.Result {
        if (!engine.connected) return KeyboardEngine.Result.DISCONNECTED
        if (session != engine.session || steps.isEmpty()) return KeyboardEngine.Result.IGNORED
        cancel(); token = session
        val run = generation
        fun current() = generation == run && engine.connected && engine.session == session
        fun execute(index: Int): KeyboardEngine.Result {
            if (!current()) { cancel(); return KeyboardEngine.Result.IGNORED }
            val step = steps[index]
            val pulse = engine.beginActionPulse(session, step.buttons)
            if (pulse.result != KeyboardEngine.Result.ACCEPTED) { cancel(); return pulse.result }
            held = pulse.pointers
            schedule(step.holdMs.toLong()) {
                if (current()) {
                    held.forEach { engine.up(session, it) }; held = emptyList()
                    if (index + 1 < steps.size) schedule(step.delayMs.toLong()) {
                        if (current()) execute(index + 1)
                    } else token = null
                }
            }
            return pulse.result
        }
        return execute(0)
    }
}
