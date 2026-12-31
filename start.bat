@echo off
title Student Registration Web App
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
  echo Python was not found in PATH. Please install Python 3 and try again.
  pause
  exit /b 1
)

netstat -ano | findstr ":8000 " | findstr "LISTENING" >nul
if not errorlevel 1 (
  echo Server is already running at http://127.0.0.1:8000
  start http://127.0.0.1:8000
  timeout /t 2 >nul
  exit /b 0
)

echo Starting Student Registration Web App...
echo Keep this window open while using the app. Press Ctrl+C to stop.
echo.

start "" http://127.0.0.1:8000
python app.py

echo.
echo Server stopped.
pause
