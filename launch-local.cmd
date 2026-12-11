@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24 or later is required. Install Node.js before launching.
  pause
  exit /b 1
)
set "HOST=127.0.0.1"
set "PORT=8787"
echo.
echo  ROB'S BACHELOR PAD - SHADY LAKE
echo  Private local dashboard: http://127.0.0.1:8787
echo  Controls are simulated only. Press Ctrl+C to stop.
echo.
start "" "http://127.0.0.1:8787"
node server.mjs
if errorlevel 1 (
  echo.
  echo Startup failed. Is port 8787 already in use?
  pause
)
