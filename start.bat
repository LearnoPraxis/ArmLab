@echo off
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
    py -3 server.py %*
) else (
    python server.py %*
)
if errorlevel 1 (
    echo Install Python 3.10 or newer and try again.
    pause
)
