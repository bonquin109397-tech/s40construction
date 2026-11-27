@echo off
setlocal
set "PATH=%CD%\.tools\node;%CD%\.tools\java\bin;%CD%\.tools\firebase\node_modules\.bin;%PATH%"
set "RESEND_API_KEY=unused-emulator-placeholder"
call firebase.cmd emulators:exec --project markkeneth-b741d --only functions,database "npm.cmd --prefix functions run test:emulator-smoke"
exit /b %ERRORLEVEL%