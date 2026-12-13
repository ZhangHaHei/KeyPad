# 从源码构建 KeyPad

[返回项目首页](../README.md) · [下载正式版 APK](https://github.com/ZhangHaHei/KeyPad/releases/latest)

本地开发建议构建 **KeyPad（调试）**。它使用独立包名 `com.keypad.dev`，可与正式版 `com.keypad` 同时安装，布局和设置各自保存。

## 准备环境

- 安装 **JDK 17**，将 `JAVA_HOME` 指向 JDK 安装目录。
- 安装 **Android SDK Platform 36** 和 **Build-Tools 35.0.0**。将 `ANDROID_HOME` 指向 SDK 根目录，也可以在仓库根目录的 `local.properties` 中填写 `sdk.dir`。
- 运行 Web 测试时还需 **Node.js**，建议使用 24 版。测试只使用内置模块，无需安装 npm 依赖。

仓库自带 Gradle Wrapper，首次构建需要联网下载 Gradle 和项目依赖。以下命令均在仓库根目录执行。

## 构建调试版

Windows PowerShell

```powershell
.\gradlew.bat :app:assembleDebug
```

macOS 或 Linux

```sh
sh ./gradlew :app:assembleDebug
```

构建成功后，将 `app/build/outputs/apk/debug/app-debug.apk` 复制到手机安装。打开应用即可离线预览布局。

## 运行测试

Windows PowerShell

```powershell
.\gradlew.bat :app:testDebugUnitTest :app:lintDebug
.\scripts\test-web.bat
```

macOS 或 Linux

```sh
sh ./gradlew :app:testDebugUnitTest :app:lintDebug
node --test app/src/test/js/*.test.js
```

Web 测试结果直接显示在终端。JVM 单元测试和 Android Lint 分别生成以下报告。

- 单元测试 `app/build/reports/tests/testDebugUnitTest/index.html`
- Android Lint `app/build/reports/lint-results-debug.html`

这些检查无需连接手机。蓝牙配对和电脑端实际输入仍需真机验证。

## 正式版签名

正式版需要本地签名配置，详见[正式版打包](Release-Build.md)。仓库中的 `scripts/build.bat` 和 `scripts/install.bat` 默认使用正式版。构建调试版时，直接使用上面的 Gradle Wrapper 命令即可。
