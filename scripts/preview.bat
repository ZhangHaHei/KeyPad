@echo off
setlocal
cd /d "%~dp0.."
if errorlevel 1 exit /b 1
echo Open http://127.0.0.1:8080 in your browser. Ctrl+C stops the preview.
python -m http.server 8080 --bind 127.0.0.1 --directory "%~dp0..\preview"
exit /b %errorlevel%
