#!/usr/bin/env bash
# Joins Arduino's two macOS builds of dfu-util, dfu-suffix and dfu-prefix (https://github.com/arduino/dfu-util, the
# ones the Arduino IDE installs for its own STM32 boards) into one file per tool that runs on Apple silicon and Intel
# Macs, as the Proffieboard core's tools/macosx folder needs. Nothing is compiled: lipo puts Arduino's two builds side
# by side in one file, and each keeps Arduino's own signature.
#
# Usage: mac-dfu-universal.sh <output folder>   (on a Mac: needs curl, shasum, lipo and codesign)
set -euo pipefail

out="${1:?usage: mac-dfu-universal.sh <output folder>}"
ver=0.11-arduino6
base=https://downloads.arduino.cc/tools/dfu-util
mkdir -p "$out"
out="$(cd "$out" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"

# The SHA-256 of each archive, as Arduino's package index lists them
# (https://downloads.arduino.cc/packages/package_index.json, tool dfu-util 0.11.0-arduino6).
cat > SHA256SUMS <<EOF
25ff88faf26779bae11101d04d1b2449822f27a6c1523f5197f0a295c75ab9f7  dfu-util-$ver-darwin_arm64.tar.gz
e8d51a8ec8d3709534b6a8cceb7187a1bad3904e80048a013c2ec926843ea774  dfu-util-$ver-darwin_amd64.tar.gz
EOF
for a in arm64 amd64; do
  curl -fsSL -o "dfu-util-$ver-darwin_$a.tar.gz" "$base/dfu-util-$ver-darwin_$a.tar.gz"
done
shasum -a 256 -c SHA256SUMS
for a in arm64 amd64; do tar -xzf "dfu-util-$ver-darwin_$a.tar.gz"; done

for t in dfu-util dfu-suffix dfu-prefix; do
  test "$(lipo -archs "darwin_arm64/$t")" = arm64
  test "$(lipo -archs "darwin_amd64/$t")" = x86_64
  lipo -create "darwin_arm64/$t" "darwin_amd64/$t" -output "$out/$t"
  chmod 755 "$out/$t"
  archs="$(lipo -archs "$out/$t")"
  case " $archs " in *" arm64 "*) ;; *) echo "$t has no arm64 part: $archs" >&2; exit 1 ;; esac
  case " $archs " in *" x86_64 "*) ;; *) echo "$t has no x86_64 part: $archs" >&2; exit 1 ;; esac
  codesign --verify --strict --all-architectures "$out/$t"
  echo "$t ($archs): $("$out/$t" -V | head -1)"
  if arch -x86_64 /usr/bin/true 2>/dev/null; then
    echo "$t, Intel part: $(arch -x86_64 "$out/$t" -V | head -1)"
  fi
done

(cd "$out" && shasum -a 256 dfu-util dfu-suffix dfu-prefix > SHA256SUMS && cat SHA256SUMS)
