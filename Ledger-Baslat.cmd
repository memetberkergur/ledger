@echo off
setlocal
cd /d "%~dp0"
title Ledger yerel sunucu
set "LEDGER_PYTHON=python"
if exist ".venv\Scripts\python.exe" set "LEDGER_PYTHON=.venv\Scripts\python.exe"
echo Bilgisayar: http://127.0.0.1:8765
echo iPhone: Ayni agda http://BILGISAYAR-IP:8765 adresini acin.
echo Ledger calisirken bu pencereyi acik birakin.
echo.
"%LEDGER_PYTHON%" -u server.py --host 0.0.0.0 --port 8765
if errorlevel 1 pause
