# CLAUDE.md

本文件为 Claude Code（claude.ai/code）在本仓库中工作时提供指导。

## 项目概览

KeyPad 把 Android 手机变成一块**离线蓝牙 HID 键盘**，向 Windows 电脑发送键盘及媒体报告，电脑无需接收端软件、无需网络。通过 `BluetoothHidDevice` 发送键盘 8 字节及 Consumer 1 字节报告。

项目已完成 M1 WebView 迁移：单 Activity、本地 HTML/CSS/JS、受限 WebMessageListener 桥。包括普通键、手势区和相对滑条混放、自由布局编辑与布局管理。当前开发版本 1.5.1（versionCode 23）；媒体键和滑条主机主要验收已通过，升级描述符后需重新配对。

界面文案和文档是**中文**；代码和注释是英文。`docs/KeyPad-MVP.md` 的 WebView + JS 桥接架构已落地（M1 完成）：前端在 `assets/web/`，原生侧通过桥暴露接口。

## 构建与测试

所有命令都需要便携工具链。本机位于 `D:\Coding\KeyPadDev`（JDK 17 + Android SDK 命令行工具）；`scripts/dev-env.bat` 仅为当前进程设置 `JAVA_HOME`/`ANDROID_HOME`/`ANDROID_SDK_ROOT`/`GRADLE_USER_HOME`（系统默认是 Java 8，无法构建）。可用 `KEYPAD_DEV_HOME` 覆盖路径。

在仓库根目录用 PowerShell/cmd 执行：

```powershell
.\scripts\build.bat    # assembleDebug + testDebugUnitTest + lintDebug（可透传额外参数，如 --offline）
.\scripts\install.bat  # 安装已有 debug APK 并启动 MainActivity（多设备时加 -s <序列号>）
.\scripts\preview.bat  # Python HTTP 服务，把 preview/ 提供到 http://127.0.0.1:8080（浏览器 mock + 主机检测页）
```

等价的 Gradle 命令需要在已加载便携环境的 cmd 会话中执行。可先从仓库根目录运行 `cmd /k scripts\dev-env.bat`，再执行：

```powershell
.\gradlew.bat assembleDebug
.\gradlew.bat testDebugUnitTest
.\gradlew.bat testDebugUnitTest --tests "com.keypad.keyboard.KeyboardEngineTest"   # 单个测试类
.\gradlew.bat lintDebug
```

脚本位于 `scripts/`，会根据自身位置切换到仓库根目录，可从其他工作目录调用。Gradle Wrapper 保持在仓库根目录。安装脚本继续透传 ADB 参数，例如 `.\scripts\install.bat -s <序列号>`。

APK 输出：`app/build/outputs/apk/debug/app-debug.apk`。测试 HTML 报告：`app/build/reports/tests/testDebugUnitTest/index.html`；lint 报告：`app/build/reports/lint-results-debug.html`。

日志使用 `KeyPadHid` 标签：

```powershell
adb logcat -s KeyPadHid AndroidRuntime
```

小米设备可能拒绝 `adb install`（INSTALL_FAILED_USER_RESTRICTED）；兜底做法是把 APK 复制到手机，用文件管理器覆盖安装。

## 架构

所有代码位于 `app/src/main/java/com/keypad/`，按职责分包：

- **`MainActivity.kt`** —— WebView 宿主 + 桥分发器。用 `WebViewAssetLoader` 加载 `assets/web/index.html`，用 `WebMessageListener` 注册 `window.KeyPadNative` 桥，`handleBridge` 把 JS 请求路由到 `KeyboardEngine`/`ConnectionManager`/`LayoutEditorState`/`LayoutRepository`。
- **`assets/web/`** —— 前端（HTML/CSS/JS）：`bridge.js`（桥）、`app.js`（主页/配对）、`controller.js`（控制器）、`editor.js`（编辑器）、`layouts.js`（布局管理）。
- **`keyboard/`** —— 与 Android 解耦的输入核心（纯 Kotlin，可 JVM 单元测试）：
  - `KeyboardEngine` —— 单线程状态机，维护 `pointerId -> usageId` 映射、会话令牌、6KRO 上限、全部释放、重连语义，以及 `beginPulse` 手势短按。
  - `HidReportEncoder` —— 纯函数，键盘 ID 1 / 8 字节、Consumer ID 2 / 1 字节、鼠标 ID 3 / 4 字节（仅 Wheel）；Boot 键盘 ID 0。
  - `KeyCatalog` —— HID Usage ID 表以及 `fiveKeys` 映射。
- **`bluetooth/`** —— Android HID Device Profile：
  - `ConnectionManager` —— 实现 `HidTransport`；驱动连接状态机、注册、`GET_REPORT`/`SET_REPORT`/`SET_PROTOCOL`/中断回调、超时和清理。
  - `PairingService` —— 临时 `connectedDevice` 前台服务（最长 180 秒），在系统配对页遮挡 Activity 期间保持 HID 注册不失效。
  - `RegistrationRecovery` —— 有界、至多一次的未请求注销恢复。
