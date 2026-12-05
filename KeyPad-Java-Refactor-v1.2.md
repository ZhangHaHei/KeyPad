# KeyPad · Java 原生层重构方案

> V1.2 | 2026-12-05 | 基于 KeyPad-MVP V1.1
>
> 文档性质：技术迁移设计、实施计划与验收规范。未取得实际工程源码，未执行工程编译或真机测试。

## 1. 重构目标

将 Kotlin 原生功能层替换为 Java，保留 WebView + HTML/CSS/JavaScript 前端及原有产品功能，以降低开发环境与构建复杂度。这里的 Java 是 Android 原生功能层，不是服务器后端。

### 1.1 不变的需求

- Android 手机作为蓝牙 HID 键盘，电脑无需接收程序；完全离线。
- Android 9（API 28）及以上；优先验证支持 HID Device Profile 的手机与 Windows 电脑。
- 默认方向键 + 空格、WASD、空白模板；自定义按键、名称、布局、拖拽、缩放、保存与恢复。
- 真实长按、多指同时输入、同键多触点、异常释放。
- 横竖屏、全屏控制、控制与编辑模式隔离、屏幕常亮。
- 仅前台控制，不增加后台常驻承诺；不加入鼠标、摇杆、宏、USB/Wi-Fi 控制、账户、服务器或云同步。
- 原 V1.1 的功能优先级、JSON 布局 schema 与 Bridge 契约继续有效。

### 1.2 重构原则

1. 语言替换不改变业务行为和数据格式。
2. 前端负责界面与触摸采集，Java 负责最终输入状态、连接和异常处理。
3. 核心键盘逻辑不依赖 Android API，支持 JVM 单元测试。
4. 保持单 Gradle app 模块，不为迁移引入过度分层或大型框架。
5. 先验证蓝牙，再开发布局编辑器；若尚无 Kotlin 源码，直接使用 Java 新建工程，无需先写 Kotlin 再重构。

## 2. 技术选型

| 模块 | 原方案 | 新方案 |
|---|---|---|
| 编辑器 | VS Code | VS Code 或任意文本编辑器 |
| 前端 | HTML/CSS/JS | 不变，原生 ES Modules |
| UI 容器 | WebView | 原生 Activity + WebView |
| 原生语言 | Kotlin | Java，JDK 17 |
| 异步与状态 | Kotlin 状态机、可选协程/Flow | 单线程 ExecutorService + Handler + 不可变状态快照 |
| 蓝牙 | BluetoothHidDevice | 不变 |
| JSON | 原生侧校验/可选 Kotlin 序列化 | org.json + 显式校验 |
| 布局存储 | 本地 JSON | JSON + AtomicFile |
| 设置 | 本地设置 | SharedPreferences |
| 桥接 | 受限 JS Native Bridge | AndroidX WebKit WebMessageListener |
| 构建 | Gradle Wrapper + AGP | 不变，可选 Groovy DSL |
| 测试 | JUnit、浏览器 Mock、真机 | Java JUnit、浏览器 Mock、真机 |
| 最低系统 | Android 9 | Android 9 |

不需要 Android Studio、模拟器、Node.js、NDK、CMake、Flutter、Qt SDK、Spring Boot、数据库、Docker 或 Kotlin Gradle 插件。

保留 AndroidX WebKit 这一轻量依赖，用于安全加载本地资源和来源受限的桥接。其传递依赖可能仍含 Kotlin 库，这不意味着需要 Kotlin 业务源码或 Kotlin 编译插件，不应强行排除必要传递依赖。

## 3. 系统架构

```mermaid
flowchart TD
    UI[HTML CSS JS / UI] --> B[Bridge Adapter]
    B --> M[Browser Mock Bridge]
    B --> N[Java NativeBridge]
    N --> S[ControllerSessionManager]
    N --> C[ConnectionManager]
    N --> L[LayoutService]
    S --> K[KeyboardEngine]
    K --> E[HidReportEncoder]
    S --> T[HidTransport]
    C --> T
    T --> H[BluetoothHidTransport]
    T --> F[FakeHidTransport]
    L --> R[LayoutRepository]
    R --> J[Local JSON / AtomicFile]
    H --> W[Windows Native HID Driver]
```

