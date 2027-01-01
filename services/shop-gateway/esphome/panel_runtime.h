#pragma once

#include "panel_ui.h"

namespace kiji {

inline void cancel_reset(lv_event_t *event) {
  lv_obj_delete_async(lv_obj_get_parent(lv_event_get_current_target_obj(event)));
}
template <lv_event_cb_t confirm_reset>
void ask_reset(lv_event_t *) {
  auto *dialog = box(lv_layer_top(), 0, 0, SIDE, SIDE, 0x191917);
  label(dialog, "Reset this panel?", &lv_font_montserrat_32, 0xffffff, 70, 85);
  label(dialog, "Erase pairing, layout and timers.", &lv_font_montserrat_16, 0xffffff, 90, 158);
  auto *cancel = box(dialog, 28, 260, 194, 84, 0x383632);
  label(cancel, "Cancel", &lv_font_montserrat_16, 0xffffff, 68, 30);
  lv_obj_add_event_cb(cancel, cancel_reset, LV_EVENT_CLICKED, nullptr);
  auto *erase = box(dialog, 258, 260, 194, 84, 0x802e28);
  label(erase, "Reset panel", &lv_font_montserrat_16, 0xffffff, 45, 30);
  lv_obj_add_event_cb(erase, confirm_reset, LV_EVENT_CLICKED, nullptr);
}
template <lv_event_cb_t confirm_reset>
void install_reset() {
  auto *header = lv_obj_create(lv_layer_top());
  lv_obj_remove_style_all(header);
  lv_obj_set_size(header, SIDE, HEADER);
  lv_obj_set_scrollable(header, false);
  lv_obj_set_clickable(header, true);
  lv_obj_add_event_cb(header, ask_reset<confirm_reset>, LV_EVENT_LONG_PRESSED, nullptr);
}

inline void wait_for_clock(Display &screen) {
  for (auto &tile : screen.tiles()) {
    if (!tile.duration) continue;
    lv_obj_set_clickable(lv_obj_get_parent(tile.value), false);
    lv_label_set_text(tile.value, "--:--");
    lv_label_set_text(tile.detail, "Waiting for time");
  }
}

inline void enable_timers(Display &screen, uint32_t tick) {
  for (auto &tile : screen.tiles()) {
    if (!tile.duration) continue;
    lv_obj_set_clickable(lv_obj_get_parent(tile.value), true);
    tile.timer(tick);
  }
}

// A deadline survives power loss only if the panel can establish wall time again.
// Checkpoint taps and completion, never the countdown ticks.
inline void checkpoint_timers(Display &screen, JsonDocument &doc, int64_t epoch_ms) {
  doc["revision"] = screen.revision();
  auto timers = doc["timers"].to<JsonArray>();
  for (const auto &tile : screen.tiles()) {
    if (!tile.duration || tile.reset_required) continue;
    auto timer = timers.add<JsonObject>();
    timer["id"] = tile.id;
    timer["duration"] = tile.duration;
    if (tile.running)
      timer["end"] = epoch_ms + tile.remaining;
    else
      timer["remaining"] = tile.remaining;
  }
}

// A timer has exactly one saved state: a deadline or a paused duration.
// Reject ambiguous records without discarding other timers from this release.
inline bool restore_timer(Tile &tile, JsonArrayConst records, int64_t epoch_ms) {
  JsonObjectConst saved;
  for (auto record : records) {
    if (record["id"] != tile.id) continue;
    if (!saved.isNull()) return false;
    saved = record.as<JsonObjectConst>();
  }
  if (saved["duration"] != tile.duration) return false;
  const bool deadline = !saved["end"].isUnbound();
  const bool paused = !saved["remaining"].isUnbound();
  if (deadline == paused) return false;
  if (deadline) {
    if (!saved["end"].is<int64_t>()) return false;
    const int64_t end = saved["end"];
    if (end <= 0 || end > epoch_ms + tile.duration) return false;
    tile.running = end > epoch_ms;
    tile.remaining = tile.running ? uint32_t(end - epoch_ms) : 0;
  } else {
    if (!saved["remaining"].is<uint32_t>() || saved["remaining"].as<uint32_t>() > tile.duration)
      return false;
    tile.running = false;
    tile.remaining = saved["remaining"].as<uint32_t>();
  }
  return true;
}

inline bool restore_timers(Display &screen, JsonObjectConst doc, int64_t epoch_ms, uint32_t tick) {
  const auto records = doc["timers"].as<JsonArrayConst>();
  bool complete = true;
  for (auto &tile : screen.tiles()) {
    if (!tile.duration) continue;
    tile.running = false;
    tile.remaining = 0;
    tile.reset_required = doc["revision"] != screen.revision() ||
                          !restore_timer(tile, records, epoch_ms);
    if (tile.reset_required) complete = false;
    tile.last = tick;
    tile.timer(tick);
  }
  return complete;
}

// A release is ready for acknowledgement only after both records are durable.
// Separate revision numbers avoid rewriting the layout on timer retries.
struct Checkpoints {
  uint64_t layout = 0, timers = 0;
  bool write_failed = false;
  uint32_t last_attempt = 0;

