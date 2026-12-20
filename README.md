<p align="center">
  <img src="docs/images/readme/keypad.svg" alt="" width="80" height="80">
</p>

<h1 align="center">KeyPad</h1>

<p align="center">
  <strong>把 Android 手机变成蓝牙控制面板</strong><br>
  自由组合按键、触控板和音量滑条。<br>
  直连电脑，无需 Wi-Fi 或接收程序。
</p>

<p align="center">
  <a href="https://github.com/ZhangHaHei/KeyPad/releases/latest"><strong>下载 APK</strong></a> ·
  <a href="#快速上手">快速上手</a> ·
  <a href="#导入示例布局">示例布局</a> ·
  <a href="docs/USER_GUIDE.md">使用指南</a>
</p>

## 功能演示

| 切换布局 | 编辑按键 | 影音遥控 |
| :---: | :---: | :---: |
| [<img src="docs/images/readme/switch-layout.gif" width="264" alt="点下一页，打开控制舱切换到影音遥控，再返回上一布局">](docs/images/readme/switch-layout.gif) | [<img src="docs/images/readme/edit-layout.gif" width="264" alt="拖动空格键右下角缩小键帽，移到中间，全屏预览后撤销">](docs/images/readme/edit-layout.gif) | [<img src="docs/images/readme/touchpad.gif" width="264" alt="在触控板上滑动、点左键、向右滑动音量条，再点播放或暂停">](docs/images/readme/touchpad.gif) |

演讲时用大按键翻页。要播放视频，双击屏幕边缘的把手，选中带触控板和音量滑条的布局。播放结束，轻点把手就能回到翻页布局，无需重新配对。

**[布局快切](docs/USER_GUIDE.md#布局快切)**（1.10.8）

| 把手手势 | 操作结果 |
| --- | --- |
| 轻点 | 默认在最近两套布局之间往返 |
| 双击 | 只展开布局列表，点选即可切换 |
| 双击时第二下按住 | 上下滑到目标，松手切换 |
| 按住 | 临时使用另一套布局，松手返回 |
| 向屏幕内侧滑动 | 打开[控制舱](docs/USER_GUIDE.md#首页与控制舱) |

把手和列表会跟随六套主题变色。也可以在「设置 → 布局快切」里指定固定目标。

*动图使用旧版界面在浏览器中离线录制，橙色圆点表示模拟触摸。1.10.5 的把手只在向内滑动时显示箭头。*

### 导入示例布局

1. 打开 [KeyPad-demo.json](docs/examples/KeyPad-demo.json)，在 GitHub 文件页点 **Download raw file**，将文件保存到手机。
2. 在 KeyPad 首页点 **我的布局 → 导入布局**，选择刚下载的文件。导入后会保留原有布局，并选中「演示翻页」。

| 布局 | 按键和手势 |
| --- | --- |
| **演示翻页** | 开始和退出放映分别发送 `F5`、`Esc`，上一页和下一页分别发送 `Page Up`、`Page Down`。 |
| **影音遥控** | 单指移动光标，双指滚动。左右滑动调音量，点音符切换静音。播放键发送空格，两侧按键发送左右方向键。 |

1.10.4 起会先列出新增布局和重名处理结果，等你确认后再导入。使用 1.10.3 时，选好文件就会直接导入。

<details>
<summary>查看两套布局的横屏效果</summary>

两套布局都包含横竖屏配置。旋转手机后，翻页键会左右并排，影音遥控的触控板和播放键则分别放在左右手边。

<p align="center">
  <img src="docs/images/readme/landscape-slides.png" width="48%" alt="横屏演示翻页，左侧为放映控制，中间和右侧为上一页、下一页">
  <img src="docs/images/readme/landscape-media.png" width="48%" alt="横屏影音遥控，左手操作触控板，右手控制音量和播放">
</p>

</details>

## 快速上手

手机需要 **Android 9 或更高版本**，并支持蓝牙 HID 设备模式，即能充当蓝牙键盘和鼠标。电脑需要能连接这类蓝牙设备。以下以 Windows 为例。

**从旧正式版升级**时，直接安装新版 APK 即可保留原布局。请勿先卸载或清除数据。已有布局库不会自动添加「鼠标触控板」，需要时可在「我的布局 → 新建布局」中选择同名模板。

1. 从 [GitHub Releases](https://github.com/ZhangHaHei/KeyPad/releases/latest) 下载附件中的 `.apk` 文件并安装到手机。
2. 打开手机和电脑的蓝牙。在 KeyPad 点 **连接设备 → 启用蓝牙键盘**，按系统提示允许访问附近设备。
3. 点 **让新电脑发现手机**。在 Windows 的 **设置 → 蓝牙和设备 → 添加设备 → 蓝牙** 中选择手机，核对两端的配对码并确认。
4. 首页显示「已连接」后，点 **进入控制器**。让 KeyPad 保持在前台，在电脑上选中播放器或演示窗口，再试按手机上的按键。

也可以先离线试用。在 **我的布局 → 新建布局** 里选「阅读」模板，取名后点「编辑」，把翻页键拖到拇指够得着的位置，点「外观预览」看看效果。

> **只想试按？** 选择「仅预览 · 不发送」。即使电脑已经连接，也需要你点「开始控制」才会发送输入。旧版 1.10.3 请在未连接时试按，配对前先返回首页。

## 自定义控制面板

- **[编辑布局](docs/USER_GUIDE.md#编辑布局)**　拖动键帽调整位置，拖右下角改变大小。横屏和竖屏可以分别排布，还能从六套主题中选择配色。
- **[组合键与顺序宏](docs/USER_GUIDE.md#组合键与顺序宏)**　把 `Ctrl + C` 放到一颗按键上，或让一次点击依次执行多个动作，分别设置按住时间和间隔。
- **[手势区](docs/USER_GUIDE.md#手势区)与[相对滑条](docs/USER_GUIDE.md#相对滑条)**　给上下左右四个方向绑定不同按键，或用滑条连续翻页、调音量。
- **[鼠标触控板](docs/USER_GUIDE.md#鼠标触控板)**　支持双指右键、滚动、长按拖拽和自定义捏合动作。
- **[模板](docs/USER_GUIDE.md#保存和使用模板)与[备份](docs/USER_GUIDE.md#导入导出与备份)**　常用布局可以存为模板。换手机前可将全部布局导出为 JSON，模板库和全局设置需另行配置。

## 常见问题

**电脑搜不到手机？** 确认已允许附近设备权限。发现窗口持续 120 秒，超时后重新点「让新电脑发现手机」。已配对的电脑可以从「选择已配对设备」直接连接。

**能连接，按键却没有预期效果？** 普通按键发往电脑当前窗口。先确认窗口焦点和软件快捷键，再到「编辑布局」选中按键，点「修改映射」。只改键面文字不会改变发送的按键。

**怎样切换布局或回到首页？** 双击画布边缘的小把手选择布局。向内滑可打开控制舱，隐藏把手后可长按右上角约 0.6 秒打开。使用系统返回可逐层关闭面板并回到首页。

如果[常见问题](docs/USER_GUIDE.md#常见问题)里没有答案，欢迎[提交 Issue](https://github.com/ZhangHaHei/KeyPad/issues)。请附上手机型号、Android 版本、KeyPad 版本、电脑系统和复现步骤。

## 致谢

感谢 [OpenAI Codex](https://openai.com/codex/) 在界面与交互优化、回归测试、文档编写和功能演示制作中提供的帮助。

[完整使用指南](docs/USER_GUIDE.md) · [本地构建与测试](docs/BUILD.md) · [版本记录](https://github.com/ZhangHaHei/KeyPad/releases)
