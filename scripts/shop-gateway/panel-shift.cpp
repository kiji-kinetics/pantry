#include <png.h>

#include <cassert>
#include <cstdio>
#include <fstream>
#include <sstream>

#include "panel_runtime.h"
#include "panel-host-font.h"

static uint8_t buffer[480 * 480 * 2];
static uint8_t rgb[480 * 480 * 3];
static void flush(lv_display_t *display, const lv_area_t *area, uint8_t *data) {
  for (int y = area->y1; y <= area->y2; y++) {
    for (int x = area->x1; x <= area->x2; x++) {
      auto *out = &rgb[(480 * y + x) * 3];
      uint16_t c = uint16_t(data[0]) | uint16_t(data[1]) << 8;
      out[0] = ((c >> 11) & 31) * 255 / 31;
      out[1] = ((c >> 5) & 63) * 255 / 63;
      out[2] = (c & 31) * 255 / 31;
      data += 2;
    }
  }
  lv_display_flush_ready(display);
}
void screenshot(const char *path) {
  lv_refr_now(lv_display_get_default());
  png_image image{};
  image.version = PNG_IMAGE_VERSION;
  image.width = image.height = 480;
  image.format = PNG_FORMAT_RGB;
  assert(png_image_write_to_file(&image, path, 0, rgb, 0, nullptr));
}
// Send pointer samples through LVGL so hit testing, disabled controls and
// overlapping objects behave as they would on the touchscreen.
static lv_indev_data_t pointer{};
static unsigned pointer_gestures = 0;
static void read_pointer(lv_indev_t *, lv_indev_data_t *data) { *data = pointer; }

static lv_indev_t *create_touch() {
  auto *touch = lv_indev_create();
  lv_indev_set_type(touch, LV_INDEV_TYPE_POINTER);
  lv_indev_set_read_cb(touch, read_pointer);
  return touch;
}

static void unexpected_reset(lv_event_t *) { assert(false && "Reset was not confirmed"); }

static void tap(lv_indev_t *touch, int x, int y, uint32_t hold_ms = 0) {
  lv_refr_now(lv_display_get_default());
  ++pointer_gestures;
  pointer.point = {x, y};
  pointer.state = LV_INDEV_STATE_PRESSED;
  lv_indev_read(touch);
  if (hold_ms) {
    lv_tick_inc(hold_ms);
    lv_indev_read(touch);
  }
  pointer.state = LV_INDEV_STATE_RELEASED;
  lv_indev_read(touch);
}
static std::string visible(const kiji::Tile &tile) { return lv_label_get_text(tile.value); }

static void replay_gateway(kiji::Display &ui, ArduinoJson::JsonObjectConst replay) {
  const auto layout = replay["layout"].as<ArduinoJson::JsonObjectConst>();
  const std::string id = layout["panelId"];
  assert(ui.show(layout, 0, true));
  auto &humidity = ui.tiles().at(0);
  auto &timer = ui.tiles().at(1);
  assert(humidity.unit == "%" && timer.duration);
  auto *touch = create_touch();
  tap(touch, 406, 436);  // Start on the timer's action label.
  assert(timer.running);
  const struct { const char *name; const char *expected; } steps[] = {
      {"humidityOnly", "63.0 %"}, {"silentSensor", "stale"}, {"limitExceeded", "fault"},
      {"recovered", "64.0 %"}, {"mqttWill", "offline"}, {"restartBeforeSample", "missing"},
      {"outage", "67.0 %"}};
  for (const auto &step : steps) {
    const auto check = replay["checks"][step.name];
    const int64_t epoch = check["at"];
    const auto reply = check["reply"].as<ArduinoJson::JsonObjectConst>();
    const auto previous = timer.remaining;
    lv_tick_inc(5000);
    ui.tick(lv_tick_get(), epoch);
    assert(kiji::apply_local(ui, reply, id, epoch, true));
    assert(visible(humidity) == step.expected);
    assert(timer.running && timer.remaining == previous - 5000);
    screenshot((std::string(step.name) + ".png").c_str());
  }
}

