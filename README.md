# KeyPad

把 Android 手机变成离线蓝牙键盘。手机通过标准 Bluetooth HID 向 Windows 发送键盘报告，电脑无需接收端软件。

**当前版本为 `1.0.0`。每个布局分别保存横竖屏按键的位置和尺寸。** 编辑器和控制器跟随系统方向切换，旋转时保留当前页面和蓝牙连接。

## 查看效果和进度

- 双击 `preview.bat`，在浏览器打开 <http://127.0.0.1:8080>。这是五键交互方向预览；拖拽编辑请在手机 App 中查看。
- 在 Windows 打开 <http://127.0.0.1:8080/host-test.html>，用于观察真实键盘输入，支持导出最近 2000 条事件。
- [docs/PROGRESS.md](docs/PROGRESS.md)：已完成内容、验证证据、剩余阶段；每次交付更新。
- [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)：真机验收步骤和结果表。
- 单元测试 HTML 报告：`app/build/reports/tests/testDebugUnitTest/index.html`。
- Lint HTML 报告：`app/build/reports/lint-results-debug.html`。

预览服务只绑定本机 `127.0.0.1`；不对局域网开放，也不进入 APK。关闭终端或按 Ctrl+C 可停止手动启动的服务。

## 构建与安装（Windows）

本机便携环境：`D:\Coding\KeyPadDev`。脚本只修改当前进程的环境变量，不影响系统原有 Java 8 和 ADB。

```powershell
.\build.bat           # 编译 APK + JVM 单元测试 + Android Lint
.\install.bat         # 安装已有 debug APK 并启动
.\preview.bat         # Python 本地预览服务
```

APK：`app/build/outputs/apk/debug/app-debug.apk`。调试包可重复安装，不需要 Android Studio、模拟器或 Node.js。

若小米系统拒绝 USB 安装，可将上述 APK 复制到手机下载目录，用文件管理器覆盖安装。

## 拖拽布局

打开手机系统自动旋转。在首页点“当前布局”可选择或新建五键布局，再点“编辑布局”。竖握手机拖动按键，横握手机可继续编辑同一布局的横屏排布。两边的草稿和撤销记录分别保留，点一次“保存”即可写入两个方向；“取消”放弃本轮两边的修改。编辑无需连接蓝牙。

点选要缩放的按键，拖动右下角的箭头。向右加宽，向下增高，左上角固定。要精调，可点“微调位置 · 切换到尺寸”，再用“宽− / 高− / 高+ / 宽+”，每次调整画布对应边长的 1%。横屏侧栏可上下滚动。点“撤销”可以还原上一次缩放；点“保存”后控制器按新尺寸显示和响应触摸。

`0.2.1` 修复拖动距离被放大的问题：画布固定接收触点，按键只作视觉位移；真机实测手指水平移动 150 像素，按键移动约 149 像素。

旧版两套位置归入“默认五键”。每次启动都会恢复上次选中的布局。横屏下在左侧画布拖动、右侧工具栏保存。微调每次移动 1%，网格吸附步长为 2.5%。两键重叠时会标红，保存提示会指出需要修正的方向。

其他便携目录可设置 `KEYPAD_DEV_HOME`；同步修改本机未跟踪的 `local.properties`。有多个手机时：`.\install.bat -s <设备序列号>`。

本次首次联网构建使用了电脑已有的代理。若命令行访问官方仓库失败，可只在当前 PowerShell 中设置（端口以实际配置为准）：

```powershell
$env:GRADLE_OPTS='-Dhttps.proxyHost=127.0.0.1 -Dhttps.proxyPort=7890 -Dhttp.proxyHost=127.0.0.1 -Dhttp.proxyPort=7890'
.\build.bat
```

缓存齐全后可运行 `.\build.bat --offline`。不在仓库内固定任何代理设置。

## 手机上操作

1. 开启 USB 调试；小米可能还需要“USB 安装”，解锁并确认安装提示。
2. 打开“KeyPad 验证版”，点击“检查并启用蓝牙键盘”，允许附近设备权限。系统蓝牙必须开启。
3. 若之前配对过但无法连接，在 Windows 删除 Xiaomi 15，并在手机蓝牙设置中取消电脑的配对；随后返回 KeyPad。
4. 等待 `READY`。点“让电脑发现手机”，允许 120 秒可发现，随即返回 KeyPad 保持页面打开。**从 Windows 添加手机**并确认配对，不要在手机设置里主动连接电脑。App 会临时运行最多 3 分钟的配对前台服务，避免系统配对页遮挡时注销 HID。完成后点“选择已配对电脑”。
5. 等待 `CONNECTED`，进入五键控制器。在电脑检测页点“开始检测”，再操作手机。

如果旧配对没有识别为键盘，可在两端删除该配对，在 App 已显示 `READY` 的情况下重新配对。不要将“已配对”当作 HID 已连接。

旋转控制器会先释放原方向按住的键，再从当前布局加载新方向的位置，可直接继续按键。系统失焦时暂停输入，回到控制器后重新接受触摸；主动退出或切到后台会结束本次控制。

## 当前结构

```text
app/src/main/java/com/keypad/
  MainActivity.kt                  原生配对引导与五键验证 UI
  bluetooth/ConnectionManager.kt  HID 注册、连接、报告回调、超时与资源释放
  keyboard/KeyboardEngine.kt      与 Android 解耦的输入状态机
  keyboard/HidReportEncoder.kt    无 Report ID 的 8 字节 6KRO 报告
  keyboard/KeyCatalog.kt          HID 键值目录（M0 UI 仅暴露五键）
  layout/                          五键布局校验、编辑状态、原子 JSON 存储
app/src/test/                     JVM JUnit 测试
preview/                          交互方向预览和 Windows 按键检测页
docs/                             进度、架构决策与验收记录
```

核心输入和 HID 回调都在 Android 主线程串行处理。状态变更才发送报告；主机请求同步、释放和重连除外。普通键超过 6 个会拒绝新触点；修饰键不占 6 个槽位。发送失败关闭会话，重连先发空报告，旧会话不能重放。

## 日志

使用环境文档中的便携开发终端，或直接指定新版 ADB：

```powershell
& D:\Coding\KeyPadDev\tools\android-sdk\platform-tools\adb.exe logcat -s KeyPadHid AndroidRuntime
```

不记录输入内容，不申请互联网、扫描或定位权限。只在用户主动请求可发现时申请广播权限。

`0.1.1-m0` 增加 `FOREGROUND_SERVICE` / `FOREGROUND_SERVICE_CONNECTED_DEVICE`，仅在配对流程临时使用；进入控制器、断开、退出 App 或 3 分钟到期会结束。后台和失焦仍会释放输入，不提供后台控制保证。连接握手等待上限改为 45 秒，给 Windows 首次发现驱动留出时间。

## 技术版本

JDK 17 / AGP 8.13.2 / Gradle 8.13 / Kotlin 2.3.10 / compileSdk 36 / minSdk 28 / targetSdk 34。

targetSdk 34 是 M0 侧载验证阶段的明确选择，暂缓 Android 15+ 强制边到边布局与大屏行为迁移；不是上架配置。目标手机 Android 17 的兼容表现必须真机测试。升级目标版本列入 M3。决策与官方依据见 [docs/DECISIONS.md](docs/DECISIONS.md)。
