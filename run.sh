#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
if [ ! -d node_modules ]; then
  echo "Installing dependencies..."
  npm install
fi
if [ ! -d dist ]; then
  echo "Building frontend..."
  npm run build
fi
echo "Starting System Monitor at http://127.0.0.1:${PORT:-3131}"
exec node server/index.js
