#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "$(uname -s)" != Darwin ]; then
  echo "Run on macOS to package the native binary." >&2
  exit 1
fi
cargo build --locked --release
out="$PWD/dist"
arch="$(uname -m)"
mkdir -p "$out"
stage="$(mktemp -d "$PWD/target/macos.XXXXXX")"
pkg="$stage/Pulse RN"
mkdir -p "$pkg"
cp target/release/pulse-rn "$pkg/"
cp scripts/Pulse.command "$pkg/"
cp -R agent examples docs native plugins ci src tests ui .github "$pkg/"
cp Cargo.toml Cargo.lock package.json package-lock.json "$pkg/"
mkdir -p "$pkg/scripts"
cp scripts/* "$pkg/scripts/"
cp README.md "$pkg/DEVELOPMENT.md"
sed -E "s@\\]\\(([a-z]+.md)\\)@](docs/\\1)@g" docs/portable.md > "$pkg/README.md"
cd "$stage"
zip -q -X -r "Pulse-RN-macOS-$arch.zip" "Pulse RN"
mv "Pulse-RN-macOS-$arch.zip" "$out/"
echo "$out/Pulse-RN-macOS-$arch.zip"
