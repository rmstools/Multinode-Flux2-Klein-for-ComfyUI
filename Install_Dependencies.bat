@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Multinode - Install dependencies

echo Multinode - Python dependencies
echo Close ComfyUI before continuing. Internet access is required for downloads.
echo Models and LoRAs are installed separately in Settings - Dependencies.
echo.

set "MULTINODE_ROOT=%~dp0"
set "MULTINODE_PYTHON="
if not exist "%MULTINODE_ROOT%requirements.txt" goto missing_requirements
if not exist "%MULTINODE_ROOT%..\..\main.py" goto missing_comfy
if not exist "%MULTINODE_ROOT%..\..\folder_paths.py" goto missing_comfy

if exist "%MULTINODE_ROOT%..\..\..\python_embeded\python.exe" set "MULTINODE_PYTHON=%MULTINODE_ROOT%..\..\..\python_embeded\python.exe"
if not defined MULTINODE_PYTHON if exist "%MULTINODE_ROOT%..\..\..\python_embedded\python.exe" set "MULTINODE_PYTHON=%MULTINODE_ROOT%..\..\..\python_embedded\python.exe"
if not defined MULTINODE_PYTHON if exist "%MULTINODE_ROOT%..\..\.venv\Scripts\python.exe" set "MULTINODE_PYTHON=%MULTINODE_ROOT%..\..\.venv\Scripts\python.exe"
if not defined MULTINODE_PYTHON if exist "%MULTINODE_ROOT%..\..\venv\Scripts\python.exe" set "MULTINODE_PYTHON=%MULTINODE_ROOT%..\..\venv\Scripts\python.exe"
if not defined MULTINODE_PYTHON goto missing_python

echo Python: "%MULTINODE_PYTHON%"
echo.
pause
"%MULTINODE_PYTHON%" -m pip --version
if errorlevel 1 goto missing_pip
"%MULTINODE_PYTHON%" "%MULTINODE_ROOT%rms_update\packages.py" --install
if errorlevel 1 goto install_failed

echo.
echo SUCCESS. Multinode dependencies are ready. You can start ComfyUI now.
echo If needed, install models and LoRAs in Settings - Dependencies.
pause
exit /b 0

:missing_requirements
echo ERROR: requirements.txt was not found beside this installer.
echo Extract the complete Multinode folder and try again.
goto failed

:missing_comfy
echo ERROR: Multinode is not inside a ComfyUI installation.
echo Place the complete folder at ComfyUI\custom_nodes\RMS_Multinode first.
goto failed

:missing_python
echo ERROR: ComfyUI Python was not found.
echo Supported: Windows Portable, or .venv / venv inside the ComfyUI folder.
echo For another layout, see the manual Python command in README.md.
echo See README.md for manual installation. System Python will not be used.
goto failed

:missing_pip
echo ERROR: pip is unavailable in this ComfyUI Python environment.
echo Repair the ComfyUI Python environment, then run this installer again.
goto failed

:install_failed
echo ERROR: Dependencies could not be installed. See the pip error above.
echo Check your connection and permissions, then try again.
goto failed

:failed
echo.
pause
exit /b 1