| 模块 | 职责 |
|---|---|
| MainActivity | WebView、权限、系统 UI、生命周期；不保存键盘业务状态 |
| NativeBridge / BridgeDispatcher | 来源检查、请求校验、路由、异步回传 |
| ControllerSessionManager | 控制会话、输入协调、报告发送与异常释放 |
| KeyboardEngine | 触点到键值映射、多指、6KRO、状态快照 |
| HidReportEncoder | 纯 Java HID 编码，与 Android API 解耦 |
| ConnectionManager | 注册、连接、断开、同步与恢复状态机 |
| BluetoothHidTransport | 封装 Android HID API 与回调 |
| LayoutService | 布局 CRUD、验证、模板与控制快照 |
| JsonLayoutRepository | JSON 持久化、原子写入、旧数据兼容 |
| FakeHidTransport | 记录报告、注入发送失败，用于单元测试 |

### 3.1 目录结构

```text
KeyPad/
├── app/
│   ├── build.gradle
│   └── src/
│       ├── main/
│       │   ├── AndroidManifest.xml
│       │   ├── java/com/keypad/
│       │   │   ├── MainActivity.java
│       │   │   ├── bridge/
│       │   │   │   ├── NativeBridge.java
│       │   │   │   ├── BridgeDispatcher.java
│       │   │   │   └── BridgeMessage.java
│       │   │   ├── controller/
│       │   │   │   └── ControllerSessionManager.java
│       │   │   ├── keyboard/
│       │   │   │   ├── KeyboardEngine.java
│       │   │   │   ├── KeyboardState.java
│       │   │   │   ├── HidKeyCode.java
│       │   │   │   └── HidReportEncoder.java
│       │   │   ├── bluetooth/
│       │   │   │   ├── ConnectionManager.java
│       │   │   │   ├── ConnectionState.java
│       │   │   │   ├── BluetoothPermissionHelper.java
│       │   │   │   ├── BluetoothHidTransport.java
│       │   │   │   └── HidDescriptor.java
│       │   │   ├── transport/HidTransport.java
│       │   │   ├── layout/
│       │   │   │   ├── ControllerLayout.java
│       │   │   │   ├── ButtonConfig.java
│       │   │   │   ├── LayoutService.java
│       │   │   │   └── LayoutValidator.java
│       │   │   └── storage/
│       │   │       ├── LayoutRepository.java
│       │   │       ├── JsonLayoutRepository.java
│       │   │       └── SettingsRepository.java
│       │   ├── assets/web/
│       │   │   ├── index.html
│       │   │   ├── css/
│       │   │   ├── js/
│       │   │   │   ├── bridge.js
│       │   │   │   ├── mock-bridge.js
│       │   │   │   ├── controller.js
│       │   │   │   ├── editor.js
│       │   │   │   └── layout.js
│       │   │   └── templates/
│       │   └── res/
│       └── test/java/com/keypad/
│           ├── keyboard/
│           ├── controller/
│           ├── layout/
│           └── support/FakeHidTransport.java
├── docs/
│   ├── KeyPad-MVP.md
│   └── KeyPad-Java-Refactor-v1.2.md
├── gradle/wrapper/
├── gradlew
├── gradlew.bat
├── settings.gradle
├── build.gradle
├── gradle.properties
├── build.bat
├── install.bat
└── README.md
```

目录和类名为建议，不要求每个简单 DTO 都拆成独立文件。若已有工程，应先对照实际路径和接口再迁移。

## 4. 构建环境调整

### 4.1 建议固定版本（新项目参考）

| 工具 | 版本 |
|---|---|
| JDK | 17 |
| Android Gradle Plugin | 8.7.3 |
| Gradle Wrapper | 8.9 |
| compileSdk / targetSdk | 35 / 35 |
| minSdk | 28 |
| Build Tools | 34.0.0 |
| AndroidX WebKit | 1.12.1 |
| JUnit | 4.13.2 |

此为个人侧载开发的保守固定基线，并非当前最新版本或商店发布要求。AGP 8.7 官方兼容表对应 JDK 17、Gradle 8.9、最高 API 35。实际依赖组合须构建验证；已有项目若版本兼容，优先不同时升级工具链。targetSdk 35 需处理 Android 15 的边到边布局、安全区域等行为。若计划上架，另行检查届时的商店要求。

