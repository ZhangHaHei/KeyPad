# 正式版打包

默认构建及安装脚本现在使用正式版：应用名 `KeyPad`，包名 `com.keypad`，不可调试，签名来自独立发布密钥。

## 本机签名

签名文件放在当前用户的 `~/.keypad/signing/` 目录，位于 Git 仓库之外：

- `keypad-release.p12`：正式发布密钥。
- `release-signing.properties`：本机签名配置。不要提交、公开或上传到 Release。

后续升级必须继续使用同一份发布密钥。请安全备份整个签名目录，换电脑时恢复后再构建。

Gradle 默认读取上述配置文件，也可通过 `KEYPAD_SIGNING_PROPERTIES` 指定其他本机配置路径。配置需要 `storeFile`、`storeType`、`storePassword`、`keyAlias`、`keyPassword` 字段；路径使用正斜杠。密钥及密码没有写入项目源码。

## 构建与安装

```powershell
.\scripts\build.bat --offline
.\scripts\test-web.bat
.\scripts\install.bat
```

正式版输出为 `app/build/outputs/apk/release/app-release.apk`。默认构建同时执行正式版单元测试和 Lint；缺少签名配置时不会成功交付正式 APK。

需要本地调试时，在当前终端设置变体后使用相同脚本：

```powershell
$env:KEYPAD_VARIANT = 'debug'
.\scripts\build.bat --offline
.\scripts\install.bat
Remove-Item Env:KEYPAD_VARIANT
```

调试版使用独立包名，保留调试能力，不作为正式 Release 附件发布。

## 发布和迁移

正式附件使用 `KeyPad-版本号.apk` 命名，GitHub Release 不勾选预发布，并设为最新正式版本。上传 APK 和 SHA-256 校验文件前，核对版本、包名、调试标记和签名。

旧测试版与正式版是不同应用。正式版不会覆盖、删除或自动读取测试版的数据；通过旧应用导出布局，再在正式版导入。布局导出不包含独立模板库和全局设置。
