# CLAUDE.md

本文件为 Claude Code（claude.ai/code）在本仓库中工作时提供指导。

## 项目概览

KeyPad 把 Android 手机变成一块**离线蓝牙 HID 键盘**，向 Windows 电脑发送键盘报告——电脑无需接收端软件、无需网络。手机注册标准 boot-keyboard HID 描述符，通过 `BluetoothHidDevice` 发送 8 字节报告。

项目目前处于 **M0（原生 UI）** 阶段：单 `Activity` 应用，界面用平台 `View` 搭建（还没有 WebView 和 JS 桥）。包含配对/状态主页、五键控制器（方向键 + Space），以及可拖动/缩放按键、按方向保存布局的布局编辑器。当前版本 `1.0.0`（`versionCode 9`）。

界面文案和文档是**中文**；代码和注释是英文。`docs/KeyPad-MVP.md` 设计文档描述的 WebView + JS 桥接架构是 M1+ 的目标——当前代码**尚未**达到那一步。

## 构建与测试

所有命令都需要便携工具链。本机位于 `D:\Coding\KeyPadDev`（JDK 17 + Android SDK 命令行工具）；`dev-env.bat` 仅为当前进程设置 `JAVA_HOME`/`ANDROID_HOME`/`ANDROID_SDK_ROOT`/`GRADLE_USER_HOME`（系统默认是 Java 8，无法构建）。可用 `KEYPAD_DEV_HOME` 覆盖路径。

在仓库根目录用 PowerShell/cmd 执行：

```powershell
.\build.bat            # assembleDebug + testDebugUnitTest + lintDebug（可透传额外参数，如 --offline）
.\install.bat          # 安装已有 debug APK 并启动 MainActivity（多设备时加 -s <序列号>）
.\preview.bat          # Python HTTP 服务，把 preview/ 提供到 http://127.0.0.1:8080（浏览器 mock + 主机检测页）
```

等价的 Gradle 命令（先执行 `dev-env.bat`）：

```powershell
.\gradlew.bat assembleDebug
.\gradlew.bat testDebugUnitTest
.\gradlew.bat testDebugUnitTest --tests "com.keypad.keyboard.KeyboardEngineTest"   # 单个测试类
.\gradlew.bat lintDebug
```

APK 输出：`app/build/outputs/apk/debug/app-debug.apk`。测试 HTML 报告：`app/build/reports/tests/testDebugUnitTest/index.html`；lint 报告：`app/build/reports/lint-results-debug.html`。

日志使用 `KeyPadHid` 标签：

```powershell
adb logcat -s KeyPadHid AndroidRuntime
```

小米设备可能拒绝 `adb install`（INSTALL_FAILED_USER_RESTRICTED）；兜底做法是把 APK 复制到手机，用文件管理器覆盖安装。

## 架构

所有代码位于 `app/src/main/java/com/keypad/`，按职责分包：

- **`MainActivity.kt`** —— 全部 UI。三个界面（主页 / 布局编辑器 / 控制器）用 `LinearLayout`/`Button`/`TextView` 命令式搭建，通过 `setContentView` 切换。内部类 `EditPadView` 和 `PadView` 负责触摸处理和画布布局。
- **`keyboard/`** —— 与 Android 解耦的输入核心（纯 Kotlin，可 JVM 单元测试）：
  - `KeyboardEngine` —— 单线程状态机，维护 `pointerId -> usageId` 映射、会话令牌、6KRO 上限、全部释放、重连语义。
  - `HidReportEncoder` —— 纯函数，编码 8 字节报告和 HID 描述符（无 Report ID，`id 0`）。
  - `KeyCatalog` —— HID Usage ID 表以及 `fiveKeys` 映射。
