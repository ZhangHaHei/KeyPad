# 实现决策

## 文档滚轮（1.4.1）

文档滑条发送标准相对鼠标滚轮事件，使用报告 ID 3，四字节为按钮、X、Y、Wheel；前三字节保持零。相同方向每一步都独立发送，释放、GET_REPORT、同步和重连只提供零位移，避免重放历史滚动；Boot 模式仅保留键盘。鼠标报告结构依据 [Linux HID 报告说明](https://kernel.org/doc/html/latest/hid/hidintro.html)，Android 发送负载不包含报告 ID，依据 [BluetoothHidDevice API](https://developer.android.com/reference/android/bluetooth/BluetoothHidDevice)。Windows 实测一格分别对应鼠标滚轮事件 +120 / -120。

## M0 先行

`KeyPad-MVP.md` 第 11 节明确要求先验证目标手机 HID 能力，失败时不要投入完整 UI。本阶段采用平台 Activity + Button，避免 WebView 和桥接掩盖蓝牙问题。浏览器页面是独立交互预览/主机测试工具；M1 才把正式 Web UI 打包进 APK。

不将 M0、浏览器预览或 JVM 测试通过称为完整 MVP 验收通过。尚未实现布局数据仓库、编辑器、模板管理、WebMessageListener 桥接、样式定制和前台设备记忆。

## 工具链

- AGP 8.13.2 配 Gradle 8.13、JDK 17、Build Tools 35.0.0、compileSdk 36。依据：[AGP 8.13 官方兼容性表](https://developer.android.com/build/releases/agp-8-13-0-release-notes)。
- Kotlin 2.3.10 对应的 Gradle 与 AGP 范围覆盖当前组合：[Kotlin Gradle 兼容性表](https://kotlinlang.org/docs/gradle-configure-project.html)。
- minSdk 28。targetSdk 34 作为第一阶段侧载原型，后续验证 edge-to-edge、旋转/大屏与新系统行为后升级，当前不声明 Google Play 上架就绪。
- Wrapper JAR 与 Gradle 发行包都用 Gradle 官方 SHA-256 校验。项目无 Node/npm/第三方 UI 框架；运行时仅 Kotlin 标准库和 Android 平台 API，JUnit 仅用于测试。

## HID 与权限

无 Report ID 描述符；`sendReport` / `replyReport` 使用 ID 0；输入为 8 字节、LED 输出为 1 字节。Report 与 Boot 模式使用相同的 boot keyboard 格式。未在真实 Windows 主机验证前，不宣称协议兼容性通过。

注册和连接以系统回调为准，不使用 API 返回值推断成功。处理 GET_REPORT、SET_REPORT、SET_PROTOCOL 和 LED 中断输出；初次连接发送空报告失败会拒绝输入并清理服务。

依据：[BluetoothHidDevice](https://developer.android.com/reference/android/bluetooth/BluetoothHidDevice)、[Callback](https://developer.android.com/reference/android/bluetooth/BluetoothHidDevice.Callback)。官方指出应用不在前台时可能自动注销，因此 M0 不提供后台连接保证。

Android 12+ 按需请求 CONNECT；用户点可发现时请求 ADVERTISE。不扫描，不申请 SCAN、定位或 INTERNET。依据：[蓝牙权限](https://developer.android.com/develop/connectivity/bluetooth/bt-permissions)。

## 配对期间注册保持（0.1.1）

真实日志中，配对前 App 的 HID 注册已被注销；Windows 未枚举 HID 服务。为跨越系统配对/可发现页面引入限时 `connectedDevice` 前台服务，仅在用户主动配对时启动，最长 180 秒，不拥有输入状态、不重放按键。等待 `startForeground` 成功确认后才离开 Activity，避免启动竞态。返回前台允许有界恢复注册，背景无自动注册循环。

这属于配对流程修复，不改变“仅前台控制”的约束。[Android 前台服务类型](https://developer.android.com/develop/background-work/services/fgs/service-types#connected-device)要求对应服务类型、前台服务权限及已授权的蓝牙权限。实际 Android 17 + Windows 结果仍需验证。

## 视觉与预览

深色背景、淡绿色按下反馈、平台字体和有文字的连接状态。原生触摸目标以 48dp 为基准；浏览器支持 375px 布局和减少动画偏好。原生完整横竖屏、无障碍大字体适配仍需在 M3 扩展测试。

浏览器预览用 Pointer Events + pointer capture；mock 状态仅用于视觉说明。手机中的 Kotlin 状态机才决定真实 HID 报告。主机检测页记录浏览器实际键盘事件，但不能区分物理键盘来源，也不是精确端到端延迟测试。

## M1 WebView 迁移

M0 用原生 View 完成验证后，按 MVP §5 把全部 UI 迁到 WebView + JS 桥：

- **加载**：`WebViewAssetLoader` 以 `https://appassets.androidplatform.net/assets/...` 提供 `assets/web/` 的本地资源，不申请 INTERNET 权限。
- **桥**：`WebViewCompat.addWebMessageListener` 注册 `window.KeyPadNative`，来源约束为本地虚拟域名、只接受主框架；消息为 JSON `{id, type, payload}`，响应 `{id, ok, payload|error}`。
- **职责划分**：JS 负责渲染与触摸采集；原生负责 `KeyboardEngine`/`ConnectionManager`/`LayoutEditorState`/`LayoutRepository` 与桥分发。编辑器草稿状态仍在原生（复用 JVM 测试），JS 每次操作后拿回更新后的布局重渲染。
- **横竖屏**：原生 `onConfigurationChanged` 置空，JS 通过 `resize` 事件重新加载当前方向；编辑器两套草稿分开保留。
- **原生 UI 删除**：迁移完成后删掉 `showHome`/`renderEditor`/`EditPadView`/`PadView` 等原生 View 代码，`MainActivity` 从约 1100 行降到约 500 行，成为薄薄的 WebView 宿主 + 桥分发器。
