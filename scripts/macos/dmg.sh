#!/bin/sh
set -eu
stage="$1"
version="$2"
arch="$3"
app="$stage/volume/Pulse RN.app/Contents"
cache="$stage/swift-cache"
mkdir -p "$app/MacOS" "$app/Resources" "$stage/Pulse.iconset" "$cache"
export MACOSX_DEPLOYMENT_TARGET=12.0
sed "s/@VERSION@/$version/g" scripts/macos/Info.plist > "$app/Info.plist"
plutil -lint "$app/Info.plist"
swiftc -module-cache-path "$cache" -O scripts/macos/main.swift -o "$app/MacOS/PulseRN"
swift -module-cache-path "$cache" scripts/macos/icon.swift "$stage/Pulse.iconset"
iconutil -c icns "$stage/Pulse.iconset" -o "$app/Resources/Pulse.icns"
cp "$stage/Pulse RN/pulse-rn" "$app/MacOS/pulse-rn"
mkdir "$app/Resources/Toolkit"
for dir in agent plugins examples native docs; do
  cp -R "$stage/Pulse RN/$dir" "$app/Resources/Toolkit/"
done
for binary in PulseRN pulse-rn; do
  case "$arch" in arm64) cpu=arm64 ;; x64) cpu=x86_64 ;; *) exit 1 ;; esac
  lipo "$app/MacOS/$binary" -verify_arch "$cpu"
done
codesign --force --sign - "$app/MacOS/pulse-rn"
codesign --force --sign - "$stage/volume/Pulse RN.app"
codesign --verify --deep --strict "$stage/volume/Pulse RN.app"
ln -s /Applications "$stage/volume/Applications"
dmg="$stage/Pulse-RN-macOS-$arch.dmg"
hdiutil create -quiet -volname "Pulse RN" -fs HFS+ -srcfolder "$stage/volume" -format UDZO "$dmg"
hdiutil verify -quiet "$dmg"
echo "$dmg"
