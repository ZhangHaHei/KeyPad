package com.keypad.bluetooth

import org.junit.Assert.*
import org.junit.Test

class RegistrationRecoveryTest {
    @Test fun openingAppDoesNotEnableWithoutUserIntent() {
        val p = RegistrationRecovery(); assertFalse(p.resume()); assertFalse(p.retryAfterUnregister())
    }
    @Test fun leavingForSystemPairingUiDefersRecoveryUntilReturn() {
        val p = RegistrationRecovery(); p.wanted = true; p.resume(); p.pause()
        assertFalse(p.retryAfterUnregister()); assertTrue(p.resume())
    }
    @Test fun lateUnregisterAfterReturningGetsOneRecovery() {
        val p = RegistrationRecovery(); p.wanted = true; p.resume()
        assertTrue(p.retryAfterUnregister()); assertFalse(p.retryAfterUnregister())
    }
    @Test fun nextForegroundVisitAllowsRetryAgain() {
        val p = RegistrationRecovery(); p.wanted = true; p.resume(); p.retryAfterUnregister()
        p.pause(); p.resume(); assertTrue(p.retryAfterUnregister())
    }
    @Test fun closedSessionNeverAutoRecovers() {
        val p = RegistrationRecovery(); p.wanted = true; p.resume(); p.close()
        assertFalse(p.resume()); assertFalse(p.retryAfterUnregister())
    }
}
