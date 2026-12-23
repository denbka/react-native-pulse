#!/bin/sh
set -eu
# Cross-build on macOS with rustup target add aarch64-apple-darwin, then
# CARGO_BUILD_TARGET=aarch64-apple-darwin sh scripts/package-macos.sh
cd "$(dirname "$0")/.."
if [ "$(uname -s)" != Darwin ]; then
  echo "Run on macOS to package the native binary." >&2
  exit 1
fi
exec node scripts/package.mjs
