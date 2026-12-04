@echo off
setlocal
cd /d "%~dp0vendor\Fantasy-Map-Generator"
set "WAYLORE_URL=http://127.0.0.1:8127/Fantasy-Map-Generator/waylore/"
curl.exe -fsS "%WAYLORE_URL%" >nul 2>&1
if not errorlevel 1 (
  start "" "%WAYLORE_URL%"
  exit /b
)
call npm.cmd run dev -- --host 127.0.0.1 --port 8127 --strictPort --open "%WAYLORE_URL%"
if errorlevel 1 pause