- **`layout/`** —— 布局模型、存储和几何：
  - `PadLayout` —— 带校验的布局模型（可变数量普通键与手势区 + 外观 color/corner/opacity），含 move/resize 和模板 `default`/`wasd`/`reading`/`empty`。
  - `LayoutEditorState` —— 单个方向的草稿 + 50 步撤销历史，支持 move/resize/add/remove/setKey/setLabel/setStyle。
  - `LayoutRepository` —— `AtomicFile` JSON 持久化。
  - `LayoutGeometry` —— 内容框（现在填满整个视图，编辑器与控制器共享）。

### 关键不变量（理解代码所必需）

- **单线程约定。** 所有 UI 和 HID 回调都在 Android 主 looper 上运行；`KeyboardEngine` 的注释明确要求调用方串行化入口。
- **仅在状态变化时发报告。** 按住按键不重复发报告，按键重复由主机负责。`publish()` 只在编码后的报告发生变化时才重发。
- **输入前先发空报告。** 连接/重连时 `KeyboardEngine.connected()` 在打开新会话前先发送全零报告；旧会话令牌被拒绝（`Result.IGNORED`），因此过期事件无法重新激活按键。
- **6KRO。** 普通键最多 6 个，超出返回 `ROLLOVER_LIMIT` 并拒绝**新**触点（绝不静默丢弃仍按住的键）。修饰键（`0xE0–0xE7`）用独立的位图，不占槽位。
- **HID 格式。** 键盘 ID 1：字节 0 修饰键位图，字节 1 保留，字节 2–7 为六个键的 Usage；LED 输出为 1 字节。Consumer ID 2 的 1 字节低三位分别表示音量增、减、静音。鼠标 ID 3 的 4 字节依次为按钮、X、Y、Wheel，前三字节始终为零，仅滚轮每次触发发送相对位移。Boot 模式键盘 ID 0，媒体和滚轮输入忽略。报告负载不含 ID。
- **布局存储（v4）。** five-key-layouts.json 保存 selected 和 profiles，每套包含 portrait/landscape。kind 为 key、gesture 或 relative_slider；滑条 slider 保存 positive/negative/center、step、invert、haptic、icon、axis。横竖屏分别保存几何与 axis，滑条名称及其他配置共用。普通键之间禁止重叠，手势区及滑条可叠放，普通键触摸优先，空布局可保存。兼容读取 v1/v2/v3。
- **编辑与连接互斥。** 打开编辑器（或离开控制器）会关闭控制会话，因此编辑期间绝不发送输入。两个方向同时作为草稿保留；一次「保存」写入两个方向；旋转保留草稿和连接。

## 文档索引

- `README.md` —— 软件简介与使用方法，不放构建或项目进度。
- `docs/KeyPad-MVP.md` —— 完整产品需求与技术设计（v1.1）；WebView + 桥接架构已按此实现。
- `docs/FEATURES.md` —— 带逐项验收条件的功能清单：E01–E13（编辑器）、L01–L06（布局）、B01–B04（蓝牙）、C01–C07（控制）、P01–P05（体验）。
- `docs/DECISIONS.md` —— 实现决策与依据（工具链、HID、权限、配对服务）。
- `docs/PROGRESS.md` —— 每次交付的进度与证据；每次交付更新。
- `docs/ACCEPTANCE.md` —— 真机验收表（小米 15 / Android 17 / Windows 11）。
- `docs/Development-Environment.md` —— 本机工具链清单（JDK/SDK 路径、版本与磁盘占用）。

## 约定

- 发布时在 `app/build.gradle.kts` 中同时提升 `versionCode` 和 `versionName`（当前 `23` / `1.5.1`，开发版，三步主要验收通过）。
- `targetSdk` 有意保持 `34`（侧载原型）；未经边到边/大屏行为验证不要提升。
- 无 `INTERNET` 权限，不使用 Node/npm；运行时依赖为 Kotlin 标准库 + Android 平台 API + `androidx.webkit`（WebView 桥），`junit:4.13.2` 仅用于测试。
- 不记录输入内容（隐私）；日志只在 `KeyPadHid` 标签下输出状态/连接转换。

## Soft Hardware 外观层

soft-hardware-themes.json 是六主题色源；appearance.js 加载色板并校正低对比文字；soft-hardware.css 只控制视觉层。getSettings 返回 appearance，setAppearance 独立持久化 enabled/themeId/animationsEnabled。不得改写布局几何、键值或 HID。主题关闭回到旧颜色，主题缺失回到基础样式。

1.5.1：ControlStyle.apply 共用控件样式渲染，corner=0 为直角、0.2 为16逻辑像素、1 为胶囊，禁止百分比导致椭圆角。v4 可选 customColor 默认false；编辑器选色传true，跟随主题传false，形状/透明度修改保留颜色来源。外观按方向保存。