Java 17 编译级别不等于 Android 9 支持所有 Java 17 标准库 API；核心逻辑应使用兼容 API 28 的集合、线程等接口，新 API 需要替代或明确配置 desugaring 并测试。

### 4.2 Gradle 配置示例

`settings.gradle`：

```groovy
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = 'KeyPad'
include ':app'
```

根目录 `build.gradle`：

```groovy
plugins {
    id 'com.android.application' version '8.7.3' apply false
}
```

`app/build.gradle`：

```groovy
plugins {
    id 'com.android.application'
}

android {
    namespace 'com.keypad'
    compileSdk 35

    defaultConfig {
        applicationId 'com.keypad'
        minSdk 28
        targetSdk 35
        versionCode 1
        versionName '1.0.0'
    }

    compileOptions {
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }
}

dependencies {
    implementation 'androidx.webkit:webkit:1.12.1'
    testImplementation 'junit:junit:4.13.2'
}
```

`gradle.properties`：

```properties
android.useAndroidX=true
org.gradle.jvmargs=-Xmx1536m -Dfile.encoding=UTF-8
```

Wrapper 配置固定 Gradle 8.9：

```properties
distributionUrl=https\://services.gradle.org/distributions/gradle-8.9-bin.zip
```

注意：

- Kotlin DSL（`.gradle.kts`）是构建脚本，保留它并不会使 APK 必须使用 Kotlin。改为 Groovy DSL 是可选项。
- 删除 Kotlin Android、serialization、KAPT/KSP 等插件及直接依赖前，先确认无剩余调用。
- 若已有 APK，保留原 applicationId、签名、实际数据路径，提升实际 versionCode；不要直接覆盖为示例值。
- Wrapper 需要脚本、JAR 和配置文件；仅创建 properties 不足以构建。

### 4.3 便携工具目录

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

`start-dev.bat` 可以复用 V1.1 的方案，仅临时设置 JAVA_HOME、ANDROID_HOME、GRADLE_USER_HOME 和 PATH。首次安装 SDK、Gradle 与依赖时需要联网并接受 SDK 许可；缓存完成后可尝试离线构建。产品本身完全离线。

Windows PowerShell 常用命令（环境变量已设置、已有 Wrapper）：

```powershell
sdkmanager.bat --sdk_root="$env:ANDROID_HOME" "platform-tools" "platforms;android-35" "build-tools;34.0.0"
sdkmanager.bat --sdk_root="$env:ANDROID_HOME" --licenses
.\gradlew.bat --version
.\gradlew.bat clean testDebugUnitTest lintDebug assembleDebug
adb devices
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb logcat
```

前端可独立使用已有 Python 启动本地预览，无需安装 Node.js：

```powershell
cd app/src/main/assets/web
python -m http.server 8080 --bind 127.0.0.1
```

Python 只是可选开发预览工具，不是 APK 运行依赖。USB 只用于开发安装与日志，不是产品控制通道。

## 5. Java 键盘核心设计

### 5.1 接口边界

以下代码为接口及实现示例，不是完整可编译工程。

```java
public interface HidTransport {
    // true: 发送请求被接受，不代表主机已确认收到。
    boolean sendKeyboardReport(byte[] report);
}

public interface KeyboardEngine {
    InputResult pointerDown(int pointerId, int usageId);
    InputResult pointerUp(int pointerId);
    InputResult releaseAll();
    KeyboardState snapshot();
}
```

`KeyboardState` 为不可变快照，包含修饰键位图和普通键集合。`InputResult` 包含是否接受、状态是否改变、错误原因和最新快照。`HidKeyCode` 维护标准键名与 USB HID Usage ID 映射；不要混用 Android KeyCode 或 Windows VK。

KeyboardEngine 不直接发送蓝牙报告。ControllerSessionManager 根据结果编码并发送，处理失败与会话终止。

### 5.2 输入状态机

维护 `Map<Integer, Integer>`（pointerId → usageId）。对同一个键的不同触点进行引用管理。普通键顺序保持稳定，报告只在唯一键状态改变或需要同步时发送。

