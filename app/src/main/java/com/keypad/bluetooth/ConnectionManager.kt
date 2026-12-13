package com.keypad.bluetooth

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.*
import android.content.Context
import android.content.BroadcastReceiver
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import com.keypad.keyboard.HidReportEncoder
import com.keypad.keyboard.HidTransport
import com.keypad.keyboard.KeyboardEngine
import java.util.concurrent.Executor

@SuppressLint("MissingPermission") // Permission checked at entry points; revocation is caught centrally.
class ConnectionManager(private val context: Context, private val changed: () -> Unit) : HidTransport {
    enum class State { UNSUPPORTED, DISABLED, PERMISSION_REQUIRED, REGISTERING, READY, CONNECTING, CONNECTED, DISCONNECTING, ERROR }
    private val handler = Handler(Looper.getMainLooper())
    private val executor = Executor { handler.post(it) }
    private val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
    private var proxy: BluetoothHidDevice? = null
    private var host: BluetoothDevice? = null
    private var registered = false
    private var requesting = false
    private var closed = false
    private var generation = 0
    private var revision = 0
    private val recovery = RegistrationRecovery()
    private var ledReport = byteArrayOf(0)
    private var bootProtocol = false
    private var bluetoothStopping = false
    data class MouseSample(val sequence: Long, val startedMs: Double, val finishedMs: Double, val bytes: List<Int>, val accepted: Boolean)
    private var traceMouse = false
    private var sampleSequence = 0L
    private val mouseSamples = ArrayDeque<MouseSample>()
    fun traceMouse(enabled: Boolean) { traceMouse = enabled; if (enabled) mouseSamples.clear() }
    fun mouseSamples(): List<MouseSample> = mouseSamples.toList()
    private fun keyboardReportId() = if (bootProtocol) HidReportEncoder.BOOT_REPORT_ID else HidReportEncoder.REPORT_ID
    var state = State.DISABLED
        private set
    var detail = "点「启用蓝牙键盘」，然后选择要连接的电脑。"
        private set
    val engine = KeyboardEngine(this) {
        val failedGeneration = generation
        if (!bluetoothStopping) handler.post {
            if (!bluetoothStopping && !closed && failedGeneration == generation) fail("输入发送失败，已停止控制。请检查两端蓝牙并重新连接。")
        }
    }
    private val adapterReceiver = object : BroadcastReceiver() {
        override fun onReceive(receiverContext: Context, intent: Intent) {
            if (closed || intent.action != BluetoothAdapter.ACTION_STATE_CHANGED) return
            when (intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, -1)) {
                BluetoothAdapter.STATE_TURNING_OFF -> {
                    bluetoothStopping = true
                    // Best effort while the link may still accept the final release.
                    engine.closeSession()
                }
                BluetoothAdapter.STATE_OFF -> {
                    bluetoothStopping = true; resetService(); set(State.DISABLED, "已停止控制。请先打开手机蓝牙，再连接电脑。")
                }
                BluetoothAdapter.STATE_ON -> {
                    bluetoothStopping = false
                    if (recovery.wanted && recovery.foreground) start()
                }
            }
        }
    }
    init {
        val filter = IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED)
        // Bluetooth broadcasts may originate from its privileged UID, rather than the system UID.
        if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(adapterReceiver, filter, Context.RECEIVER_EXPORTED)
        else context.registerReceiver(adapterReceiver, filter)
    }
    val connectedName: String get() = guarded("读取设备名称失败", "") { host?.name ?: host?.address ?: "" }
    val connectedAddress: String get() = guarded("读取设备地址失败", "") { host?.address ?: "" }
    fun hasPermission(): Boolean = Build.VERSION.SDK_INT < 31 ||
        context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

    private fun set(next: State, message: String) {
        revision++; state = next; detail = message
        Log.i("KeyPadHid", "$next: $message")
        changed()
    }
    private fun <T> guarded(message: String, fallback: T, work: () -> T): T = try { work() }
        catch (e: SecurityException) {
            engine.disconnected(); registered = false; requesting = false
            set(State.PERMISSION_REQUIRED, "请在系统设置中允许 KeyPad 访问附近的设备，再重试。")
            fallback
        } catch (e: RuntimeException) {
            Log.e("KeyPadHid", message, e)
            engine.disconnected(); set(State.ERROR, message); fallback
        }

    fun start() {
        if (closed) return
        recovery.wanted = true
        if (adapter == null) { set(State.UNSUPPORTED, "此设备没有蓝牙适配器"); return }
        if (!hasPermission()) { set(State.PERMISSION_REQUIRED, "请允许“附近的设备”权限"); return }
        guarded("无法启用蓝牙键盘，请检查手机蓝牙后重试。", Unit) {
            if (!adapter.isEnabled) { engine.disconnected(); set(State.DISABLED, "请先打开系统蓝牙"); return@guarded }
            if (registered) {
                if (state == State.ERROR) set(State.READY, "蓝牙键盘已就绪，请选择电脑重新连接。")
                return@guarded
            }
            if (requesting) return@guarded
            requesting = true
            set(State.REGISTERING, "正在启用蓝牙键盘…")
            if (proxy != null) register() else {
                val token = generation
                val listener = object : BluetoothProfile.ServiceListener {
                    override fun onServiceConnected(profile: Int, service: BluetoothProfile) {
                        handler.post {
                            if (closed || token != generation) {
                                cleanup { adapter.closeProfileProxy(BluetoothProfile.HID_DEVICE, service) }
                            } else {
                                proxy = service as BluetoothHidDevice
                                guarded("无法启用蓝牙键盘，请关闭其他蓝牙键盘应用后重试。", Unit) { register() }
                            }
                        }
                    }
                    override fun onServiceDisconnected(profile: Int) {
                        handler.post {
                            if (!closed && token == generation) {
                                resetService()
                                set(State.ERROR, "蓝牙键盘服务已断开，请重新启用。")
                            }
                        }
                    }
                }
                if (!adapter.getProfileProxy(context, listener, BluetoothProfile.HID_DEVICE)) {
                    requesting = false
                    set(State.UNSUPPORTED, "这台手机不支持蓝牙键盘服务，仍可编辑和预览布局。")
                }
            }
            timeout(State.REGISTERING, "启用超时。请检查手机蓝牙，关闭其他蓝牙键盘应用后重试。")
        }
    }

    private fun register() {
        val token = generation
        // An automatic re-registration on the same proxy has a different callback.
        var retired = false
        val callback = object : BluetoothHidDevice.Callback() {
            private fun active() = !retired && !closed && token == generation
            override fun onAppStatusChanged(pluggedDevice: BluetoothDevice?, isRegistered: Boolean) {
                if (!active()) return
                Log.i("KeyPadHid", "Registration callback: registered=$isRegistered, foreground=${recovery.foreground}")
                requesting = false; registered = isRegistered
                if (isRegistered) {
                    if (state !in setOf(State.CONNECTING, State.CONNECTED, State.DISCONNECTING)) {
                        set(State.READY, "蓝牙键盘已就绪。请选择已配对的电脑，或让新电脑发现手机。")
                    }
                } else {
                    retired = true
                    host = null; engine.disconnected()
                    set(State.ERROR, "蓝牙键盘已停用。请保持 KeyPad 在前台，再点「启用蓝牙键盘」。")
                    if (recovery.retryAfterUnregister()) handler.post {
                        if (!closed && token == generation && recovery.foreground && !registered && !requesting) start()
                    }
                }
            }
            override fun onConnectionStateChanged(device: BluetoothDevice, connectionState: Int) {
                if (!active()) return
                Log.i("KeyPadHid", "HID connection callback=$connectionState")
                guarded("连接状态处理失败", Unit) {
                    when (connectionState) {
                        BluetoothProfile.STATE_CONNECTED -> {
                            if (host != null && host != device) {
                                proxy?.disconnect(device); return@guarded
                            }
                            if (state == State.DISCONNECTING) return@guarded
                            if (host == device && engine.connected && state == State.CONNECTED) return@guarded
                            host = device; ledReport = byteArrayOf(0); bootProtocol = false
                            if (engine.connected()) set(State.CONNECTED, "已连接 ${device.name ?: device.address}")
                            else fail("无法准备输入，请检查电脑蓝牙后重试。")
                        }
                        BluetoothProfile.STATE_CONNECTING -> {
                            if (state == State.READY && (host == null || host == device)) {
                                host = device
                                beginConnecting(device)
                            }
                        }
                        BluetoothProfile.STATE_DISCONNECTING -> if (host == device) {
                            beginDisconnecting()
                        }
                        BluetoothProfile.STATE_DISCONNECTED -> if (host == device) {
                            host = null; engine.disconnected()
                            set(if (registered) State.READY else State.ERROR, "连接已断开，所有按键已清空")
                        }
                    }
                }
            }
            override fun onGetReport(device: BluetoothDevice, type: Byte, id: Byte, bufferSize: Int) {
                if (!active() || device != host) return
                guarded("回复 GET_REPORT 失败", Unit) {
                    val data = when {
                        type == BluetoothHidDevice.REPORT_TYPE_INPUT && id.toInt() == keyboardReportId() -> engine.report.copyOf()
                        type == BluetoothHidDevice.REPORT_TYPE_INPUT && !bootProtocol &&
                            id.toInt() == HidReportEncoder.CONSUMER_REPORT_ID -> engine.consumerReport.copyOf()
                        type == BluetoothHidDevice.REPORT_TYPE_INPUT && !bootProtocol &&
                            id.toInt() == HidReportEncoder.MOUSE_REPORT_ID -> engine.mouseReport
                        type == BluetoothHidDevice.REPORT_TYPE_OUTPUT && id.toInt() == keyboardReportId() -> ledReport.copyOf()
                        else -> null
                    }
                    when {
                        data == null -> proxy?.reportError(device, BluetoothHidDevice.ERROR_RSP_INVALID_RPT_ID)
                        bufferSize != 0 && bufferSize < data.size -> proxy?.reportError(device, BluetoothHidDevice.ERROR_RSP_INVALID_PARAM)
                        proxy?.replyReport(device, type, id, data) != true -> fail("GET_REPORT 回复失败")
                    }
                }
            }
            override fun onSetReport(device: BluetoothDevice, type: Byte, id: Byte, data: ByteArray) {
                if (!active() || device != host) return
                guarded("处理 LED 输出失败", Unit) {
                    if (type == BluetoothHidDevice.REPORT_TYPE_OUTPUT && id.toInt() == keyboardReportId() && data.size == 1) {
                        ledReport = byteArrayOf((data[0].toInt() and 0x1F).toByte())
                        proxy?.reportError(device, BluetoothHidDevice.ERROR_RSP_SUCCESS)
                    } else proxy?.reportError(device, BluetoothHidDevice.ERROR_RSP_INVALID_PARAM)
                }
            }
            override fun onInterruptData(device: BluetoothDevice, reportId: Byte, data: ByteArray) {
                if (active() && device == host && reportId.toInt() == keyboardReportId() && data.size == 1)
                    ledReport = byteArrayOf((data[0].toInt() and 0x1F).toByte())
            }
            override fun onSetProtocol(device: BluetoothDevice, protocol: Byte) {
                if (!active() || device != host) return
                if (protocol == BluetoothHidDevice.PROTOCOL_BOOT_MODE || protocol == BluetoothHidDevice.PROTOCOL_REPORT_MODE) {
                    Log.i("KeyPadHid", "Protocol=$protocol")
                    if (protocol == BluetoothHidDevice.PROTOCOL_BOOT_MODE) engine.cancelMouse()
                    bootProtocol = protocol == BluetoothHidDevice.PROTOCOL_BOOT_MODE
                    if (bootProtocol) { engine.cancelConsumer(); engine.cancelWheel() }
                    engine.synchronize()
                } else guarded("协议响应失败", Unit) { proxy?.reportError(device, BluetoothHidDevice.ERROR_RSP_INVALID_PARAM); Unit }
            }
            override fun onVirtualCableUnplug(device: BluetoothDevice) {
                if (active() && device == host) { host = null; engine.disconnected(); set(State.READY, "电脑已解除 HID 连接，请重新配对") }
            }
        }
        val sdp = BluetoothHidDeviceAppSdpSettings("KeyPad", "Offline Bluetooth keyboard and mouse", "KeyPad",
            BluetoothHidDevice.SUBCLASS1_COMBO, HidReportEncoder.descriptor)
        if (proxy?.registerApp(sdp, null, null, executor, callback) != true) {
            retired = true
            requesting = false; set(State.ERROR, "HID 注册被拒绝。请关闭其他蓝牙键盘 App 后重试")
        }
    }

    fun pairedDevices(): List<BluetoothDevice> {
        if (!hasPermission()) return emptyList()
        return guarded("无法读取已配对设备", emptyList()) { adapter?.bondedDevices?.sortedBy { it.name ?: it.address } ?: emptyList() }
    }
    fun connect(device: BluetoothDevice) {
        if (state != State.READY) return
        guarded("连接请求失败", Unit) {
            engine.disconnected(); host = device
            beginConnecting(device)
            if (proxy?.connect(device) != true) fail("未能连接。请确认电脑已唤醒、两端蓝牙已开启，再重试。")
        }
    }
    private fun beginConnecting(device: BluetoothDevice) {
        set(State.CONNECTING, "正在连接 ${device.name ?: device.address}…")
        timeout(State.CONNECTING, "连接超时。请唤醒电脑，检查两端蓝牙后重试。多次失败再考虑重新配对。", 45_000)
    }
    fun cancelConnect(): Boolean {
        if (state != State.CONNECTING) return false
        // Invalidate the registration before asking Android to disconnect. Late
        // callbacks from this attempt must never open a new input session.
        recovery.wanted = false
        resetService()
        set(State.DISABLED, "已取消连接。配对仍保留，可重新启用蓝牙键盘。")
        return true
    }
    fun disconnect() {
        engine.closeSession()
        val device = host ?: return
        if (state == State.DISCONNECTING) return
        guarded("断开请求失败", Unit) {
            beginDisconnecting()
            if (proxy?.disconnect(device) != true) fail("断开失败，请重新启用蓝牙键盘。")
        }
    }
    private fun beginDisconnecting() {
        // A matching system callback must not invalidate the original deadline.
        if (state == State.DISCONNECTING) return
        engine.disconnected()
        set(State.DISCONNECTING, "正在断开…")
        timeout(State.DISCONNECTING, "断开超时，请重新启用蓝牙键盘。")
    }
    override fun send(report: ByteArray): Boolean {
        return sendReport(keyboardReportId(), report)
    }
    override fun consumerSupported() = !bootProtocol
    override fun wheelSupported() = !bootProtocol
    override fun sendMouse(report: ByteArray): Boolean =
        if (bootProtocol) true else sendReport(HidReportEncoder.MOUSE_REPORT_ID, report)
    override fun sendConsumer(report: ByteArray): Boolean =
        if (bootProtocol) true else sendReport(HidReportEncoder.CONSUMER_REPORT_ID, report)

    private fun sendReport(reportId: Int, report: ByteArray): Boolean {
        val device = host ?: return false
        if (!registered || !hasPermission()) return false
        val tracing = traceMouse && reportId == HidReportEncoder.MOUSE_REPORT_ID
        val started = if (tracing) SystemClock.elapsedRealtimeNanos() / 1e6 else 0.0
        val accepted = try { proxy?.sendReport(device, reportId, report) == true }
        catch (e: RuntimeException) { Log.e("KeyPadHid", "sendReport failed", e); false }
        if (tracing) {
            if (mouseSamples.size == 256) mouseSamples.removeFirst()
            mouseSamples.addLast(MouseSample(++sampleSequence, started, SystemClock.elapsedRealtimeNanos() / 1e6,
                report.map { it.toInt() and 0xFF }, accepted))
        }
        return accepted
    }
    private fun timeout(expected: State, message: String, delayMillis: Long = 15_000) {
        val token = generation
        val operation = revision
        handler.postDelayed({ if (!closed && token == generation && operation == revision && state == expected) {
            resetService(); set(State.ERROR, message)
        } }, delayMillis)
    }
    private fun fail(message: String) {
        engine.disconnected()
        resetService()
        set(State.ERROR, message)
    }
    private inline fun cleanup(action: () -> Unit) {
        try { action() } catch (e: RuntimeException) { Log.w("KeyPadHid", "Cleanup", e) }
    }
    private fun resetService() {
        engine.closeSession(); engine.disconnected()
        // Include any send failure posted by the final release in the old generation.
        generation++
        val old = proxy
        proxy = null; registered = false; requesting = false
        val device = host
        host = null
        if (old != null) {
            if (device != null) cleanup { old.disconnect(device) }
            cleanup { old.unregisterApp() }
            cleanup { adapter?.closeProfileProxy(BluetoothProfile.HID_DEVICE, old) }
        }
    }
    fun onResume() {
        if (recovery.resume() && !closed && !registered && !requesting && hasPermission()) start()
    }
    fun onPause() { recovery.pause(); engine.closeSession() }
    fun close() {
        recovery.close(); closed = true; context.unregisterReceiver(adapterReceiver)
        resetService(); handler.removeCallbacksAndMessages(null)
    }
}
