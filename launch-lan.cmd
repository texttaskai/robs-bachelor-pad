@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24 or later is required. Install Node.js before launching.
  pause
  exit /b 1
)
set "HOST=0.0.0.0"
set "PORT=8787"
echo.
echo  ROB'S BACHELOR PAD - TABLET MODE
echo.
echo  ONLY use this on your private, trusted home Wi-Fi.
echo  No user accounts or login exist in this prototype.
echo  Controls are SIMULATED ONLY - no live devices or cameras.
echo.
echo  Laptop: http://127.0.0.1:8787
echo  Tablet: http://YOUR-LAPTOP-LAN-IP:8787
echo.
echo  To find your laptop LAN IP: run ipconfig in another Command Prompt,
echo  then look for the IPv4 address on your active Wi-Fi connection.
echo  If Windows Firewall asks, allow Private networks only.
echo  Press Ctrl+C to stop sharing the dashboard.
echo.
node server.mjs
if errorlevel 1 (
  echo.
  echo Startup failed. Is port 8787 already in use?
  pause
)
