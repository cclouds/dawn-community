#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
dest="build/Dawn Community.app/Contents"
mkdir -p "$dest/MacOS" "$dest/Resources/build"
swift scripts/Icon.swift
iconutil -c icns build/AppIcon.iconset -o "$dest/Resources/AppIcon.icns"
swiftc scripts/transport.swift -o build/transport
swiftc scripts/Desktop.swift -o "$dest/MacOS/DawnCommunity"
bash scripts/keychain.sh
cp build/keychain "$dest/Resources/build/"
bash scripts/rich.sh
cp build/rich.js "$dest/Resources/build/"
mkdir -p "$dest/Resources/Licenses"
for pkg in markdown-it highlight.js entities linkify-it mdurl punycode.js uc.micro; do
  cp node_modules/"$pkg"/LICENSE* "$dest/Resources/Licenses/$pkg.txt"
done
cp build/transport "$dest/Resources/build/"
cp *.js package.json "$dest/Resources/"
cp -R web "$dest/Resources/"
node -p 'process.execPath' |tr -d '\n' > "$dest/Resources/runtime"
if [ -L "$dest/Resources/.tools" ]; then unlink "$dest/Resources/.tools"; fi
printf '%s' "$PWD/.tools/node_modules/.bin" > "$dest/Resources/tool-path"
cat >"$dest/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.dawncommunity.desktop</string>
<key>CFBundleExecutable</key><string>DawnCommunity</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundleName</key><string>Dawn Community</string>
<key>CFBundleVersion</key><string>12</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.12.0</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
codesign --force --sign - "build/Dawn Community.app"
codesign --verify --deep --strict "build/Dawn Community.app"
touch "build/Dawn Community.app"
node test/bundle.js
