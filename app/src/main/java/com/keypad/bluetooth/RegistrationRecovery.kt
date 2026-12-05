package com.keypad.bluetooth

/** At most one unsolicited-registration recovery per foreground visit. No background retry loop. */
class RegistrationRecovery {
    var wanted = false
    var foreground = false
        private set
    private var retried = false
    fun resume(): Boolean { foreground = true; retried = false; return wanted }
    fun pause() { foreground = false }
    fun retryAfterUnregister(): Boolean {
        if (!wanted || !foreground || retried) return false
        retried = true
        return true
    }
    fun close() { wanted = false; foreground = false }
}
