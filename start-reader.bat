@echo off
title ReadFlow English Reader
echo.
echo ============================================
echo   Starting ReadFlow English Reader...
echo   URL: http://127.0.0.1:8787
echo   Keep this window open while reading.
echo ============================================
echo.
set "SCRIPT=%USERPROFILE%\.gemini\antigravity\scratch\english-reader\server.ps1"
if exist "%~dp0server.ps1" set "SCRIPT=%~dp0server.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%"
pause
