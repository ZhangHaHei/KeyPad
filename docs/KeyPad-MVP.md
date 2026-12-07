# KeyPad：自定义蓝牙键盘控制器

> MVP 产品需求与技术设计 · v1.1 · 2026-12-05
> KeyPad 为暂定项目名称。本文件用于指导开发，不代表已经完成实现或真机验证。

## 1. 产品目标

将 Android 手机变成一块可自由设计布局的蓝牙键盘。电脑通过标准 Bluetooth HID 接收键盘输入，无需安装任何接收端软件，无需网络。

典型使用场景：手机横屏，左侧是上下左右四个方向键，右侧是空格键；按住右键时可以同时按空格，松开任一按键不影响另一个。

### 1.1 范围与约束

- Android 9（API 28）及以上，且手机实际支持 HID Device Profile。
- 优先验证 Windows 电脑；其他标准 HID 主机作为后续兼容性目标。
- 仅蓝牙 HID 键盘；不实现鼠标、摇杆、XInput 手柄、远程桌面、宏、连点器、USB/Wi-Fi 控制。
- 无账户、服务器、云同步、广告和互联网权限。
- 第一版仅要求 App 前台使用，不保证后台持续连接。
- 电脑开发环境优先通用、便携、命令行化；不安装 Android Studio 或模拟器。

## 2. 功能需求

| ID | 功能 | 优先级 |
|---|---|---|
| F01 | 蓝牙能力及权限检查、配对引导、设备选择、连接与断开 | P0 |
| F02 | 默认五键控制器（方向键 + Space），真实按下、保持、释放 | P0 |
| F03 | 多指同时按键、同键多触点处理、异常释放 | P0 |
| F04 | 全屏控制、横竖屏、按下反馈、屏幕常亮 | P0 |
| F05 | 自定义布局：添加、删除、移动、缩放、键值映射、显示名称 | P0 |
| F06 | 布局新建、复制、重命名、删除、保存、恢复上次布局 | P0 |
| F07 | 默认模板：方向键、WASD、空白布局 | P0 |
| F08 | 本地颜色、形状、透明度、可选网格吸附 | P1 |
| F09 | 可选震动反馈、阅读控制器模板、JSON 导入导出 | P1 |
| F10 | 最近连接设备记忆及前台重连 | P1 |

P0 为第一版必需功能；P1 为核心流程稳定后的体验增强。优先级划分是本次建议，可根据实际开发情况调整。

排期与单项验收使用[开发功能清单](FEATURES.md)。每个编号对应一项用户操作、通过条件和当前验证情况。

### 2.1 页面

| 页面 | 主要内容 |
|---|---|
| 布局主页 | 布局列表、连接状态、创建/复制/删除、进入控制 |
| 蓝牙设备 | 能力检测、已配对设备、系统配对入口、连接/断开、错误信息 |
| 布局编辑 | 画布、按键库、属性编辑、拖动/缩放、保存与取消 |
| 控制器 | 全屏按键、按下反馈、连接状态、退出及释放所有按键 |

每个命名布局同时保存横屏、竖屏两套排布。编辑和控制跟随系统方向；旋转保留当前页面、布局选择和蓝牙连接，控制器先释放旧触点再启用新方向。编辑时两套草稿分别保留，一次保存同时生效。进入控制模式后禁用意外编辑，编辑期间不向主机发送触键，退出控制时先释放按键。

### 2.2 按键库

支持 A-Z、0-9、方向键、Space、Enter、Esc、Tab、Backspace、Ctrl、Shift、Alt、Win、F1-F12、Home、End、Insert、Delete、PageUp、PageDown、常见标点及数字小键盘。内部使用 USB HID Keyboard/Keypad Usage ID；显示文字与实际物理键值分离。符号输入由主机键盘布局和修饰键决定，不保证相同 Usage ID 在所有语言布局中输出相同字符。

## 3. 技术选型

| 层级 | 技术 |
|---|---|
| 编辑器 | VS Code（也可用任意文本编辑器） |
| Web UI | 原生 HTML、CSS、JavaScript ES Modules |
| 布局 | DOM/CSS、归一化坐标、Pointer Events |
| Android 容器 | 原生 Activity + WebView |
| 原生模块 | Kotlin |
| 桥接 | 小型受限 JS Native Bridge，优先使用支持来源限制的 WebMessageListener |
| 输入状态 | Kotlin 单线程串行状态机 |
| 蓝牙 | Android BluetoothHidDevice / HID Device Profile |
| 存储 | App 私有目录 JSON，原生侧负责校验与原子写入 |
| 构建 | Gradle Wrapper + Android Gradle Plugin |
| 调试 | 浏览器开发者工具、ADB、logcat、Android 真机 |
| 测试 | JVM JUnit、浏览器 Mock、真机验收 |
| 可选 CI | GitHub Actions，仅用于构建，不影响 App 离线运行 |

