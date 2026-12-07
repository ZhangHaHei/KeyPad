@echo off
setlocal
cd /d "%~dp0.."
if errorlevel 1 exit /b 1
call "%~dp0dev-env.bat"
if errorlevel 1 exit /b 1
if not exist "app\build\outputs\apk\debug\app-debug.apk" (
  echo APK missing. Run scripts\build.bat first.
  exit /b 1
)
"%ANDROID_HOME%\platform-tools\adb.exe" %* install -r app\build\outputs\apk\debug\app-debug.apk
if errorlevel 1 exit /b 1
"%ANDROID_HOME%\platform-tools\adb.exe" %* shell am start -n com.keypad.dev/com.keypad.MainActivity
exit /b %errorlevel%
