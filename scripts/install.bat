@echo off
setlocal
cd /d "%~dp0.."
if errorlevel 1 exit /b 1
call "%~dp0dev-env.bat"
if errorlevel 1 exit /b 1
set "KEYPAD_APK=app\build\outputs\apk\release\app-release.apk"
set "KEYPAD_PACKAGE=com.keypad"
if /i "%KEYPAD_VARIANT%"=="debug" (
  set "KEYPAD_APK=app\build\outputs\apk\debug\app-debug.apk"
  set "KEYPAD_PACKAGE=com.keypad.dev"
)
if not exist "%KEYPAD_APK%" (
  echo APK missing. Run scripts\build.bat first.
  exit /b 1
)
"%ANDROID_HOME%\platform-tools\adb.exe" %* install -r "%KEYPAD_APK%"
if errorlevel 1 exit /b 1
"%ANDROID_HOME%\platform-tools\adb.exe" %* shell am start -n %KEYPAD_PACKAGE%/com.keypad.MainActivity
exit /b %errorlevel%