| 事件 | 规则 |
|---|---|
| pointerDown | 新触点激活对应键；重复同键事件幂等 |
| pointerUp | 释放对应触点，最后一个同键触点离开才释放该键 |
| pointerCancel / lostpointercapture | 释放对应触点 |
| 手指移出按键 | 保持原键，直到抬起或取消 |
| 长按 | 保持真实按下状态，不重复模拟 down/up |
| 未知 pointerUp | 忽略，不改变其他按键 |
| 超过六个普通键 | 拒绝新键并反馈，保留已激活六键 |
| 修饰键 | 独立于六个普通键槽 |
| 退出控制或切换布局 | 关闭会话、释放所有按键 |

超过 6KRO 上限被拒绝的触点，需释放后重新按下才允许激活；不自动替换用户仍按住的键。滑动换键与自动连点不在 MVP 范围。

### 5.3 HID 报告

建议采用无显式 Report ID 的 8 字节 6KRO 键盘报告：

| 字节 | 含义 |
|---|---|
| 0 | 左右 Ctrl、Shift、Alt、GUI 位图 |
| 1 | 保留字段，0 |
| 2–7 | 最多六个普通键 Usage ID，空槽填零 |

`sendReport(device, 0, report)` 使用 Report ID 0，数据不含额外 ID 字节。描述符、输入/输出报告及协议模式必须一致。若现有工程已经采用另一种可用描述符及 Report ID，应优先维持兼容，不无故改协议。

建议描述符支持标准键盘的 1 字节 LED 输出报告，并处理主机 GET_REPORT、SET_REPORT、协议模式和必要的 interrupt data 回调，错误类型或 ID 不得无条件成功。Boot/Report 模式兼容性须在 M0 真机验证。

编码器示例：

```java
public final class HidReportEncoder {
    public static final int REPORT_ID = 0;

    private HidReportEncoder() {}

    public static byte[] encode(int modifierMask,
                                java.util.List<Integer> keys) {
        if ((modifierMask & ~0xFF) != 0 || keys.size() > 6) {
            throw new IllegalArgumentException("Invalid keyboard state");
        }
        byte[] report = new byte[8];
        report[0] = (byte) modifierMask;
        java.util.Set<Integer> seen = new java.util.HashSet<>();
        for (int i = 0; i < keys.size(); i++) {
            int usage = keys.get(i);
            if (usage < 0x04 || usage >= 0xE0 || !seen.add(usage)) {
                throw new IllegalArgumentException("Invalid key");
            }
            // 业务层还应根据键库白名单拒绝保留 Usage。
            report[i + 2] = (byte) usage;
        }
        return report;
    }

    public static byte[] empty() {
        return new byte[8];
    }
}
```

修饰键 Usage 为 0xE0–0xE7，映射到 `1 << (usageId - 0xE0)`。

| 操作 | 报告（十六进制） |
|---|---|
| 初始 | `00 00 00 00 00 00 00 00` |
| 右键 | `00 00 4F 00 00 00 00 00` |
| 右键 + 空格 | `00 00 4F 2C 00 00 00 00` |
| 松空格 | `00 00 4F 00 00 00 00 00` |
| 松右键 | `00 00 00 00 00 00 00 00` |
| 左 Ctrl + C | `01 00 06 00 00 00 00 00` |

### 5.4 线程和生命周期

使用一个串行业务执行器，而不是将每个 Kotlin 协程机械替换成线程：

```java
ExecutorService engineExecutor =
        Executors.newSingleThreadExecutor();
Handler mainHandler =
        new Handler(Looper.getMainLooper());
```

- 主线程负责 Activity、WebView、系统权限与 UI。
- 单线程执行器负责输入、连接状态、HID 回调、会话与报告发送。
- 磁盘 IO 可使用独立串行执行器；结果再提交给业务执行器，不阻塞高频输入。
- `registerApp` 回调使用同一业务执行器或只入队一次；UI 回传切回主线程。
- 不合并可能丢失快速点击边沿的 HID 报告；仅合并冗余 UI 状态。
- 每次进入控制模式生成新的 sessionId，持有不可变布局快照。旧会话事件拒绝。
- 页面失焦、隐藏、退出、换布局、Activity 暂停、WebView 重载或渲染进程异常时，立即关闭输入入口，旧事件执行前再次检查会话；清空全部状态，连接可用时尽力发送全零报告。
- 发送失败、断线、HID 被注销时清空状态、禁止输入、通知 UI，必要时重新建立连接。
- 重连先同步空报告，再允许新会话，不重放断线前按键。
- 退出时按释放、断开、注销、资源清理的顺序处理；避免提前关闭执行器丢失释放任务。
- 突然断线或进程被系统杀死无法保证释放报告送达，不承诺绝对无卡键。

