@echo off
setlocal
cd /d "%~dp0.."
if errorlevel 1 exit /b 1
call "%~dp0dev-env.bat"
if errorlevel 1 exit /b 1
call "%~dp0..\gradlew.bat" assembleDebug testDebugUnitTest lintDebug --console=plain %*
exit /b %errorlevel%
