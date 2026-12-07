@echo off
rem Local process environment only. Override KEYPAD_DEV_HOME for another machine.
if not defined KEYPAD_DEV_HOME set "KEYPAD_DEV_HOME=D:\Coding\KeyPadDev"
set "JAVA_HOME=%KEYPAD_DEV_HOME%\tools\jdk17"
set "ANDROID_HOME=%KEYPAD_DEV_HOME%\tools\android-sdk"
set "ANDROID_SDK_ROOT=%ANDROID_HOME%"
set "GRADLE_USER_HOME=%KEYPAD_DEV_HOME%\cache\gradle"
set "PATH=%JAVA_HOME%\bin;%ANDROID_HOME%\platform-tools;%PATH%"
if not exist "%JAVA_HOME%\bin\java.exe" (
  echo JDK 17 missing. Set KEYPAD_DEV_HOME to your portable toolchain directory.
  exit /b 1
)
exit /b 0