## 6. Java Bluetooth HID 适配

### 6.1 权限

```xml
<uses-permission android:name="android.permission.BLUETOOTH"
    android:maxSdkVersion="30" />
<uses-permission android:name="android.permission.BLUETOOTH_ADMIN"
    android:maxSdkVersion="30" />
<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
<!-- 仅在应用主动请求设备可发现时需要 -->
<uses-permission android:name="android.permission.BLUETOOTH_ADVERTISE" />
<uses-feature android:name="android.hardware.bluetooth"
    android:required="false" />
```

Android 12+ 根据实际功能申请 CONNECT 和 ADVERTISE 运行时权限。优先使用系统配对流程及已配对设备列表，不主动扫描，默认不申请 SCAN、位置及 INTERNET 权限。

系统配对、权限撤销、蓝牙关闭、厂商禁用 HID Device 均要处理。跳转系统设置可能导致 App 失去前台、HID 注册被注销；返回时重新检查状态。

### 6.2 连接状态机

```mermaid
stateDiagram-v2
    [*] --> CHECKING
    CHECKING --> REGISTERING
    CHECKING --> DISABLED
    CHECKING --> PERMISSION_REQUIRED
    CHECKING --> UNSUPPORTED
    REGISTERING --> READY: registered callback
    READY --> CONNECTING
    READY --> SYNCING: host connects
    CONNECTING --> SYNCING: connected callback
    SYNCING --> CONNECTED: empty report accepted
    CONNECTED --> DISCONNECTING: release then disconnect
    DISCONNECTING --> READY
    CONNECTED --> READY: link lost
    REGISTERING --> ERROR: failure or timeout
    CONNECTING --> ERROR: failure or timeout
    SYNCING --> ERROR: send failed
    CONNECTED --> ERROR: registration or send failed
    ERROR --> CHECKING: recovery
```

新增 SYNCING 为内部状态。若旧前端仅识别 CONNECTING，可对外映射成 CONNECTING，保持 Bridge 契约。

### 6.3 实现步骤

1. 获取 BluetoothManager / BluetoothAdapter，检查能力、权限和开关。
2. `getProfileProxy(..., BluetoothProfile.HID_DEVICE)` 获取 BluetoothHidDevice。
3. 使用 BluetoothHidDeviceAppSdpSettings 注册键盘描述符与 subclass。
4. `registerApp(...)` 返回 true 仅表示请求提交，必须等待 `onAppStatusChanged` 确认注册成功。
5. 从已配对设备选择主机，调用 `connect(device)`，也支持受控的主机发起连接；第一版只允许一个活动主机。
6. 等待 `onConnectionStateChanged`，连接成功后发送全零报告，再允许输入。
7. `sendReport(...)` 发送键盘状态，`replyReport(...)` 等处理主机协议回调。
8. 退出时释放按键、断开、注销、closeProfileProxy、清理执行器。

注册、连接均为异步流程；处理超时、过期回调、服务断开及权限异常。重连退避与最近设备记忆为 P1，不在后台无限重试。Android 官方 API 提示应用不在前台时可被自动注销 HID 注册，因此第一版不强求后台持续连接。

## 7. WebView 与 Java Bridge

### 7.1 保持消息协议

沿用 V1.1 JSON 格式：`id`（需响应时）、`type`、`sessionId`（控制会话内）、`payload`。

```json
{
  "id": "req-42",
  "type": "pointerDown",
  "sessionId": "session-abc",
  "payload": {
    "pointerId": 3,
    "buttonId": "right"
  }
}
```

| 请求 | 参数/职责 |
|---|---|
| getStatus | 查询连接及能力 |
| listPairedDevices | 查询已配对设备 |
| connect / disconnect | deviceId（连接时） |
| openController / closeController | layoutId / sessionId |
| pointerDown | sessionId、pointerId、buttonId |
| pointerUp / pointerCancel | sessionId、pointerId |
| releaseAll | sessionId、reason |
| listLayouts / loadLayout | 查询布局 |
| saveLayout / deleteLayout | 校验、保存、删除 |

