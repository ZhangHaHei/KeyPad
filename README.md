# KeyPad

把 Android 手机变成一块**离线蓝牙 HID 键盘**，向 Windows 电脑发送键盘报告——电脑无需安装任何接收端软件、无需网络。

**当前版本 `1.3.0`。** 支持普通键与滑动手势区混放。 首页集中显示当前布局和连接入口，编辑器竖屏底部操作、横屏侧栏操作。 P0 功能已实现并通过真机验收；P1 增强（按键外观、震动反馈、阅读模板、导入导出、最近设备重连）已实现；M1 WebView 迁移完成。

## 功能

- **五键控制器**：方向键 + Space，真实按下/保持/释放，多点同时输入，6KRO（6 个普通键 + 独立修饰键）。
- **自定义布局编辑器**：拖动、缩放、点选微调、网格吸附、撤销/重置、取消；每个布局分别保存横竖屏两套排布。
- **按键外观**：颜色、形状（方形/圆角/圆形）、透明度，编辑器与控制器同步显示。
- **按键库**：A–Z、0–9、方向键、修饰键、F1–F12、小键盘等标准 HID 键；支持添加、删除、改键值、改键面文字。
- **布局管理**：命名布局、模板（方向键 / WASD / 阅读 / 空白）、复制、重命名、删除、JSON 导入导出。
- **蓝牙**：HID Device Profile 注册、配对引导、连接/断开、断线清空、最近设备自动重连。
- **体验**：首页右上角设置可分别保存普通按键和滑动手势的震动偏好。滑动手势区按需求文档继续开发。

安卓系统返回会逐层关闭弹窗。控制器返回首页时会释放按键并保留蓝牙连接；首页再次返回才离开 App。主动连接电脑成功后，连接面板自动收起。

在「编辑布局」中点选按键，选择「位置微调」或「尺寸微调」，每次点击移动或调整对应画布边长的 1%。打开「网格」会显示格线，拖动按键位置按 2.5% 吸附；关闭后恢复自由拖动。微调始终使用 1% 步长。

## 项目结构

```text
KeyPad/
├── app/                       # Android 应用模块（Kotlin）
│   └── src/main/
│       ├── assets/web/        # 前端（HTML/CSS/JS）：主页 / 控制器 / 编辑器 / 布局管理
│       └── java/com/keypad/
│           ├── MainActivity.kt  # WebView 宿主 + 桥分发器
│           ├── keyboard/        # 与 Android 解耦的输入核心（状态机、HID 编码、键值目录）
│           ├── bluetooth/       # BluetoothHidDevice 注册、连接、回调
│           └── layout/          # 布局模型、存储、几何
├── docs/                      # 文档
│   ├── KeyPad-MVP.md          # 产品需求与技术设计
│   ├── Development-Environment.md  # 本机开发环境清单
│   ├── DECISIONS.md           # 实现决策
│   ├── FEATURES.md            # 功能清单与逐项验收
│   ├── PROGRESS.md            # 进度与验证证据
│   └── ACCEPTANCE.md          # 真机验收记录
├── preview/                   # 浏览器交互预览 + Windows 按键检测页
├── README.md
├── CLAUDE.md                  # Claude Code 指南
├── build.bat / install.bat / preview.bat / dev-env.bat
└── Gradle 构建文件
```

## 构建与安装（Windows）

本机便携环境：`D:\Coding\KeyPadDev`（JDK 17 + Android SDK 命令行工具）。脚本只修改当前进程的环境变量，不影响系统原有 Java 8。

```powershell
.\build.bat            # 编译 APK + JVM 单元测试 + Android Lint
.\install.bat          # 安装 debug APK 并启动
.\preview.bat          # Python 本地预览（http://127.0.0.1:8080）
```

- APK：`app/build/outputs/apk/debug/app-debug.apk`
- debug 构建的 applicationId 为 `com.keypad.dev`，与正式版 `com.keypad` 并存，方便真机测试互不覆盖。
- 单元测试报告：`app/build/reports/tests/testDebugUnitTest/index.html`
- Lint 报告：`app/build/reports/lint-results-debug.html`
- 日志：`adb logcat -s KeyPadHid AndroidRuntime`

其他便携目录可设 `KEYPAD_DEV_HOME`；多设备时 `.\install.bat -s <序列号>`。

## 文档

| 文档 | 内容 |
|---|---|
| [docs/KeyPad-MVP.md](docs/KeyPad-MVP.md) | 产品需求、技术选型与架构设计 |
| [docs/DECISIONS.md](docs/DECISIONS.md) | 实现决策与依据 |
| [docs/FEATURES.md](docs/FEATURES.md) | 功能清单与逐项验收条件 |
| [docs/PROGRESS.md](docs/PROGRESS.md) | 开发进度与验证证据 |
| [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md) | 真机验收记录 |
| [docs/Development-Environment.md](docs/Development-Environment.md) | 本机开发环境清单 |

## 技术栈

JDK 17 · AGP 8.13.2 · Gradle 8.13 · Kotlin 2.3.10 · compileSdk 36 · minSdk 28 · targetSdk 34。

不申请 INTERNET 权限；运行时仅 Kotlin 标准库 + Android 平台 API；JUnit 仅用于测试。

## 手机使用流程

1. 开启 USB 调试（小米可能还需「USB 安装」），安装 APK。
2. 打开 App，点「检查并启用蓝牙键盘」，允许附近设备权限，等待 `READY`。
3. 点「让电脑发现手机」，从 Windows 添加手机并配对（App 保持前台）。
4. 点「选择已配对电脑」，等待 `CONNECTED`，进入五键控制器。
5. 电脑开 `http://127.0.0.1:8080/host-test.html`，点「开始检测」，操作手机验证输入。

## 滑动手势区

进入编辑布局，点「添加手势区」，为上下左右分别选择键值，未绑定方向保持空白。点选手势区后可改名称、拖动、缩放，横竖屏位置和尺寸分别保存。控制器中滑动至少 24 dp 后抬手，触发一次约 60 ms 的键击。设置中可单独启用滑动手势震动。
