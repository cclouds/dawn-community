#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
version="$(node -p "require('./package.json').version")"
arch="${RELEASE_ARCH:-$(uname -m)}"
case "$arch" in
  arm64|aarch64) arch="arm64" ;;
  x86_64|amd64) arch="x86_64" ;;
  *)
    echo "Unsupported architecture: $arch" >&2
    exit 1
    ;;
esac

BUNDLE_NODE=1 bash scripts/build.sh

out_dir="build/release"
stage="$(mktemp -d "${TMPDIR:-/tmp}/dawn-dmg.XXXXXX")"
trap 'rm -rf "$stage"' EXIT

mkdir -p "$out_dir"
cp -R "build/Dawn Community.app" "$stage/"
ln -s /Applications "$stage/Applications"

dmg_name="Dawn-Community-${version}-macos-${arch}.dmg"
dmg_path="${out_dir}/${dmg_name}"
rm -f "$dmg_path"

for attempt in 1 2 3; do
  if hdiutil create \
    -volname "Dawn Community" \
    -srcfolder "$stage" \
    -ov \
    -format UDZO \
    "$dmg_path" >/dev/null; then
    break
  fi
  if [ "$attempt" -eq 3 ]; then
    echo "hdiutil create failed after 3 attempts" >&2
    exit 1
  fi
  rm -f "$dmg_path"
  sleep 3
done

sha="$(shasum -a 256 "$dmg_path" | awk '{print $1}')"
printf '%s  %s\n' "$sha" "$dmg_name" > "${out_dir}/SHA256SUMS-${arch}.txt"

if [ -f scripts/homebrew-cask.rb.tmpl ]; then
  arm_sha="REPLACE_WITH_ARM64_SHA256"
  intel_sha="REPLACE_WITH_X86_64_SHA256"
  if [ "$arch" = "arm64" ]; then arm_sha="$sha"; else intel_sha="$sha"; fi
  sed \
    -e "s/__VERSION__/${version}/g" \
    -e "s/__SHA256_ARM64__/${arm_sha}/g" \
    -e "s/__SHA256_X86_64__/${intel_sha}/g" \
    scripts/homebrew-cask.rb.tmpl > "${out_dir}/dawn-community.rb"
fi

echo "Created ${dmg_path}"
echo "SHA256: ${sha}"
