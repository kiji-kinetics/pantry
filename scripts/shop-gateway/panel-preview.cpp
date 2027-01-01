// Preview a single release with the same LVGL objects as the ESP32.
#include "panel-host-font.h"

namespace {
alignas(4) uint16_t frame[kiji::SIDE * kiji::SIDE];
std::string description;

void flush(lv_display_t *display, const lv_area_t *, uint8_t *) {
  lv_display_flush_ready(display);
}
}  // namespace

extern "C" {
__attribute__((export_name("init"))) void init() {
  lv_init();
  install_japanese_font();
  auto *display = lv_display_create(kiji::SIDE, kiji::SIDE);
  lv_display_set_color_format(display, LV_COLOR_FORMAT_RGB565);
  lv_display_set_buffers(display, frame, nullptr, sizeof(frame), LV_DISPLAY_RENDER_MODE_FULL);
  lv_display_set_flush_cb(display, flush);
}

__attribute__((export_name("input"))) void *input(size_t bytes) { return malloc(bytes); }

__attribute__((export_name("render"))) const uint16_t *render(char *json, size_t size, double now) {
  ArduinoJson::JsonDocument feed;
  auto error = deserializeJson(feed, static_cast<const char *>(json), size);
  free(json);
  if (error) return nullptr;
  kiji::Display ui;
  ui.start();
  if (!ui.show(feed.as<ArduinoJson::JsonObjectConst>(), int64_t(now))) return nullptr;
  lv_refr_now(lv_display_get_default());
  description.clear();
  for (const auto &tile : ui.tiles()) {
    description += tile.title + " " + lv_label_get_text(tile.value) + " ";
    if (tile.badge && !lv_obj_is_hidden(tile.badge))
      description += std::string(lv_label_get_text(tile.badge)) + " ";
    description += tile.reference + "\n";
  }
  return frame;
}

__attribute__((export_name("labels"))) const char *labels() { return description.c_str(); }
}
