set -eu
mkdir -p build
if [ ! -x build/keychain ] || [ scripts/keychain.swift -nt build/keychain ]; then
  swiftc scripts/keychain.swift -o build/keychain
fi