- **`bluetooth/`** —— Android HID Device Profile：
  - `ConnectionManager` —— 实现 `HidTransport`；驱动连接状态机、注册、`GET_REPORT`/`SET_REPORT`/`SET_PROTOCOL`/中断回调、超时和清理。
  - `PairingService` —— 临时 `connectedDevice` 前台服务（最长 180 秒），在系统配对页遮挡 Activity 期间保持 HID 注册不失效。
  - `RegistrationRecovery` —— 有界、至多一次的未请求注销恢复。
- **`layout/`** —— 布局模型、存储和几何：
  - `PadLayout` —— 带校验的五键模型，含移动/缩放和 `default()`。
  - `LayoutEditorState` —— 单个方向的草稿 + 50 步撤销历史。
  - `LayoutRepository` —— `AtomicFile` JSON 持久化。
  - `LayoutGeometry` —— 共享的等比适配内容框（横屏 16:9 / 竖屏 9:16）。

### 关键不变量（理解代码所必需）

- **单线程约定。** 所有 UI 和 HID 回调都在 Android 主 looper 上运行；`KeyboardEngine` 的注释明确要求调用方串行化入口。
- **仅在状态变化时发报告。** 按住按键不重复发报告，按键重复由主机负责。`publish()` 只在编码后的报告发生变化时才重发。
- **输入前先发空报告。** 连接/重连时 `KeyboardEngine.connected()` 在打开新会话前先发送全零报告；旧会话令牌被拒绝（`Result.IGNORED`），因此过期事件无法重新激活按键。
- **6KRO。** 普通键最多 6 个，超出返回 `ROLLOVER_LIMIT` 并拒绝**新**触点（绝不静默丢弃仍按住的键）。修饰键（`0xE0–0xE7`）用独立的位图，不占槽位。
- **HID 格式。** 8 字节输入报告：字节 0 修饰键位图，字节 1 保留，字节 2–7 为六个键的 Usage。LED 输出为 1 字节。描述符、`sendReport`/`replyReport` 和编码器统一使用 Report ID 0。
- **布局存储（v2）。** `five-key-layouts.json` = `{version:2, selected, profiles:{name -> {portrait, landscape}}}`。每个 `PadLayout` 都要校验（恰好 5 个键、ID 唯一、键值映射匹配 `KeyCatalog.fiveKeys`、坐标在 0–1 内、无重叠）。v1 文件迁移到「默认五键」。坐标相对于 `LayoutGeometry.fit` 归一化。
- **编辑与连接互斥。** 打开编辑器（或离开控制器）会关闭控制会话，因此编辑期间绝不发送输入。两个方向同时作为草稿保留；一次「保存」写入两个方向；旋转保留草稿和连接。

## 文档索引

- `README.md` —— 最新用法、结构和版本说明。
- `docs/KeyPad-MVP.md` —— 完整产品需求与技术设计（v1.1）；其中架构/路线图章节描述的是 M1+ 目标，而非当前代码。
- `docs/FEATURES.md` —— 带逐项验收条件的功能清单：E01–E13（编辑器）、L01–L06（布局）、B01–B04（蓝牙）、C01–C07（控制）、P01–P05（体验）。
- `docs/DECISIONS.md` —— 实现决策与依据（工具链、HID、权限、配对服务）。
- `docs/PROGRESS.md` —— 每次交付的进度与证据；每次交付更新。
- `docs/ACCEPTANCE.md` —— 真机验收表（小米 15 / Android 17 / Windows 11）。
- `docs/Development-Environment.md` —— 本机工具链清单（JDK/SDK 路径、版本与磁盘占用）。

## 约定

- 发布时在 `app/build.gradle.kts` 中同时提升 `versionCode` 和 `versionName`（当前 `9` / `1.0.0`）。
- `targetSdk` 有意保持 `34`（M0 是侧载硬件探针）；未经边到边/大屏行为验证不要提升。
- 无 `INTERNET` 权限，暂不使用 Node/npm/WebView；运行时依赖仅为 Kotlin 标准库 + Android 平台 API，`junit:4.13.2` 仅用于测试。
- 不记录输入内容（隐私）；日志只在 `KeyPadHid` 标签下输出状态/连接转换。
