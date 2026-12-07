# KeyPad

把 Android 手机变成一块离线蓝牙键盘。靠在沙发上用手机翻页，或把方向键和 Space 摆到拇指附近，就能控制 Windows。电脑通过标准 Bluetooth HID 接收输入，手机与电脑通过蓝牙连接。

当前开发版本为 **1.3.3**。适用于 Android 9 及以上、支持 HID Device Profile 的设备。已使用小米 15 / Android 17 与 Windows 11 验证主要输入流程；其他设备的兼容性仍需实测。

## 界面

| 首页 | 全屏控制器 |
|---|---|
| ![KeyPad 1.3.1 首页实机截图](docs/images/home.png) | ![KeyPad 1.3.1 控制器实机截图](docs/images/controller.png) |

## 能做什么

- **自由摆放按键**。添加、删除、改键值与键面文字，拖动和缩放，按 1% 微调，按需开启网格吸附。
- **滑动触发按键**。普通键与多个手势区放在同一布局中，上下左右分别绑定键值，抬手触发一次，成功触发时短暂显示键名。
- **分别安排横竖屏**。同一布局保存两套位置和尺寸，旋转时保留连接；手势区名称和四向映射共用。
- **管理自己的布局**。方向键、WASD、阅读及空白模板，支持复制、重命名、JSON 导入导出。
- **让操作更顺手**。按键库支持英文搜索，首页设置分别控制普通键震动与手势震动；系统返回逐层关闭面板，从控制器返回首页。

## 安装与连接

1. 在 Windows 构建 APK，命令见下文。将 `app/build/outputs/apk/debug/app-debug.apk` 安装到手机，也可以连接 USB 后运行安装脚本。
2. 打开手机上的 **KeyPad 验证版 DEV**，点「连接电脑」并启用蓝牙键盘，允许附近设备权限。
3. 首次连接时，点「让新电脑发现手机」，保持 App 前台，从 Windows 蓝牙设置添加手机并确认配对。
4. 回到 App 选择已配对的电脑。连接成功后面板自动收起，点「进入控制器」开始操作。
5. 返回首页编辑布局或打开设置。使用安卓返回键或返回手势离开控制器时，App 会释放按住的键并保留连接。

DEV 包名为 `com.keypad.dev`，与正式包 `com.keypad` 可同时安装，两者的设置和布局分别保存。小米手机可能需要同时开启开发者选项中的「USB 调试」「USB 安装」。

若连接超时，可先在两端删除旧配对，然后在 App 已启用蓝牙键盘时重新从 Windows 配对。

## 配一个滑动翻页区

打开「编辑布局」，点「添加手势区」，给它命名为「翻页」。将左滑绑定 `Page Down`，右滑绑定 `Page Up`，上下方向可以留空。拖动到顺手的位置、调整大小，转屏后安排另一个方向，再保存。

在控制器内滑动至少 24 dp 后抬手，会触发一次约 60 ms 的按键。轻点、原地长按、未绑定方向和被系统取消的滑动均不触发。普通键仍支持按住与多指操作，最多同时保持六个普通键及独立修饰键。

## 在 Windows 构建

需要 JDK 17、Android SDK 命令行工具和 Gradle 依赖。当前项目使用便携环境 `D:\Coding\KeyPadDev`，其他位置可设置 `KEYPAD_DEV_HOME`。本机环境说明见[开发环境清单](docs/Development-Environment.md)。

在仓库根目录执行以下命令。

```powershell
.\scripts\build.bat          # 构建 debug APK、JVM 测试和 Android Lint
.\scripts\install.bat        # 安装已有 debug APK 并启动 DEV 版
.\scripts\preview.bat        # 本机浏览器预览与主机按键检测页
```

多手机时用 `.\scripts\install.bat -s <设备序列号>`。缓存齐全后可用 `.\scripts\build.bat --offline`。

预览服务位于 `http://127.0.0.1:8080`，Windows 按键检测页为 `http://127.0.0.1:8080/host-test.html`。完整编辑器和蓝牙功能在手机 App 中验证。

## 项目与进度

Android 原生层负责蓝牙、输入状态和布局存储，WebView 从 APK 本地资源加载 HTML、CSS 和 JavaScript。布局文件采用 v3，兼容读取 v1/v2。当前工具链为 JDK 17、AGP 8.13.2、Gradle 8.13、Kotlin 2.3.10，compileSdk 36、minSdk 28、targetSdk 34。

```text
app/       Android 工程、本地 Web 界面与单元测试
scripts/   构建、安装、预览与便携环境脚本
preview/   浏览器预览和 Windows 按键检测页
docs/      需求、开发说明、进度、截图与验收记录
gradle/    Gradle Wrapper
```

最新已记录的 JVM 结果为 **66 项通过**。按键长按、多指、手势及返回流程的真机记录和待验项目见[验收表](docs/ACCEPTANCE.md)。导入导出往返、实际震感与其他 Android 设备仍需补充验收。

- [开发进度](docs/PROGRESS.md)
- [功能清单](docs/FEATURES.md)
- [控制流程与手势区需求](docs/KeyPad-交互与手势区域需求.md)
- [MVP 与技术设计](docs/KeyPad-MVP.md)
- [实现决策](docs/DECISIONS.md)

测试报告生成在 `app/build/reports/tests/testDebugUnitTest/index.html`，Lint 报告在 `app/build/reports/lint-results-debug.html`。使用便携环境中的 ADB 执行 `adb logcat -s KeyPadHid AndroidRuntime` 可读取连接与崩溃日志。

手势区可以与按键叠放，重叠位置优先响应普通按键。编辑器允许删除全部元素并保存空白布局，之后可以重新添加按键或手势区。
