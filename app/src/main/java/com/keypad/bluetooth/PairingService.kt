package com.keypad.bluetooth

import android.app.*
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.*
import android.util.Log
import com.keypad.MainActivity
import com.keypad.R

/** Keeps the process visible to HID registration while the SYSTEM pairing UI covers our Activity.
 * Does not own keyboard state, send input, or guarantee background connections. */
class PairingService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    override fun onBind(intent: Intent?) = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "STOP") { stopSelf(); return START_NOT_STICKY }
        @Suppress("DEPRECATION")
        val receiver = intent?.getParcelableExtra<ResultReceiver>("ready")
        try {
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(NotificationChannel("pairing", "蓝牙配对", NotificationManager.IMPORTANCE_LOW))
            val open = PendingIntent.getActivity(this, 0,
                Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val stop = PendingIntent.getService(this, 1, Intent(this, PairingService::class.java).setAction("STOP"),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val notification = Notification.Builder(this, "pairing")
                .setSmallIcon(R.drawable.ic_launcher).setContentTitle("KeyPad 正在等待电脑配对")
                .setContentText("请从 Windows 添加此手机，完成后回到 KeyPad。3 分钟后自动结束。")
                .setContentIntent(open).setOngoing(true)
                .addAction(Notification.Action.Builder(null, "结束等待", stop).build()).build()
            if (Build.VERSION.SDK_INT >= 29) startForeground(21, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
            else startForeground(21, notification)
            handler.removeCallbacksAndMessages(null)
            handler.postDelayed({ stopSelf() }, 180_000)
            Log.i("KeyPadHid", "Pairing protection started (max 180s)")
            receiver?.send(1, Bundle.EMPTY)
        } catch (e: RuntimeException) {
            Log.e("KeyPadHid", "Pairing protection could not start", e)
            receiver?.send(0, Bundle.EMPTY)
            stopSelf()
        }
        return START_NOT_STICKY
    }
    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        stopForeground(STOP_FOREGROUND_REMOVE)
        Log.i("KeyPadHid", "Pairing protection stopped")
        super.onDestroy()
    }
}