不使用 Node.js、npm、React、Vue、Flutter、Qt SDK、数据库、Docker、Android Studio 或模拟器。原生依赖仅保留 Android 构建所需及确有必要的轻量 AndroidX 组件。

构建版本不追求最新：建议选择兼容的 AGP 8.x、JDK 17、Gradle Wrapper、Kotlin 插件及 compileSdk 组合；创建工程时参考官方兼容性表确定并锁定具体版本。minSdk 固定为 28；targetSdk 与 compileSdk 在初始化时确定，不混用不兼容版本。

## 4. 便携开发环境（Windows）

```text
Development/
├── tools/
│   ├── vscode/
│   ├── jdk17/
│   └── android-sdk/
│       ├── cmdline-tools/latest/
│       ├── platform-tools/
│       ├── platforms/
│       └── build-tools/
├── cache/gradle/
├── projects/KeyPad/
└── start-dev.bat
```

VS Code 与 JDK 可使用 ZIP 发行版；Android SDK 使用独立 Command-line Tools。首次构建通常需要联网下载 SDK/Gradle 依赖并接受 SDK 许可，之后可按缓存情况离线构建。USB 调试可能需要 Windows 设备驱动。

临时环境启动脚本示例（目录需实际准备完成）：

```bat
@echo off
set "DEV_HOME=%~dp0"
set "JAVA_HOME=%DEV_HOME%tools\jdk17"
set "ANDROID_HOME=%DEV_HOME%tools\android-sdk"
set "GRADLE_USER_HOME=%DEV_HOME%cache\gradle"
set "PATH=%JAVA_HOME%\bin;%ANDROID_HOME%\platform-tools;%ANDROID_HOME%\cmdline-tools\latest\bin;%PATH%"
start "" "%DEV_HOME%tools\vscode\Code.exe" "%DEV_HOME%projects\KeyPad"
```

常用命令（在已有 Gradle Wrapper 的项目根目录执行）：

```powershell
.\gradlew.bat assembleDebug
.\gradlew.bat testDebugUnitTest
adb devices
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb logcat
```

可先使用浏览器验证前端。ES Modules 等资源应通过本地静态 HTTP 服务加载；若已有 Python，可选 `python -m http.server 8080`。此服务仅供开发预览，不进入 APK，也不是应用运行依赖。

## 5. 系统架构

```mermaid
flowchart TD
    UI[Web UI: 主页 / 编辑器 / 控制器] --> B[Bridge Adapter]
    B --> M[Browser Mock Bridge]
    B --> N[Android Native Bridge]
    N --> K[Keyboard Engine]
    N --> C[Connection Manager]
    N --> R[Layout Repository]
    K --> E[HID Report Encoder]
    E --> T[HID Transport Interface]
    C --> T
    T --> H[Bluetooth HID Transport]
    T --> X[Fake Transport]
    H --> W[Windows 系统键盘驱动]
```

### 5.1 模块职责

| 模块 | 职责 |
|---|---|
| Web UI | 绘制布局、处理 Pointer Events、展示连接和错误状态，不直接访问蓝牙 |
| Bridge Adapter | 统一浏览器与 Android 桥接接口 |
| Native Bridge | 校验请求、分发事件，拒绝非本地可信来源 |
| KeyboardEngine | 管理触点与键值关系，计算完整键盘状态，释放和异常恢复 |
| HidReportEncoder | 纯函数式编码 HID 报告，不依赖 Android API |
| ConnectionManager | HID 注册、配对引导、连接状态机、错误处理 |
| HidTransport | 抽象报告发送及连接接口，支持 Fake 实现 |
| LayoutRepository | JSON 读写、版本校验、恢复与错误处理 |

建议先采用单 Gradle app 模块，按职责分包，不引入依赖注入框架或过度拆分。核心键盘引擎及编码器保持与 Android API 解耦，便于 JVM 单元测试。

## 6. 核心输入机制

### 6.1 触点模型

使用 `pointerdown`、`pointerup`、`pointercancel`、`lostpointercapture`，结合 `setPointerCapture` 和 `touch-action: none`。初版采用触点捕获策略：在某个按键上按下后，即使手指轻微移出按键，也持续按住原键，直到抬起或取消；滑动切换按键留待后续。

Kotlin 是键盘状态的唯一权威来源，维护 `pointerId -> usageId` 映射；多个触点映射同一键值时，在最后一个触点释放之前保持按键按下。

```text
pointerDown(1, RIGHT)  -> [RIGHT]
pointerDown(2, SPACE)  -> [RIGHT, SPACE]
pointerUp(2)           -> [RIGHT]
pointerUp(1)           -> []
```

按住不需要反复发送 KeyDown/KeyUp；仅在状态改变、重新连接或主机请求同步时发送相应状态报告。按键重复由主机及目标应用处理。

