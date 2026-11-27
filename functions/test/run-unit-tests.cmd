@echo off
setlocal
set "PATH=%CD%\.tools\node;%PATH%"
call npm.cmd --prefix functions test
exit /b %ERRORLEVEL%