原生层根据 session 的布局快照把 buttonId 映射为 Usage ID，不信任前端传入任意键值。高频输入按顺序处理，不逐条等待 UI 响应；前端接收拒绝、断开和状态变化事件。已有响应格式保持不变，若尚无实现，则可采用 `id + ok + payload/error`，事件采用 `type + payload`。

### 7.2 安全桥接

使用 WebViewAssetLoader 加载：

```text
https://appassets.androidplatform.net/assets/web/index.html
```

检查 `WebViewFeature.WEB_MESSAGE_LISTENER` 支持情况。注册来源受限的 Java Bridge，并验证主框架：

```java
String origin = "https://appassets.androidplatform.net";

WebViewCompat.addWebMessageListener(
        webView,
        "KeyPadNative",
        java.util.Collections.singleton(origin),
        (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
            if (!isMainFrame || !origin.equals(sourceOrigin.toString())) {
                return;
            }
            String json = message.getData();
            if (json != null) {
                dispatcher.enqueue(json, replyProxy);
            }
        }
);
```

以上为注册片段，完整实现还需 asset loader、导航拦截、消息路由、来源规范化及生命周期控制。JS 适配层使用：

```javascript
function postNative(message) {
    window.KeyPadNative.postMessage(JSON.stringify(message));
}
```

- 本地页面通过 onmessage 接收回复与事件；Java 在主线程使用有效 replyProxy 回传，页面握手后才能主动推送，重载后旧 proxy 失效。
- 浏览器端继续使用 Mock Bridge，便于独立开发 UI。
- 不支持 WEB_MESSAGE_LISTENER 时提示更新 Android System WebView；不默认降级为无来源限制的桥接。
- 只加载可信本地资源，拦截外部导航与子资源，禁止不可信 iframe、文件跨域、mixed content；Release 关闭 WebView 调试。
- 用户标签用 textContent 渲染，不把 JSON 拼接为 HTML/JS；限制消息大小、布局数量、数值范围和请求类型。
- 明确 INVALID_REQUEST、INVALID_SESSION、NOT_CONNECTED、KEY_LIMIT、STORAGE_ERROR 等错误码，避免静默失败。

## 8. 布局与本地数据

保留 V1.1 schema version 1、键名、坐标和样式字段。

```json
{
  "version": 1,
  "id": "arrows-default",
  "name": "方向控制器",
  "orientation": "landscape",
  "backgroundColor": "#16181C",
  "buttons": [
    {"id":"up","label":"↑","key":"ARROW_UP","x":0.20,"y":0.12,"width":0.12,"height":0.22},
    {"id":"left","label":"←","key":"ARROW_LEFT","x":0.06,"y":0.38,"width":0.12,"height":0.22},
    {"id":"down","label":"↓","key":"ARROW_DOWN","x":0.20,"y":0.38,"width":0.12,"height":0.22},
    {"id":"right","label":"→","key":"ARROW_RIGHT","x":0.34,"y":0.38,"width":0.12,"height":0.22},
    {"id":"space","label":"SPACE","key":"SPACE","x":0.66,"y":0.38,"width":0.28,"height":0.34}
  ]
}
```

```java
public interface LayoutRepository {
    java.util.List<ControllerLayout> list() throws java.io.IOException;
    ControllerLayout load(String id) throws java.io.IOException;
    void save(ControllerLayout layout) throws java.io.IOException;
    void delete(String id) throws java.io.IOException;
}
```

- 使用 JSONObject / JSONArray 与 POJO 互转。
- 新项目默认 `filesDir/layouts/`；已有工程保留实际路径或明确迁移。
- 使用 AtomicFile.startWrite / finishWrite / failWrite，串行保存，避免写入失败破坏旧布局。
- 校验 ID 安全格式、按键唯一性、键值白名单、有限坐标、正宽高、画布边界及重叠；拒绝任意路径或 `..`。
- 旧数据读写语义一致；未知版本报错，不静默覆盖；保留原样式与已有扩展字段。
- SharedPreferences 保存最近设备、最近布局及少量设置；若旧工程使用 DataStore，则先迁移设置再删除依赖。
- Java 化本身不增加 JSON schema 版本。
- Android org.json 在普通 JVM 单元测试中可能是 SDK stub；纯键盘逻辑不依赖它。JSON 适配测试可用真机 instrumentation 或专门的 JVM 测试依赖，不启用默认返回值来掩盖问题。

