@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies...
  call npm install
)
if not exist dist (
  echo Building frontend...
  call npm run build
)
echo Launching System Monitor desktop window...
node launch-app.mjs
