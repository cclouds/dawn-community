#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
dest="build/Dawn Community.app/Contents"
mkdir -p "$dest/MacOS" "$dest/Resources/build"
swift scripts/Icon.swift
iconutil -c icns build/AppIcon.iconset -o "$dest/Resources/AppIcon.icns"
swiftc scripts/transport.swift -o build/transport
swiftc scripts/Desktop.swift -o "$dest/MacOS/DawnCommunity"
bash scripts/rich.sh
cp build/rich.js "$dest/Resources/build/"
cp build/transport "$dest/Resources/build/"
cp *.js package.json "$dest/Resources/"
cp -R web "$dest/Resources/"
node -p 'process.execPath' |tr -d '\n' > "$dest/Resources/runtime"
if [ -d .tools/node_modules/.bin ]; then ln -sfn "$PWD/.tools" "$dest/Resources/.tools"; fi
cat >"$dest/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.dawncommunity.desktop</string>
<key>CFBundleExecutable</key><string>DawnCommunity</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundleName</key><string>Dawn Community</string>
<key>CFBundleVersion</key><string>2</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.4.0</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
codesign --force --sign - "build/Dawn Community.app"
touch "build/Dawn Community.app"