## 9. Kotlin 到 Java 的迁移映射

| Kotlin 写法（若存在） | Java 方案 |
|---|---|
| data class | final class、构造器、getter、equals/hashCode |
| enum / sealed class | enum、小型结果类 |
| object / companion object | static final、静态方法或显式实例 |
| StateFlow | 不可变快照 + Listener |
| CoroutineScope / launch | ExecutorService + Handler |
| suspend / withContext | 回调与明确任务队列 |
| kotlinx.serialization | org.json 显式编解码 |
| Kotlin 空安全 | 构造约束、显式 null 检查 |
| ByteArray | byte[]，注意有符号 byte |
| 扩展函数 | 静态工具方法或实例方法 |
| Kotlin 单测 | Java JUnit |

迁移重点不是语法替换，而是保持空安全、并发顺序、生命周期、取消语义与数据兼容性。旧模块未迁移前允许 Java/Kotlin 临时共存；不要在同包定义同名类。

## 10. 实施计划

若尚未开始实现，直接从 Java M0 开始；若已有 Kotlin 项目，按以下步骤迁移，每个阶段独立提交，保证可以回退。

| 阶段 | 工作 | 完成条件 |
|---|---|---|
| R0 | 备份、迁移分支、记录原版本、构建、签名、布局及现有行为 | 已知基线，有回归方法 |
| R1 | Java KeyboardEngine、KeyboardState、HidReportEncoder、FakeTransport | JVM 测试通过，报告向量一致 |
| R2 / M0 | Java Bluetooth HID 固定五键 Demo | 目标手机与 Windows 连接、长按、多键、释放正常 |
| R3 | Java LayoutService、JSON Repository、设置迁移 | 旧布局可读取、保存与重启恢复 |
| R4 / M1 | Java NativeBridge、ControllerSessionManager、MainActivity | 原 Web UI 与 Mock 工作，异常释放正确 |
| R5 / M2 | 自定义布局编辑器、模板及管理功能（缺失时实现） | 五键和 WASD 自定义布局保存、复用 |
| R6 | 移除 Kotlin 插件及无用依赖，可选 Groovy DSL | clean build、test、lint、APK 安装成功 |
| R7 / M3 | 真机回归、全屏体验、稳定性与性能 | P0 验收全通过 |

建议提交粒度：baseline、keyboard-java、hid-java、storage-java、bridge-java、remove-kotlin、regression。

如果 M0 失败，先定位手机 HID Profile、权限、注册回调、系统前台状态与 Windows 协议兼容性。不能以加入电脑接收端、Wi-Fi 等方式绕过原产品约束。

## 11. 测试与验收

### 11.1 JVM 单元测试

| ID | 场景 | 预期 |
|---|---|---|
| UT01 | 空状态 | 8 字节全零 |
| UT02 | RIGHT + SPACE | 两个 Usage 均正确 |
| UT03 | 只松 SPACE | RIGHT 保持按下 |
| UT04 | 同一键两个触点 | 最后一个离开才释放 |
| UT05 | 重复 down / 未知 up | 幂等，不改变其他键 |
| UT06 | 左右修饰键、Ctrl+C | 位图与普通槽正确 |
| UT07 | 第七个普通键 | 拒绝，原六键保留 |
| UT08 | 释放后重新按第七键 | 正常激活 |
| UT09 | cancel / releaseAll | 清理对应或全部触点 |
| UT10 | 旧 session 迟到事件 | 拒绝，不重新按键 |
| UT11 | FakeTransport 发送失败 | 清空状态、恢复 |
| UT12 | 断线重连 | 空报告先发，无旧输入重放 |
| UT13 | 快速连续点击 | down/up 边沿顺序完整 |
| UT14 | 描述符与报告长度、ID | 与编码协议一致 |
| UT15 | 布局非法坐标、重复 ID、未知键值 | 拒绝配置 |

FakeTransport 保存每次报告的副本，并可注入发送失败与断线。纯业务测试不直接实例化 Android Bluetooth API。

### 11.2 浏览器与前端