// Only the two flash writes are simulated. The normal display, timer,
// checkpoint and release decisions run unchanged.
struct TrialFlash {
  ArduinoJson::JsonDocument layout, timers;
  enum class Failure { None, Layout, Timers } failure = Failure::None;
  unsigned timer_attempts = 0;

  bool write_checkpoint(const char *key, const ArduinoJson::JsonDocument &doc) {
    if (std::string(key) == "layout") {
      if (failure == Failure::Layout) return false;
      layout = doc;
    } else {
      ++timer_attempts;
      if (failure == Failure::Timers) return false;
      timers = doc;
    }
    return true;
  }
};

static void storage_trial(kiji::Display &ui, lv_indev_t *touch, ArduinoJson::JsonDocument feed,
                          int64_t now) {
  using namespace ArduinoJson;
  TrialFlash flash;
  kiji::Checkpoints saved;
  const auto rest = 2, proof = 3;
  ui.message("Restart", "Checking storage");
  assert(ui.show(feed.as<JsonObjectConst>(), now / 1000));
  tap(touch, 240, 268);
  tap(touch, 112, 404);

  flash.failure = TrialFlash::Failure::Layout;
  assert(!saved.accept(ui, flash, feed, false, lv_tick_get(), now));
  assert(!saved.ready(ui) && flash.timer_attempts == 0);
  flash.failure = TrialFlash::Failure::Timers;
  assert(!saved.accept(ui, flash, feed, false, lv_tick_get(), now));
  assert(!saved.ready(ui) && flash.layout["facts"].isNull());
  screenshot("timer-write-failed.png");
  flash.failure = TrialFlash::Failure::None;
  for (int second = 1; second <= 15; ++second) {
    lv_tick_inc(1000);
    now += 1000;
    ui.tick(lv_tick_get(), now / 1000);
    saved.sync(ui, flash, lv_tick_get(), now);
    assert(saved.ready(ui) == (second == 15));
  }
  assert(flash.timer_attempts == 2);
  assert(visible(ui.tiles()[rest]) == "11:45");
  screenshot("timer-write-recovered.png");

  // A partially damaged checkpoint must not discard the other timer.
  flash.timers["timers"][0].remove("end");
  ui.message("Restart", "Waiting for clock");
  assert(ui.show(flash.layout.as<JsonObjectConst>(), 0, true));
  kiji::wait_for_clock(ui);
  saved = {};
  saved.restore(ui, flash.timers.as<JsonObjectConst>(), now + 5000, lv_tick_get());
  assert(!saved.ready(ui));
  assert(visible(ui.tiles()[rest]) == "--:--" && !ui.tiles()[rest].running);
  assert(visible(ui.tiles()[proof]) == "44:40" && ui.tiles()[proof].running);
  screenshot("timer-review.png");
  tap(touch, 240, 268);
  assert(!ui.tiles()[rest].running && visible(ui.tiles()[rest]) == "12:00");
  saved.sync(ui, flash, lv_tick_get(), now + 5000);
  assert(saved.ready(ui));
  screenshot("timer-reset.png");

  // Cut power between the next layout and timer records.
  auto next = flash.layout;
  next["revision"] = ui.revision() + 1;
  assert(ui.show(next.as<JsonObjectConst>(), 0, true));
  flash.failure = TrialFlash::Failure::Timers;
  assert(!saved.accept(ui, flash, next, false, lv_tick_get(), now + 5000));
  ui.message("Restart", "Waiting for clock");
  assert(ui.show(flash.layout.as<JsonObjectConst>(), 0, true));
  saved = {};
  saved.restore(ui, flash.timers.as<JsonObjectConst>(), now + 6000, lv_tick_get());
  assert(!saved.ready(ui));
  assert(visible(ui.tiles()[rest]) == "--:--" && visible(ui.tiles()[proof]) == "--:--");
  flash.failure = TrialFlash::Failure::None;
  assert(!saved.accept(ui, flash, next, false, lv_tick_get(), now + 6000));
  tap(touch, 240, 268);
  saved.sync(ui, flash, lv_tick_get(), now + 6000);
  assert(!saved.ready(ui));
  tap(touch, 112, 404);
  saved.sync(ui, flash, lv_tick_get(), now + 6000);
  assert(saved.ready(ui));
}

