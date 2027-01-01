@echo off
setlocal
set "RC=1"
py -3 -c "import sys; sys.exit(sys.version_info < (3,10))" >nul 2>nul
if not errorlevel 1 goto run_py
python -c "import sys; sys.exit(sys.version_info < (3,10))" >nul 2>nul
if not errorlevel 1 goto run_python
echo Please install Python 3.10+ from https://www.python.org/downloads/ and reopen Setup.cmd
goto finish
:run_py
py -3 -X utf8 -B "%~dp0scripts\manage.py" %*
set "RC=%errorlevel%"
goto finish
:run_python
python -X utf8 -B "%~dp0scripts\manage.py" %*
set "RC=%errorlevel%"
:finish
if "%~1"=="" pause
exit /b %RC%
