#!/bin/bash
# Run after esphome compile kiji-panel.yaml. Requires CMake, Ninja and libpng.
set -euo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd)
out="$repo/output/guition/shift"
cd "$repo/services/shop-gateway/esphome"
build=${1:-"$PWD/.esphome/build/kiji-panel"}
libs="$build/managed_components"
host="$out/host"
bash "$repo/scripts/shop-gateway/panel-lvgl.sh" "$build" "$host"
cmake -G Ninja -S "$libs/lvgl__lvgl" -B "$host/build" \
  -DLV_BUILD_CONF_PATH="$host/lv_conf.h" -DCONFIG_LV_BUILD_DEMOS=OFF -DCONFIG_LV_BUILD_EXAMPLES=OFF
cmake --build "$host/build" --target lvgl -j 6
clang++ -std=c++20 -I"$host" -DLV_KCONFIG_IGNORE -I. -I"$libs/lvgl__lvgl" \
  -I"$libs/bblanchon__arduinojson/src" -I/opt/homebrew/include "$repo/scripts/shop-gateway/panel-shift.cpp" \
  "$host/build/liblvgl.a" -L/opt/homebrew/lib -lpng -o "$host/render"
cd "$out"
"$host/render" "$repo/scripts/shop-gateway/bench-panel.json"
