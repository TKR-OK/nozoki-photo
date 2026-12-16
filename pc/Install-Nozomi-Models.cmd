@echo off
setlocal
chcp 65001 >nul
set PYTHONUTF8=1
cd /d "%~dp0"
if defined COMFY_PYTHON (
  "%COMFY_PYTHON%" "%~dp0install-models.py" %*
  goto end
)
where py >nul 2>nul
if not errorlevel 1 (
  py -3 "%~dp0install-models.py" %*
  goto end
)
where python >nul 2>nul
if not errorlevel 1 (
  python "%~dp0install-models.py" %*
  goto end
)
echo Python 3 was not found. Set COMFY_PYTHON to ComfyUI Portable's python_embeded\python.exe or install Python from python.org.
exit /b 1
:end
set NOZOMI_EXIT=%ERRORLEVEL%
pause
exit /b %NOZOMI_EXIT%

