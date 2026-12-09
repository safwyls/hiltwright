#!/usr/bin/env bash
# Builds the dfu-util that the Mac app ships, so that installing firmware on a Mac needs no Rosetta.
#
# The board support's own macOS dfu-util is built for Intel only: on Apple silicon it runs under Rosetta, and macOS
# warns about it (and it does not run at all on a Mac without Rosetta). This builds the same version, dfu-util 0.9,
# from its source for both Apple silicon and Intel (one universal file), with libusb linked in, so it needs nothing
# outside macOS. The app uses it in place of the board support's (toolchain.ts, findDfuUtil).
#
# Run on a Mac with the Xcode command-line tools, from anywhere: bash apps/desktop/scripts/mac-dfu-util.sh
# Writes apps/desktop/resources/mac/bin/dfu-util, and in resources/mac/source the two source archives it was built from
# and this script, which ship beside it (dfu-util is GPL-2.0-or-later, libusb LGPL-2.1-or-later). Both downloads are
# checked against the SHA-256 pinned here before anything is built from them.
set -euo pipefail

DFU_UTIL_VERSION=0.9
DFU_UTIL_URL="https://dfu-util.sourceforge.net/releases/dfu-util-$DFU_UTIL_VERSION.tar.gz"
DFU_UTIL_SHA256=36428c6a6cb3088cad5a3592933385253da5f29f2effa61518ee5991ea38f833
LIBUSB_VERSION=1.0.29
LIBUSB_URL="https://github.com/libusb/libusb/releases/download/v$LIBUSB_VERSION/libusb-$LIBUSB_VERSION.tar.bz2"
LIBUSB_SHA256=5977fc950f8d1395ccea9bd48c06b3f808fd3c2c961b44b0c2e6e29fc3a70a85
# The first macOS on Apple silicon. The app itself asks for macOS 13; the board support's tools reach older Macs too.
export MACOSX_DEPLOYMENT_TARGET=11.0

[ "$(uname -s)" = Darwin ] || { echo "mac-dfu-util.sh builds for macOS and runs only on a Mac." >&2; exit 1; }

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
out="$(dirname "$here")/resources/mac"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
jobs="$(sysctl -n hw.ncpu)"

fetch() { # url file sha256
  curl -fsSL --retry 3 -o "$work/$2" "$1"
  echo "$3  $work/$2" | shasum -a 256 -c - > /dev/null || { echo "$2 is not the file this script pins (SHA-256 $3)." >&2; exit 1; }
  echo "downloaded $2, SHA-256 checked"
}
fetch "$LIBUSB_URL" "libusb-$LIBUSB_VERSION.tar.bz2" "$LIBUSB_SHA256"
fetch "$DFU_UTIL_URL" "dfu-util-$DFU_UTIL_VERSION.tar.gz" "$DFU_UTIL_SHA256"

# One build per architecture, joined with lipo at the end: macOS's ar cannot put universal objects in a static library.
# Each is configured as a cross build (--host), so configure never has to run an Intel program on an Apple silicon Mac.
for arch in arm64 x86_64; do
  host="$([ "$arch" = arm64 ] && echo aarch64-apple-darwin || echo x86_64-apple-darwin)"
  dir="$work/$arch"
  mkdir -p "$dir"
  tar -xjf "$work/libusb-$LIBUSB_VERSION.tar.bz2" -C "$dir"
  tar -xzf "$work/dfu-util-$DFU_UTIL_VERSION.tar.gz" -C "$dir"

  echo "building libusb $LIBUSB_VERSION for $arch"
  (cd "$dir/libusb-$LIBUSB_VERSION" \
    && ./configure --host="$host" --prefix="$dir/usb" --disable-shared --enable-static CC="cc -arch $arch" > "$dir/libusb-configure.log" \
    && make -j"$jobs" install > "$dir/libusb-make.log") \
    || { tail -40 "$dir"/libusb-*.log >&2; exit 1; }

  # libusb named by path, with the system libraries it uses on macOS (its configure.ac), so the link is static and
  # pkg-config is not needed. memcmp works on macOS: said here, since a cross build cannot try it.
  echo "building dfu-util $DFU_UTIL_VERSION for $arch"
  (cd "$dir/dfu-util-$DFU_UTIL_VERSION" \
    && ./configure --host="$host" CC="cc -arch $arch" ac_cv_func_memcmp_working=yes \
      USB_CFLAGS="-I$dir/usb/include/libusb-1.0" \
      USB_LIBS="$dir/usb/lib/libusb-1.0.a -lobjc -Wl,-framework,IOKit -Wl,-framework,CoreFoundation -Wl,-framework,Security" \
      > "$dir/dfu-util-configure.log" \
    && make -j"$jobs" > "$dir/dfu-util-make.log") \
    || { tail -40 "$dir"/dfu-util-*.log >&2; exit 1; }
  lipo -archs "$dir/dfu-util-$DFU_UTIL_VERSION/src/dfu-util" | grep -qx "$arch" || { echo "the $arch build is not $arch" >&2; exit 1; }
