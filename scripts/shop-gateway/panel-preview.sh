#!/bin/bash
# Run after compiling kiji-panel.yaml. Requires WASI SDK, Ninja and CMake.
set -euo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd)
cd "$repo/services/shop-gateway/esphome"
build=${1:-"$PWD/.esphome/build/kiji-panel"}
libs="$build/managed_components"
host="$repo/output/guition/preview"
scripts="$repo/scripts/shop-gateway"
bash "$scripts/panel-lvgl.sh" "$build" "$host"
cmake -G Ninja -S "$libs/lvgl__lvgl" -B "$host/build" \
  -DCMAKE_TOOLCHAIN_FILE="$WASI_SDK_PATH/share/cmake/wasi-sdk.cmake" \
  -DCMAKE_BUILD_TYPE=MinSizeRel -DCMAKE_C_FLAGS="-ffunction-sections -fdata-sections" \
  -DLV_BUILD_CONF_PATH="$host/lv_conf.h" -DCONFIG_LV_BUILD_DEMOS=OFF -DCONFIG_LV_BUILD_EXAMPLES=OFF
cmake --build "$host/build" --target lvgl -j 6
"$WASI_SDK_PATH/bin/clang++" -std=c++20 -Oz -fno-exceptions -mexec-model=reactor \
  -I"$host" -DLV_KCONFIG_IGNORE -I. -I"$libs/lvgl__lvgl" -I"$libs/bblanchon__arduinojson/src" \
  "$scripts/panel-preview.cpp" "$host/build/liblvgl.a" -Wl,--strip-all -Wl,-z,stack-size=262144 \
  -o "$repo/areas/devices/guition.wasm"
asset="$repo/areas/devices/guition.wasm"
chmod 644 "$asset"
# Keep the font and library notices with the distributed binary.
python3 - "$asset" BIZ-UDGothic-OFL.txt "$libs/lvgl__lvgl/LICENCE.txt" "$libs/bblanchon__arduinojson/LICENSE.txt" <<'PY'
import sys
from pathlib import Path
section = b"\x08licenses" + b"\n".join(Path(file).read_bytes() for file in sys.argv[2:])
size = len(section)
with open(sys.argv[1], "ab") as wasm:
    wasm.write(b"\0")
    while size >= 128:
        wasm.write(bytes([128 | (size & 127)]))
        size >>= 7
    wasm.write(bytes([size]) + section)
PY