### 6.2 HID 报告

第一版采用标准 6KRO 键盘描述符，8 字节输入报告：1 字节修饰键位图、1 字节保留字段、6 字节普通键 Usage ID。描述符、Report ID、编码器和 `sendReport()` 参数必须一致。修饰键独立于 6 个普通键槽。

超过 6 个普通键时采用明确的上限策略：保留已激活的 6 键，拒绝新普通键并反馈；待用户释放后重新按下可激活。禁止默默替换仍被按住的键。处理主机 GET_REPORT 等必要回调，并按描述符处理协议模式；具体协议兼容性通过技术验证确认。

### 6.3 异常释放

- 触摸取消、丢失捕获：移除对应触点。
- 页面失焦、隐藏、切换布局、退出控制、Activity 暂停：清空全部按键；连接可用时尽力发送全零报告。
- 断线、发送失败：清空状态，禁止继续输入，提示用户；必要时断开并重新注册。
- 重连：先清空本地状态并发送全零报告，再允许新输入；不重放断线前按键。
- WebView 重载或崩溃：原生侧主动释放，关闭旧会话；拒绝旧会话事件。

蓝牙突然断开、进程被杀时无法保证释放报告抵达主机，必须通过真实主机测试验证恢复行为。

## 7. 蓝牙实现

连接状态建议为 `UNSUPPORTED / DISABLED / PERMISSION_REQUIRED / REGISTERING / READY / CONNECTING / CONNECTED / DISCONNECTING / ERROR`。

1. 检查蓝牙能力、权限与系统开关，获取 HID Device Profile。
2. 用 `registerApp()` 注册 HID 键盘描述符，通过 `onAppStatusChanged` 确认真正注册成功。
3. 显示系统已配对设备，未配对时引导用户使用系统蓝牙配对流程；如需可发现模式，按平台版本申请相关权限。
4. 请求连接并通过 `onConnectionStateChanged` 确认真实连接状态。
5. 成功连接后同步空报告，允许控制；使用 `sendReport()` 发送报告。
6. 结束时在可行情况下先发送空报告，再断开、注销 HID、释放 Profile 资源。

Android 12 及以上根据实际使用申请 BLUETOOTH_CONNECT；仅在需要扫描或请求可发现时增加 BLUETOOTH_SCAN 或 BLUETOOTH_ADVERTISE。旧版本按对应权限模型处理。不要直接假定所有 API 28+ 手机都支持 HID Device。官方说明指出应用不在前台时可能被自动注销注册，因此第一版不强求后台连接。

## 8. Web Bridge 契约

建议采用统一 JSON 消息格式，所有请求具有 `id`（需要响应时）、`type`、`sessionId`（控制会话内）、`payload`。响应关联请求 ID；状态变化通过事件主动通知前端。消息按输入顺序串行处理，不在高频输入路径上等待不必要的 UI 响应。

| 前端请求 | 参数 |
|---|---|
| getStatus | 无 |
| listPairedDevices | 无 |
| connect / disconnect | deviceId（连接时） |
| openController / closeController | layoutId / sessionId |
| pointerDown | sessionId, pointerId, buttonId |
| pointerUp / pointerCancel | sessionId, pointerId |
| releaseAll | sessionId, reason |
| listLayouts / loadLayout / saveLayout / deleteLayout | 按操作指定 ID 或布局 |

按键映射由原生侧根据已验证的当前布局确定，不接受任意未经校验的 Usage ID。离开控制模式即关闭 session；旧事件不得重新激活按键。

只加载本地打包的可信资源，推荐使用 WebViewAssetLoader 的 HTTPS 虚拟来源。桥接优先使用带来源约束的 WebMessageListener，校验来源和主框架；在不支持该特性的设备上明确报错或采用经安全评估的本地桥接方案。阻止外部导航、任意 iframe、文件跨域访问、混合内容；Release 关闭 WebView 调试。不申请 INTERNET 权限。

## 9. 布局数据

下例描述单一方向的五键画布。当前原生存储格式 v2 使用 `selected` 记录布局名称，`profiles` 按名称索引，每个布局包含 `portrait` 和 `landscape` 两组按键。读取 v1 文件时把原有两个方向归入“默认五键”。

```json
{
  "version": 1,
  "id": "arrows-default",
  "name": "方向控制器",
  "orientation": "landscape",
  "backgroundColor": "#16181C",
  "buttons": [
    {"id":"up", "label":"↑", "key":"ARROW_UP", "x":0.20,"y":0.12,"width":0.12,"height":0.22},
    {"id":"left", "label":"←", "key":"ARROW_LEFT", "x":0.06,"y":0.38,"width":0.12,"height":0.22},
    {"id":"down", "label":"↓", "key":"ARROW_DOWN", "x":0.20,"y":0.38,"width":0.12,"height":0.22},
    {"id":"right", "label":"→", "key":"ARROW_RIGHT", "x":0.34,"y":0.38,"width":0.12,"height":0.22},
    {"id":"space", "label":"SPACE", "key":"SPACE", "x":0.66,"y":0.38,"width":0.28,"height":0.34}
  ]
}
```