done

# Join the two builds of one tool into a universal file in $2, signed ad hoc, and check it: both architectures,
# nothing linked from outside macOS, and it runs and is the pinned version.
universal() { # tool dir
  local tool="$1" dest="$2/$1" archs
  lipo -create -output "$dest" "$work/arm64/dfu-util-$DFU_UTIL_VERSION/src/$tool" "$work/x86_64/dfu-util-$DFU_UTIL_VERSION/src/$tool"
  codesign --force --sign - "$dest"
  archs="$(lipo -archs "$dest")"
  case " $archs " in *" arm64 "*) ;; *) echo "$tool has no Apple silicon part: $archs" >&2; exit 1 ;; esac
  case " $archs " in *" x86_64 "*) ;; *) echo "$tool has no Intel part: $archs" >&2; exit 1 ;; esac
  # The libraries are the indented lines; a universal file also gets a header line per architecture.
  if otool -L "$dest" | grep -E '^\s' | grep -v -E '^\s*(/usr/lib/|/System/Library/)'; then
    echo "$tool links a library that is not part of macOS (above)." >&2; exit 1
  fi
  "$dest" -V | head -1 | grep -q "$DFU_UTIL_VERSION" || { echo "$tool does not run, or is not $DFU_UTIL_VERSION." >&2; exit 1; }
  echo "built $dest ($archs)"
}

rm -rf "$out"
mkdir -p "$out/bin" "$out/source"
universal dfu-util "$out/bin"

cp "$work/dfu-util-$DFU_UTIL_VERSION.tar.gz" "$work/libusb-$LIBUSB_VERSION.tar.bz2" "$out/source/"
cp "$here/mac-dfu-util.sh" "$out/source/"
cat > "$out/source/README.txt" <<EOF
The dfu-util in this app (Contents/Resources/mac/bin/dfu-util) was built from these files by mac-dfu-util.sh:
dfu-util $DFU_UTIL_VERSION (GPL-2.0-or-later, https://dfu-util.sourceforge.net) with libusb $LIBUSB_VERSION
(LGPL-2.1-or-later, https://libusb.info) linked in, for Apple silicon and Intel Macs.
EOF

# DFU_TOOLS_OUT: also put all three of dfu-util's programs there (dfu-util, dfu-suffix, dfu-prefix), as the
# Proffieboard board support's tools/macosx folder has them, with the sources and this script. The app ships only
# dfu-util; the set is for offering to the board support itself.
if [ -n "${DFU_TOOLS_OUT:-}" ]; then
  rm -rf "$DFU_TOOLS_OUT"
  mkdir -p "$DFU_TOOLS_OUT/macosx" "$DFU_TOOLS_OUT/source"
  for tool in dfu-util dfu-suffix dfu-prefix; do universal "$tool" "$DFU_TOOLS_OUT/macosx"; done
  cp "$out/source/"* "$DFU_TOOLS_OUT/source/"
  (cd "$DFU_TOOLS_OUT" && shasum -a 256 macosx/* source/*.tar.* > SHA256SUMS && cat SHA256SUMS)
fi
