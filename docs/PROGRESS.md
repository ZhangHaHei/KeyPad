# KeyPad 开发进度

更新日期：2026-12-05。当前交付为 `1.1.1`。**M1（WebView）迁移完成，P0 + P1 全部实现。**

## 当前状态

- P0（F01–F07）全部实现：E01–E12 编辑器、L01–L06 布局管理、B01–B04 蓝牙、C01–C07 控制。
- P1（F08–F10）全部实现：P01 按键外观、P02 震动、P03 阅读模板、P04 导入导出、P05 最近设备重连。
- M1（WebView + JS 桥）迁移完成：界面由 WebView 加载 `assets/web/` 的 HTML/CSS/JS，原生侧只保留输入核心、蓝牙、布局存储与桥分发。
- 1.1.1 恢复 WebView 编辑器的位置和尺寸微调，并让网格线和拖动吸附随同一个开关切换。
- 剩余工作包括 targetSdk 升级、边到边与安全区真机验收。

| 阶段 | 内容 | 状态 |
|---|---|---|
| 工程初始化 | 单模块 Kotlin Android、Wrapper、便携构建/安装脚本 | 完成 |
| M0 输入引擎 | 8 字节 HID、6KRO、修饰键、同键多指、会话隔离、异常清空 | 完成，58 项 JVM 测试通过 |
| M0 蓝牙 | HID 注册、连接状态、配对引导、主机报告回调、超时 | 完成，已连 Windows 收到输入 |
| M1 WebView | WebViewAssetLoader + WebMessageListener 桥 + HTML/CSS/JS 前端 | 完成，全部 UI 已迁移 |
| M2 编辑器 | 拖动/缩放/微调/边界/重叠/撤销/重置/网格/加删键/改键值/改文字/外观 | 完成 |
| M2 布局管理 | 命名布局、模板、复制/重命名/删除、双方向保存、导入导出 | 完成 |
| P1 增强 | 外观/震动/阅读模板/导入导出/最近设备重连 | 完成 |
| M3 | 边到边与安全区、系统版本兼容性 | 已有安全区和沉浸模式实现，待真机验收 |

## 已有验证证据

- `build.bat`：assembleDebug + testDebugUnitTest + lintDebug 成功。
- JVM 单元测试 **58 项通过，0 失败**。
- 编辑器侧真机验收（小米 15 / Android 17）：拖动/缩放/点选微调/边界重叠/撤销重置/取消/网格/加删键/改键值/布局管理/横竖屏。
- 蓝牙：HID 注册 READY、Windows 连接并收到方向键。
- 布局存储 v2：命名布局 × 双方向 + 按键外观（color/corner/opacity），AtomicFile 原子写入。
- M1 迁移后：WebView 加载本地页面 + 桥（getStatus/控制器/编辑器/布局管理）真机可用。

## 下一道门槛

### M3 屏幕与系统适配

- 边到边（edge-to-edge）：targetSdk 34 → 更高，验证 Android 15+ 行为。
- 安全区/刘海屏适配：横屏时按键避开刘海。

## 如何持续查验

1. 执行 `build.bat`，检查 `BUILD SUCCESSFUL` 和测试报告。
2. `install.bat` 更新手机 APK（debug 版为 `com.keypad.dev`）。
3. 主机检测页复验核心输入。
4. 按阶段更新验收表；未实测项目保持「未测」。
