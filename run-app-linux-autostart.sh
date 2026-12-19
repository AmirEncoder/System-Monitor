#!/usr/bin/env bash
# Launcher used by Linux autostart entry.
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
exec "$DIR/run-app.sh"
