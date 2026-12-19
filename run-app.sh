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
echo "Launching System Monitor desktop window..."
exec node launch-app.mjs
