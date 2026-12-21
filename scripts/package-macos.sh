#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "$(uname -s)" != Darwin ]; then
  echo "Run on macOS to package the native binary." >&2
  exit 1
fi
exec node scripts/package.mjs
