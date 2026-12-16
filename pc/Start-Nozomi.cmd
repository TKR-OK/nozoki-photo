@echo off
setlocal
cd /d "%~dp0"
if defined COMFY_PYTHON (
  "%COMFY_PYTHON%" "%~dp0run-studio.py" %*
  goto end
)
where py >nul 2>nul
if not errorlevel 1 (
  py -3 "%~dp0run-studio.py" %*
  goto end
)
where python >nul 2>nul
if not errorlevel 1 (
  python "%~dp0run-studio.py" %*
  goto end
)
echo Python 3 was not found. Set COMFY_PYTHON to ComfyUI Portable's python_embeded\python.exe or install Python from python.org.
:end
if errorlevel 1 pause
endlocal