- [ ] Mock Bridge 与 Native Bridge 契约相同。
- [ ] 主页、设备、编辑、控制四个页面正确切换。
- [ ] 编辑布局、拖拽、缩放、映射及保存功能完整。
- [ ] 编辑模式不发送输入；旧 session 被拒绝。
- [ ] pointercancel、lostpointercapture、页面隐藏正确释放。
- [ ] 非法消息、恶意标签、外部资源不能越权调用原生能力。

### 11.3 真机与 Windows

- [ ] 无电脑接收软件即可通过蓝牙识别手机为键盘。
- [ ] 断网仍可配对连接控制。
- [ ] 五键映射正确，右键持续按住 10 秒有效。
- [ ] 右键与空格同时有效，松任一不影响另一。
- [ ] 至少三键同时按下；六键上限符合约定。
- [ ] 快速点击、同键多触点和触摸取消正常。
- [ ] 切换布局、退出、锁屏、前后台切换、WebView 重载无可复现卡键。
- [ ] 蓝牙断开、系统关闭蓝牙、重连及权限拒绝后能够安全恢复。
- [ ] 自定义布局保存、复制、删除、重启恢复、横竖屏安全区域正常。
- [ ] 若有旧 APK，覆盖安装保留数据与设置。
- [ ] 连续控制两小时，记录异常、耗电、发热。
- [ ] APK 无 INTERNET 权限，不加载外部网络资源。
- [ ] 最低 Android 9 与 Android 12+ 权限模型按真实设备记录测试结果。

沿用 V1.1 性能目标：正常连接下端到端 P95 延迟争取低于 30 ms，UI 目标 60 FPS。端到端需测量手机触摸到电脑响应的完整时间，而非仅测 sendReport 调用耗时；实际性能未验证。

## 12. 风险、决策与最终交付

| 风险 | 对策 |
|---|---|
| 厂商禁用 HID Device | 最先验证真实设备；明确提示不支持 |
| 后台自动注销注册 | 仅前台控制，返回后重新检查 |
| 突然断线释放未送达 | 本地清空、重连先空报告、主机验收 |
| 旧 WebView 不支持桥接 | 运行时检查、提示更新 |
| Java 17 库兼容 | 限制 API、必要时 desugaring |
| 多指与旧事件 | 串行状态机、不可变快照、session 隔离 |
| 数据或签名变化 | 保持实际 applicationId、签名与旧 schema |
| 工具版本 | 固定兼容基线，真实工程构建确认 |

新增的建议性技术决策：Java 17 编译基线、可选 Groovy DSL、单业务执行器、org.json/AtomicFile、无显式 Report ID 的 6KRO 方案、SYNCING 内部状态。已有可用工程应优先保持协议、路径、签名和版本兼容。未取得实际仓库，因此以上模块名称、构建脚本和示例不是对现有代码的已实施修改。

交付物：

- Java Android 工程与原 Web 前端；没有 Kotlin 业务源码或直接 Kotlin 编译插件。
- 原布局 JSON 和 Bridge 兼容。
- JUnit 测试、浏览器 Mock、真机验收记录。
- Debug APK，可选签名 Release APK。
- README（环境、编译、安装、调试、配对）及技术文档。

**下一步：先完成最小 Java Bluetooth HID 五键 Demo，验证连接、长按、多点触控和异常释放，再接入 WebView 与布局编辑器。**

## 13. 官方参考

- Android HID Device API: https://developer.android.com/reference/android/bluetooth/BluetoothHidDevice
- HID 回调: https://developer.android.com/reference/android/bluetooth/BluetoothHidDevice.Callback
- 蓝牙权限: https://developer.android.com/develop/connectivity/bluetooth/bt-permissions
- AGP 8.7 兼容性: https://developer.android.com/build/releases/agp-8-7-0-release-notes
- 命令行构建: https://developer.android.com/build/building-cmdline
- Android 工具: https://developer.android.com/tools
- WebView 本地资源: https://developer.android.com/develop/ui/views/layout/webapps/load-local-content
- WebViewCompat: https://developer.android.com/reference/androidx/webkit/WebViewCompat
- 桥接安全: https://developer.android.com/privacy-and-security/risks/insecure-webview-native-bridges
- USB HID Usage Tables: https://usb.org/hid

---
本文件覆盖 V1.1 中与 Kotlin 及相关技术选型冲突的内容；产品功能需求仍以 V1.1 为准。所有示例均为设计参考，实际构建、描述符、手机兼容性及性能须经实施验证。
