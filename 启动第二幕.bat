@echo off
setlocal
title Renjian Yanhuo - Act 2
cd /d "%~dp0"

if not defined PORT set "PORT=8123"
set "URL=http://127.0.0.1:%PORT%/act2-runtime/"

netstat -an | findstr ":%PORT% " | findstr "LISTENING" >nul
if not errorlevel 1 goto :already

echo.
echo   Act 2 runtime
echo   --------------------------------------------------
echo   URL : %URL%
echo.
echo   First load is ~21 MB of point cloud, wait 2-5 s.
echo   Close this window to stop the server.
echo   --------------------------------------------------
echo.

if /i "%~1"=="-nobrowser" goto :serve
start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process '%URL%'"

:serve
python -m http.server %PORT% --bind 127.0.0.1
if errorlevel 1 goto :failed
exit /b

:already
echo [i] Port %PORT% is already serving - opening the page.
if /i "%~1"=="-nobrowser" exit /b
start "" "%URL%"
timeout /t 3 >nul
exit /b

:failed
echo.
echo [!] Server did not start. Is python on PATH?  Try:  python --version
pause
exit /b