坐标以完整控制画布宽高为基准，取值 0–1。自 1.2.3 起，刘海所在区域纳入画布，控制布局延伸至屏幕边缘。校验尺寸为正、边界有效、按键 ID 唯一、键值合法。编辑器和控制器共享同一布局渲染逻辑。第一版避免按键重叠，保存时校验；支持默认样式及后续版本扩展。存储在 App 私有目录，采用临时文件与原子替换，避免写入中断破坏布局。

## 10. 推荐目录

```text
KeyPad/
├── app/src/main/
│   ├── AndroidManifest.xml
│   ├── java/com/keypad/
│   │   ├── MainActivity.kt
│   │   ├── bridge/
│   │   ├── bluetooth/
│   │   ├── keyboard/
│   │   └── storage/
│   └── assets/web/
│       ├── index.html
│       ├── css/
│       ├── js/
│       │   ├── bridge.js
│       │   ├── mock-bridge.js
│       │   ├── controller.js
│       │   ├── editor.js
│       │   └── layout.js
│       └── templates/
├── app/src/test/
├── docs/
├── gradle/wrapper/
├── gradlew
├── gradlew.bat
├── settings.gradle.kts
├── build.gradle.kts
├── scripts/
│   ├── build.bat
│   ├── install.bat
│   ├── preview.bat
│   └── dev-env.bat
└── README.md
```

## 11. 开发计划与门槛

| 阶段 | 交付物 | 进入下一阶段的条件 |
|---|---|---|
| M0 | 最小 Kotlin HID 验证 APK，固定五键；可先用原生 Button/View，避免 UI 技术干扰 | 目标手机与 Windows 可连接，长按、多键、释放正常 |
| M1 | WebView + Bridge + 五键控制器；浏览器 Mock | Web UI 与原生输入状态正确同步，异常释放可测 |
| M2 | 自定义编辑器、按键库、布局管理 | 自定义五键及 WASD 布局可保存并重新使用 |
| M3 | 全屏体验、可选样式、兼容性与稳定性测试 | P0 验收全部通过 |

如果 M0 失败，先定位手机 HID 支持、权限、注册回调、配对与 Windows 兼容性，不投入完整 UI。若厂商不提供 HID Device 能力，在不引入电脑端接收软件的前提下，普通第三方 App 无法保证替代实现。

## 12. 验收与测试

- [ ] Windows 将手机识别为蓝牙键盘，无需电脑端安装软件。
- [ ] 断网后仍能配对、连接与控制（蓝牙开启）。
- [ ] 固定五键及全部标准键库映射正确。
- [ ] 右方向键持续按住 10 秒，主机应用持续识别按住状态。
- [ ] 右方向键与 Space 同时生效，释放任一键不影响另一个。
- [ ] 三个普通键同时按下正常；6KRO 上限行为明确。
- [ ] 两个按钮映射到同一键时，最后一个触点释放才释放该键。
- [ ] 触摸取消、页面隐藏、退出、切换布局时无可复现卡键。
- [ ] 蓝牙断线与重连后，空报告先于新的按键输入。
- [ ] 新建、拖拽、缩放、映射、保存、复制、删除布局正常。
- [ ] 重启 App 后保存的布局可继续使用。
- [ ] 横竖屏适配，控制模式不会误进入编辑状态。
- [ ] 无互联网权限、无远程资源加载，外部网页无法调用桥接接口。

性能目标：正常连接下端到端 P95 延迟争取低于 30 ms（须定义实际测量方法并真机测量），UI 目标 60 FPS。不能将目标当作已验证结果。

JVM 单元测试重点：空报告、方向键组合、修饰键、同键多指、超出 6KRO、事件取消、断线、重复事件、旧 session 事件。浏览器 Mock 重点测试编辑器及触控逻辑；蓝牙行为以真机为准。

## 13. 官方参考资料

- Android HID Device API: https://developer.android.com/reference/android/bluetooth/BluetoothHidDevice
- 蓝牙权限: https://developer.android.com/develop/connectivity/bluetooth/bt-permissions
- SDK 命令行工具: https://developer.android.com/tools
- 命令行构建: https://developer.android.com/build/building-cmdline
- AGP 兼容性: https://developer.android.com/build/releases/gradle-plugin
- WebView 本地资源: https://developer.android.com/develop/ui/views/layout/webapps/load-local-content
- WebView 原生桥接安全: https://developer.android.com/privacy-and-security/risks/insecure-webview-native-bridges
- USB HID Usage Tables: https://usb.org/hid

