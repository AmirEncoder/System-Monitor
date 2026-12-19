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
echo Starting System Monitor at http://127.0.0.1:3131
node server\index.js