// Run the real LVGL renderer and its timer and LAN handlers. Advance simulated
// time in 5 s steps. This is not a hardware soak or a measurement of wall time.
int main(int argc, char **argv) {
  assert(argc >= 2);
  lv_init();
  install_japanese_font();
  auto *display = lv_display_create(480, 480);
  lv_display_set_color_format(display, LV_COLOR_FORMAT_RGB565);
  lv_display_set_buffers(display, buffer, nullptr, sizeof(buffer), LV_DISPLAY_RENDER_MODE_FULL);
  lv_display_set_flush_cb(display, flush);
  kiji::Display ui;
  ui.start();
  using namespace ArduinoJson;
  constexpr int64_t start = 1800000000;
  // Replay the full feed sequence on one screen so an earlier alert, marker
  // or stale value left on the display will fail the pixel comparison.
  JsonDocument feed;
  const int feeds = argc == 2 ? 1 : argc - 2;
  for (int i = 1; i <= feeds; ++i) {
    std::ifstream input(argv[i]);
    std::stringstream json;
    json << input.rdbuf();
    assert(!deserializeJson(feed, json.str()));
    if (argc > 2) {
      assert(ui.show(feed.as<JsonObjectConst>(), start));
      lv_refr_now(display);
    }
  }
  if (argc > 2) {
    screenshot(argv[argc - 1]);
    return 0;
  }
  if (feed["checks"].is<JsonObjectConst>()) {
    replay_gateway(ui, feed.as<JsonObjectConst>());
    return 0;
  }
  ui.message("Q7PV3K", "Devices > Touchscreen designer\nTouchscreens > Pair touchscreen");
  ui.status("Pairing");
  screenshot("pair.png");

  const std::string id = feed["panelId"].as<std::string>();
  const auto room = 0, humidity = 1, rest = 2, proof = 3, appliance = 4;
  for (auto i : {room, humidity}) feed["facts"][i]["points"][0]["at"] = start * 1000;
  assert(ui.show(feed.as<JsonObjectConst>(), start));
  auto *touch = create_touch();
  kiji::install_reset<unexpected_reset>();
  tap(touch, 240, 24, 1000);
  assert(lv_obj_get_child_count(lv_layer_top()) == 2);
  screenshot("reset-prompt.png");
  tap(touch, 124, 303);  // Cancel, directly over the rest timer.
  lv_timer_handler();
  assert(lv_obj_get_child_count(lv_layer_top()) == 1);
  assert(ui.revision() == 1 && !ui.tiles()[rest].running);
  screenshot("cancelled.png");
  tap(touch, 240, 336);  // Gap between timers.
  assert(!ui.tiles()[rest].running && !ui.tiles()[proof].running);
  tap(touch, 240, 268);
  assert(ui.tiles()[rest].running && !ui.tiles()[proof].running);
  tap(touch, 112, 404);
  assert(ui.tiles()[proof].running);
  screenshot("start.png");
  JsonDocument local;
  local["panelId"] = id;
  local["revision"] = 1;
  auto facts = local["facts"].to<JsonArray>();
  facts.set(feed["facts"]);
  for (auto i : {rest, proof, appliance}) facts[i] = nullptr;
  unsigned updates = 0;
  for (int second = 5; second <= 8 * 3600; second += 5) {
    lv_tick_inc(5000);
    const auto epoch = start + second;
    if (second == 3840) {
      // The final sample before the gap arrived at second 3540.
      ui.tick(lv_tick_get(), epoch - 1);
      assert(visible(ui.tiles()[room]) == "22.9 °C");
    }
    ui.tick(lv_tick_get(), epoch);
    // No network reports for five minutes to expose stale data.
    if (second >= 3600 && second < 3960) {
      if (second == 3840) {
        assert(visible(ui.tiles()[room]) == "Stale");
        screenshot("stale.png");
      }
      continue;
    }
    if (second % 60 == 0) {
      facts[room]["points"][0]["at"] = epoch * 1000;
      facts[room]["points"][0]["value"] = 22.0 + (second / 60 % 25) * 0.1;
      facts[humidity]["points"][0]["at"] = epoch * 1000;
      ++updates;
    }
    assert(kiji::apply_local(ui, local.as<JsonObjectConst>(), id, epoch, true));
    if (second == 120) {
      tap(touch, 240, 268);
      JsonDocument saved;
      kiji::checkpoint_timers(ui, saved, epoch * 1000);
      auto savedLayout = feed;
      savedLayout.remove("facts");
      ui.message("Restart", "Waiting for clock");
      assert(ui.show(savedLayout.as<JsonObjectConst>(), 0, true));
      assert(visible(ui.tiles()[room]) == "Offline");
      kiji::wait_for_clock(ui);
      tap(touch, 240, 268);
      assert(visible(ui.tiles()[rest]) == "--:--" && !ui.tiles()[rest].running);
      screenshot("waiting-for-clock.png");
      auto previous = saved;
      previous["revision"] = 0;
      assert(!kiji::restore_timers(ui, previous.as<JsonObjectConst>(), epoch * 1000, lv_tick_get()));
      assert(visible(ui.tiles()[rest]) == "--:--");
      assert(kiji::restore_timers(ui, saved.as<JsonObjectConst>(), epoch * 1000 + 5000,
                                  lv_tick_get()));
      assert(visible(ui.tiles()[rest]) == "10:00");
      kiji::enable_timers(ui, lv_tick_get());
      assert(visible(ui.tiles()[proof]) == "42:55");
      screenshot("restart.png");
    }
    if (second == 180) {
      assert(visible(ui.tiles()[rest]) == "10:00");
      assert(visible(ui.tiles()[proof]) == "41:55");
      assert(visible(ui.tiles()[room]) == "22.3 °C");
      assert(visible(ui.tiles()[appliance]) == "Offline");
      screenshot("local.png");
      tap(touch, 240, 268);
    }
    if (second == 900) {
      assert(visible(ui.tiles()[rest]) == "00:00");
      tap(touch, 240, 268);
      assert(visible(ui.tiles()[rest]) == "12:00" && !ui.tiles()[rest].running);
      local["revision"] = 2;
      assert(!kiji::apply_local(ui, local.as<JsonObjectConst>(), id, epoch, true));
      local["revision"] = 1;
      auto bad = feed;
      bad["revision"] = 2;
      bad["widgets"][room]["rect"]["width"] = 480;
      assert(!ui.show(bad.as<JsonObjectConst>(), epoch));
      assert(ui.revision() == 1);
    }
    if (second == 2700) assert(visible(ui.tiles()[proof]) == "00:00");
    if (second == 3960) assert(visible(ui.tiles()[room]) == "23.6 °C");
    lv_refr_now(display);
  }
  feed["revision"] = 2;
  feed["facts"][room]["points"][0]["at"] = (start + 28800) * 1000;
  feed["facts"][humidity]["points"][0]["at"] = (start + 28800) * 1000;
  assert(ui.show(feed.as<JsonObjectConst>(), start + 28800));
  assert(visible(ui.tiles()[appliance]) == "busy");
  screenshot("reconnect.png");
  const auto shift_gestures = pointer_gestures;
  storage_trial(ui, touch, feed, (start + 28800) * 1000);
  std::ofstream report("report.json");
  report << R"({"result":"passed","simulatedHours":8,"sampleMinutes":)" << updates
         << R"(,"timerCount":2,"pointerGestures":)" << shift_gestures
         << R"(,"storageTrial":{"retrySeconds":15,"partialRestore":true,"interruptedRelease":true})"
         << R"(,"resetCancelled":true,"clockWaitProtected":true,"releaseAfterReconnect":2,"physicalHardware":false})" << std::endl;
}
