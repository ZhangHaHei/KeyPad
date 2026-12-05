@echo off
setlocal
cd /d "%~dp0"
call dev-env.bat
if errorlevel 1 exit /b 1
call gradlew.bat assembleDebug testDebugUnitTest lintDebug --console=plain %*
exit /b %errorlevel%
