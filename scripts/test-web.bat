@echo off
setlocal
cd /d "%~dp0.."
if errorlevel 1 exit /b 1
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js is required to run the web input regression tests.
  exit /b 1
)
for %%f in (app\src\test\js\*.test.js) do (
  node "%%f"
  if errorlevel 1 exit /b 1
)
exit /b 0
