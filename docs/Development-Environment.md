# KeyPad 本机开发环境清单

> 工具清单统计日期为 2026-12-05，项目状态更新于 2026-12-07
> 项目目录：`E:\Code\AiProject\KeyPad`  
> 便携开发环境：`D:\Coding\KeyPadDev`

本机已经具备 KeyPad 开发所需的 JDK 17、Android SDK 命令行工具、浏览器调试工具和 Windows 蓝牙硬件。工具链采用项目专用的便携配置，不修改原有的系统级 Java 8 环境。Android Gradle 工程已初始化，`scripts/build.bat` 可完成 APK 构建、JVM 单元测试与 Lint。

## 1. 主机环境

| 项目 | 当前值 | 状态 |
|---|---|---|
| 操作系统 | Windows 11 专业版，64 位，Build 22631 | 可用 |
| 处理器 | Intel Core i5-13490F，10 核 16 线程 | 可用 |
| 内存 | 31.8 GB | 可用 |
| 蓝牙适配器 | 英特尔无线 Bluetooth | 设备状态正常 |
| 项目目录 | `E:\Code\AiProject\KeyPad` | 可访问 |
| 便携工具目录 | `D:\Coding\KeyPadDev` | 已配置 |

## 2. 已安装开发工具

### 2.1 Android 便携工具链

| 工具或组件 | 版本 | 安装位置 | 状态 |
|---|---:|---|---|
| Eclipse Temurin JDK | 17.0.21.1+2 | `D:\Coding\KeyPadDev\tools\jdk17` | 已验证 `java` 和 `javac` |
| Android Command-line Tools | 22.0 | `D:\Coding\KeyPadDev\tools\android-sdk\cmdline-tools\latest` | 已安装 |
| Android Platform Tools | 37.0.3 | `D:\Coding\KeyPadDev\tools\android-sdk\platform-tools` | 已验证 `adb` |
| Android SDK Platform | API 36，Revision 2 | `D:\Coding\KeyPadDev\tools\android-sdk\platforms\android-36` | 已安装 |
| Android SDK Build Tools | 35.0.0 | `D:\Coding\KeyPadDev\tools\android-sdk\build-tools\35.0.0` | 已安装 |
| Android SDK Licenses | 当前 SDK 所列许可证 | `D:\Coding\KeyPadDev\tools\android-sdk\licenses` | 已接受 |
| Gradle 依赖缓存 | 已填充 | `D:\Coding\KeyPadDev\cache\gradle` | Gradle 发行版、AGP、Kotlin 插件与依赖已下载 |

`sdkmanager` 22.0 会提示该命令将由新的 Android CLI 取代，但当前仍可正常查询和安装 SDK 包。后续维护优先采用工具提示的 `android sdk` 命令。

### 2.2 编辑与辅助工具

| 工具 | 版本 | 用途 | 状态 |
|---|---:|---|---|
| Visual Studio Code | 1.145.0 x64 | Kotlin、HTML、CSS、JavaScript 编辑 | 已安装 |
| Git | 2.55.0.windows.3 | 版本控制 | 已安装 |
| Python | 3.11.3 | 本地静态 HTTP 预览 | 已安装 |
| Google Chrome | 158.0.8127.37 | Web UI 与开发者工具 | 已安装 |
| Microsoft Edge | 135.0.3179.73 | Web UI 兼容性验证 | 已安装 |

项目按 MVP 设计不需要 Node.js、npm、Android Studio、Android 模拟器、Docker、Flutter、Qt 或数据库。

## 3. 便携环境启动方式

启动脚本位于：

```text
D:\Coding\KeyPadDev\start-dev.bat
```

双击脚本后会完成以下操作：

1. 为当前开发会话设置 JDK、Android SDK 和 Gradle 缓存路径。
2. 将新版 `java`、`adb` 和 SDK 命令放到当前会话的 `PATH` 前部。
3. 打开 `E:\Code\AiProject\KeyPad` 的 VS Code 窗口。
4. 保留一个已配置的命令行窗口，用于运行 `gradlew`、`adb` 和 SDK 命令。

脚本设置的变量如下：

```text
JAVA_HOME=D:\Coding\KeyPadDev\tools\jdk17
ANDROID_HOME=D:\Coding\KeyPadDev\tools\android-sdk
ANDROID_SDK_ROOT=D:\Coding\KeyPadDev\tools\android-sdk
GRADLE_USER_HOME=D:\Coding\KeyPadDev\cache\gradle
```

这些变量只对脚本启动的 VS Code 和命令行会话生效，不会修改其他项目的全局配置。

## 4. 与系统全局环境的关系

本机原有全局环境仍保持不变：

| 项目 | 全局配置 | 影响 |
|---|---|---|
| `JAVA_HOME` | `D:\Coding\Java\java8` | 普通终端默认仍使用 Java 8 |
| 全局 `java` | `D:\Coding\Java\java8\bin\java.exe` | 不满足 AGP 8.x 构建要求 |
| 全局 `adb` | `C:\Windows\System32\adb.exe` | 2014 年旧版，当前运行失败 |
| `ANDROID_HOME` | 未设置 | 普通终端不知道便携 SDK 位置 |
| `ANDROID_SDK_ROOT` | 未设置 | 普通终端不知道便携 SDK 位置 |
| `GRADLE_USER_HOME` | 未设置 | 普通终端使用默认 Gradle 缓存位置 |