  void restore(Display &screen, JsonObjectConst state, int64_t epoch_ms, uint32_t tick) {
    layout = screen.revision();
    if (restore_timers(screen, state, epoch_ms, tick)) {
      timers = layout;
    } else {
      timers = 0;
      screen.status("Timer restore error");
    }
    enable_timers(screen, tick);
  }

  bool ready(const Display &screen) const {
    return layout && layout == screen.revision() && timers == layout && !write_failed;
  }

  template <class Store>
  void sync(Display &screen, Store &store, uint32_t tick, int64_t epoch_ms) {
    if (!layout || layout != screen.revision()) return;
    if (write_failed && tick - last_attempt < 15000) return;
    bool dirty = false;
    bool complete = true;
    for (const auto &tile : screen.tiles()) {
      if (tile.timer_dirty) dirty = true;
      if (tile.reset_required) complete = false;
    }
    if (!dirty && !complete) return;
    if (!dirty && ready(screen)) return;
    last_attempt = tick;
    JsonDocument state;
    checkpoint_timers(screen, state, epoch_ms);
    if (state.overflowed() || !store.write_checkpoint("timers", state)) {
      write_failed = true;
      screen.status("Timer save error");
      return;
    }
    if (complete && (write_failed || (dirty && !timers))) screen.status("Timers saved");
    write_failed = false;
    timers = complete ? layout : 0;
    for (auto &tile : screen.tiles()) tile.timer_dirty = false;
  }

  template <class Store>
  bool accept(Display &screen, Store &store, JsonDocument &response, bool grant_changed,
              uint32_t tick, int64_t epoch_ms) {
    if (layout != screen.revision() || grant_changed) {
      response.remove("facts");
      if (!store.write_checkpoint("layout", response)) {
        layout = 0;
        screen.status("Storage error");
        return false;
      }
      layout = screen.revision();
    }
    sync(screen, store, tick, epoch_ms);
    return ready(screen);
  }
};

// Only readings from the committed layout can change over the LAN. A local
// response can neither install a layout nor acknowledge one to Pantry.
inline bool apply_local(Display &screen, JsonObjectConst data, const std::string &panel_id,
                        int64_t epoch, bool cloud_down) {
  if (!screen.revision() || data["panelId"] != panel_id || data["revision"] != screen.revision())
    return false;
  const auto facts = data["facts"].as<JsonArrayConst>();
  auto &tiles = screen.tiles();
  if (facts.size() != tiles.size()) return false;
  for (size_t i = 0; i < tiles.size(); ++i) {
    if (!facts[i].isNull() && !tiles[i].unit.empty() && !valid_fact(tiles[i], facts[i]))
      return false;
  }
  for (size_t i = 0; i < tiles.size(); ++i) {
    auto &tile = tiles[i];
    if (tile.duration || tile.kind == "text") continue;
    if (tile.kind == "status" || facts[i].isNull()) {
      if (cloud_down) tile.unavailable("Offline");
      continue;
    }
    tile.update(facts[i], epoch);
  }
  screen.status(cloud_down ? "LAN / Pantry offline" : "LAN + Pantry");
  return true;
}
}  // namespace kiji
