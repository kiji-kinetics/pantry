#!/bin/bash
# Both simulators use ESPHome's LVGL configuration. Their frame buffers are
# native RGB565, without the byte swap used by the panel's display bus.
set -euo pipefail
build=$1
host=$2
mkdir -p "$host"
sed -e 's/LV_STDLIB_CUSTOM/LV_STDLIB_CLIB/' \
    -e 's/LV_COLOR_FORMAT_RGB565_SWAPPED/LV_COLOR_FORMAT_RGB565/' \
    -e '1a\
#define LV_CONF_H 1
' "$build/src/lv_conf.h"  > "$host/lv_conf.tmp"
if ! cmp -s "$host/lv_conf.tmp" "$host/lv_conf.h"; then
  mv "$host/lv_conf.tmp" "$host/lv_conf.h"
else
  rm "$host/lv_conf.tmp"
fi
python3 "$(dirname "$0")/panel-font.py" "$build/src/main.cpp" > "$host/panel-font.h"