因此，KeyPad 开发应从 `start-dev.bat` 进入。便携会话中的 `adb` 已确认解析到：

```text
D:\Coding\KeyPadDev\tools\android-sdk\platform-tools\adb.exe
```

## 5. 当前项目状态

单模块 Kotlin Android 工程已初始化，可通过 `scripts/build.bat` 构建。当前交付版本为 `1.3.1`（`versionCode 17`）。

| 项目组成 | 当前状态 |
|---|---|
| `settings.gradle.kts` / 根 `build.gradle.kts` | 已存在，`:app` 单模块 |
| `app` 模块 | 已存在（namespace `com.keypad`） |
| Gradle Wrapper（`gradlew` / `gradlew.bat`） | 已锁定 8.13 |
| `local.properties` | 已存在，`sdk.dir` 指向便携 SDK |
| 构建/安装/预览脚本 | `scripts/build.bat`、`scripts/install.bat`、`scripts/preview.bat` 已就绪 |
| APK 构建 | 可执行，输出 `app/build/outputs/apk/debug/app-debug.apk` |
| JVM 单元测试 | 最新已记录为 66 项通过，0 失败 |
| Android Lint | 0 错误 |

已锁定的工具链组合：

| 项目配置 | 当前值 | 说明 |
|---|---:|---|
| JDK | 17 | 已安装 |
| Android Gradle Plugin | 8.13.2 | AGP 8.x 路线 |
| Gradle Wrapper | 8.13 | 与 AGP 8.13 兼容 |
| Kotlin | 2.3.10 | Kotlin Gradle 插件 |
| `compileSdk` | 36 | 对应 SDK 已安装 |
| `minSdk` | 28 | MVP 固定要求 |
| `targetSdk` | 34 | M0 侧载探针；边到边/大屏验证后再提升 |

AGP 8.13 支持 JDK 17、Gradle 8.13 和最高 API 36.1，参见 [Android Gradle Plugin 8.13 官方兼容性说明](https://developer.android.com/build/releases/agp-8-13-0-release-notes)。

## 6. 开发能力就绪情况

| 开发活动 | 状态 | 备注 |
|---|---|---|
| HTML、CSS、JavaScript 编辑 | 就绪 | VS Code 已安装 |
| 浏览器 Web UI 调试 | 就绪 | Chrome、Edge 与 Python HTTP 服务可用 |
| Kotlin/JVM 编译环境 | 就绪 | JDK 17 已验证 |
| Android SDK 编译资源 | 就绪 | API 36 与 Build Tools 已安装 |
| ADB 命令 | 就绪 | 仅在便携会话中保证使用新版 |
| Android APK 构建 | 就绪 | `scripts/build.bat` 默认执行 assembleRelease + testReleaseUnitTest + lintRelease；设置 `KEYPAD_VARIANT=debug` 可切换本地调试构建 |
| USB 真机调试 | 已授权 | 小米 15（ADB 型号 24129PN74C），Android 17 / API 37 |
| Bluetooth HID 真机验证 | 已验证 | HID 注册 READY；Windows 已连接并接收输入（0.3.0） |
| Windows 蓝牙主机测试 | 基础条件就绪 | 电脑蓝牙适配器状态正常 |

## 7. 磁盘占用

| 目录 | 当前占用 |
|---|---:|
| JDK 17 | 303.3 MB |
| Android SDK | 428.1 MB |
| Gradle 缓存 | 已填充，未重测 |
| 工具链合计 | 约 731.4 MB（不含 Gradle 缓存） |

下载目录中的两个原始 ZIP 不计入以上占用。Gradle 发行版、Android Gradle Plugin、Kotlin 插件和 AndroidX 依赖已随构建下载到缓存。

## 8. 常用验证命令

以下命令应在 `start-dev.bat` 打开的命令行中运行：

```powershell
java -version
javac -version
adb version
adb devices -l
sdkmanager --list_installed
```

工程已初始化，可直接构建与测试：

```powershell
.\gradlew.bat --version
.\gradlew.bat assembleDebug
.\gradlew.bat testDebugUnitTest
.\gradlew.bat lintDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb logcat
```

仓库 `scripts/` 中的 `build.bat`、`install.bat`、`preview.bat` 分别封装了构建、安装启动和本地预览的完整流程。

正式签名与默认正式版打包方式见 [Release-Build.md](Release-Build.md)。发布密钥保存在本机用户目录，不提交到 Git。

## 9. 后续验证

1. 本轮脚本迁移后的构建、安装与预览入口已验证，后续随脚本修改复查。
2. 补充手势布局导入导出往返与实际震感验收。
3. 扩展 Android 版本和厂商兼容性，按计划升级 targetSdk。

产品范围、架构和验收要求见 [KeyPad-MVP.md](KeyPad-MVP.md)，逐项进度见 [PROGRESS.md](PROGRESS.md) 与 [ACCEPTANCE.md](ACCEPTANCE.md)。
