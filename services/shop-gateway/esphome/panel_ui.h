#pragma once

#include <ArduinoJson.h>
#include <lvgl.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <string>
#include <vector>

namespace kiji {
using namespace ArduinoJson;

constexpr int SIDE = 480;
constexpr int HEADER = 48;
constexpr uint32_t STALE_SECONDS = 300;

// LVGL searches the fallback only for a glyph missing from Montserrat.
// ESPHome installs the Japanese font at boot. A host can supply its own font.
inline lv_font_t label_font = lv_font_montserrat_16;
inline void set_label_fallback(const lv_font_t *font) { label_font.fallback = font; }

inline bool fits(const char *text, const lv_font_t *font, int width) {
  lv_point_t size{};
  lv_text_get_size(&size, text, font, 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
  return size.x <= width && size.y <= font->line_height;
}

inline bool is_ascii(unsigned char byte) { return byte < 128; }

// Keep kana and kanji at their native 16 px. A narrow box may use the smaller
// Latin font only if the entire string is ASCII.
inline const lv_font_t *caption_font(const std::string &text, int width) {
  if (fits(text.c_str(), &label_font, width)) return &label_font;
  for (unsigned char byte : text)
    if (byte >= 128) return nullptr;
  if (fits(text.c_str(), &lv_font_montserrat_12, width)) return &lv_font_montserrat_12;
  return nullptr;
}

constexpr uint32_t INK = 0xfff7e8;
constexpr uint32_t APRICOT = 0xffae67;
constexpr uint32_t STONE = 0x302a27;
constexpr uint32_t MINT = 0x93e7c9;
constexpr uint32_t COOL = 0x203634;
constexpr uint32_t ALARM = 0x91351f;

inline void chip(lv_obj_t *item, uint32_t fill, uint32_t text) {
  lv_obj_set_style_bg_color(item, lv_color_hex(fill), 0);
  lv_obj_set_style_bg_opa(item, LV_OPA_COVER, 0);
  lv_obj_set_style_text_color(item, lv_color_hex(text), 0);
  lv_obj_set_style_pad_hor(item, 12, 0);
  lv_obj_set_style_pad_ver(item, 8, 0);
  lv_obj_set_style_radius(item, 20, 0);
}

struct Tile {
  std::string id, kind, title, unit, note, reference;
  double threshold = 0;
  bool above = false, triggered = false;
  int margin() const {
    if (kind == "text" && width >= 240) return 16;
    if (height < 100 || width < 150) return 8;
    return height < 124 ? 12 : 16;
  }
  bool tall_target() const { return kind == "target" && height >= 220 && width >= 204; }
  bool wide_alert() const { return kind == "alert" && width >= 360 && height >= 148; }
  bool timer_button() const { return duration && width >= 164 && height >= 122; }
  int inner_width() const { return width - 2 * margin(); }
  int x, y, width, height;
  lv_obj_t *value = nullptr, *detail = nullptr, *line = nullptr;
  lv_obj_t *badge = nullptr, *marker = nullptr;
  std::vector<lv_point_precise_t> points;
  uint32_t duration = 0, remaining = 0, last = 0;
  bool running = false, timer_dirty = false, reset_required = false;
  int64_t sampled = 0;

  void timer(uint32_t now) {
    if (reset_required) {
      lv_label_set_text(value, "--:--");
      lv_label_set_text(detail, "Reset");
      if (timer_button()) lv_obj_align(detail, LV_ALIGN_BOTTOM_RIGHT, -12, -10);
      return;
    }
    if (running) {
      remaining -= std::min(remaining, now - last);
      running = remaining > 0;
      if (!running) timer_dirty = true;
    }
    last = now;
    const unsigned seconds = (remaining + 999) / 1000;
    lv_label_set_text_fmt(value, "%02u:%02u", seconds / 60, seconds % 60);
    const char *action = "Start";
    if (running) action = "Pause";
    if (!remaining) action = "Reset";
    if (!timer_button()) {
      lv_label_set_text(detail, action);
      return;
    }
    const char *symbol = LV_SYMBOL_PLAY;
    if (running) symbol = LV_SYMBOL_PAUSE;
    if (!remaining) symbol = LV_SYMBOL_REFRESH;
    lv_label_set_text_fmt(detail, "%s  %s", symbol, action);
    lv_obj_align(detail, LV_ALIGN_BOTTOM_RIGHT, -12, -10);
  }

  static void tap(lv_event_t *event) {
    auto &tile = *static_cast<Tile *>(lv_event_get_user_data(event));
    tile.timer(lv_tick_get());
    if (tile.reset_required || !tile.remaining) {
      tile.reset_required = false;
      tile.remaining = tile.duration;
      tile.running = false;
    } else
      tile.running = !tile.running;
    tile.timer_dirty = true;
    tile.timer(lv_tick_get());
  }

  void set_alert(bool active) {
    if (kind != "alert") return;
    triggered = active;
    lv_obj_set_style_bg_color(lv_obj_get_parent(value), lv_color_hex(active ? ALARM : COOL), 0);
    lv_obj_set_style_text_color(detail, lv_color_hex(active ? 0xffd3bb : 0xd8d5ce), 0);
  }

  void unavailable(const char *reason) {
    set_alert(false);
    if (kind == "alert")
      lv_obj_set_style_bg_color(lv_obj_get_parent(value), lv_color_hex(STONE), 0);
    if (badge) lv_obj_set_hidden(badge, true);
    if (marker) lv_obj_set_hidden(marker, true);
    sampled = 0;
    auto *font = &lv_font_montserrat_16;
    if (kind == "status" && height >= 110 &&
        fits(reason, &lv_font_montserrat_22, inner_width() - 18))
      font = &lv_font_montserrat_22;
    lv_obj_set_style_text_font(value, font, 0);
    lv_obj_set_y(value, height / 2 - font->line_height / 2);
    if (kind == "status" && marker && font == &lv_font_montserrat_22) {
      lv_obj_set_hidden(marker, false);
      lv_obj_set_x(value, margin() + 18);
      const std::string state(reason);
      auto color = APRICOT;
      if (state == "ready" || state == "connected") color = MINT;
      if (state == "busy") color = 0x87caff;
      lv_obj_set_style_bg_color(marker, lv_color_hex(color), 0);
    } else
      lv_obj_set_x(value, margin());
    lv_label_set_text(value, reason);
    lv_label_set_text(detail, "");
    if (line) lv_obj_set_hidden(line, true);
  }

  void age(int64_t now) {
    if (!sampled) return;
    const auto seconds = now - sampled;
    if (seconds < -30 || seconds >= STALE_SECONDS) {
      unavailable("Stale");
      return;
    }
    const int age_seconds = int(std::max<int64_t>(0, seconds));
    if (reference.empty() || badge)
      lv_label_set_text_fmt(detail, "%d s ago", age_seconds);
    else
      lv_label_set_text_fmt(detail, "%s%s / %ds", triggered ? "! " : "", reference.c_str(),
                            age_seconds);
  }

  void update(JsonObjectConst fact, int64_t now) {
    if (duration || kind == "text") return;
    if (fact["kind"] == "state") {
      unavailable(fact["state"] | "Unavailable");
      return;
    }
    const auto samples = fact["points"].as<JsonArrayConst>();
    if (samples.size() == 0) {
      unavailable("No data");
      return;
    }
    const auto latest = samples[samples.size() - 1];
    sampled = latest["at"].as<int64_t>() / 1000;
    const double number = latest["value"].as<double>();
    char text[48];
    if (unit == "open") {
      if (number != 0 && number != 1) {
        unavailable("Invalid");
        return;
      }
      snprintf(text, sizeof(text), "%s", number == 1 ? "Open" : "Closed");
    } else {
      const int count = snprintf(text, sizeof(text), "%.1f %s", number, unit.c_str());
      if (count < 0 || count >= int(sizeof(text))) {
        unavailable("Too long");
        return;
      }
    }
    // Never truncate a sign, decimal or unit, even if a later reading is wider.
    int available = inner_width();
    if (line) available = width * 43 / 100;
    if (wide_alert()) available = width / 2;
    const auto *font = &lv_font_montserrat_16;
    if (height >= 100 && fits(text, &lv_font_montserrat_32, available))
      font = &lv_font_montserrat_32;
    if (!line && height >= 128 && fits(text, &lv_font_montserrat_48, available))
      font = &lv_font_montserrat_48;
    if (!fits(text, font, available)) {
      unavailable("Too long");
      return;
    }
    lv_obj_set_style_text_font(value, font, 0);
    lv_obj_set_y(value, (tall_target() ? height / 3 : height / 2) - font->line_height / 2);
    lv_label_set_text(value, text);
    if (kind == "alert") set_alert(above ? number > threshold : number < threshold);
    if (badge) {
      lv_obj_set_hidden(badge, false);
      if (tall_target()) {
        char delta[64];
        const double difference = number - threshold;
        if (std::abs(difference) < 0.05)
          snprintf(delta, sizeof(delta), "At target");
        else
          snprintf(delta, sizeof(delta), "%.1f %s %s", std::abs(difference), unit.c_str(),
                   difference > 0 ? "above" : "below");
        lv_label_set_text(badge, delta);
      } else {
        const char *state = "Within limit";
        if (triggered) state = above ? "High" : "Low";
        lv_label_set_text_fmt(badge, "%s  %s", triggered ? LV_SYMBOL_WARNING : LV_SYMBOL_OK, state);
        chip(badge, triggered ? 0xffddc5 : MINT, 0x271f1c);
        lv_obj_align(badge, LV_ALIGN_TOP_RIGHT, -16, 16);
      }
    }
    age(now);
    if (!line || !sampled) return;
    if (samples.size() < 2) {
      lv_obj_set_hidden(line, true);
      lv_obj_set_hidden(marker, true);
      return;
    }
    double low = number, high = number;
    for (auto point : samples) {
      low = std::min(low, point["value"].as<double>());
      high = std::max(high, point["value"].as<double>());
    }
    points.resize(samples.size());
    const int w = width * 46 / 100, h = height * 44 / 100;
    for (size_t i = 0; i < samples.size(); ++i) {
      points[i].x = int(i * w / (points.size() - 1));
      points[i].y =
          high == low ? h / 2 : int(h * (high - samples[i]["value"].as<double>()) / (high - low));
    }
    lv_line_set_points(line, points.data(), points.size());
    lv_obj_set_hidden(line, false);
    lv_obj_set_pos(marker, width / 2 + w - 4, height / 4 + points.back().y - 4);
    lv_obj_set_hidden(marker, false);
  }
};

inline bool valid_fact(const Tile &tile, JsonObjectConst fact) {
  if (tile.duration) return fact["kind"] == "timer";
  if (tile.kind == "text") return fact["kind"] == "text";
  if (fact["kind"] == "state") return fact["state"].is<const char *>();
  if (tile.kind == "status" || fact["kind"] != "value" || !fact["points"].is<JsonArrayConst>())
    return false;
  const auto points = fact["points"].as<JsonArrayConst>();
  if (points.size() > 60) return false;
  for (auto point : points) {
    if (!point["at"].is<int64_t>() || point["at"].as<int64_t>() < 1000 ||
        !point["value"].is<double>() || !std::isfinite(point["value"].as<double>()))
      return false;
  }
  return true;
}

inline bool decode_tile(JsonObjectConst item, Tile &tile) {
  const auto r = item["rect"];
  if (!r["x"].is<int>() || !r["y"].is<int>() || !r["width"].is<int>() || !r["height"].is<int>())
    return false;
  tile.x = r["x"];
  tile.y = r["y"];
  tile.width = r["width"];
  tile.height = r["height"];
  if (tile.x < 0 || tile.y < HEADER || tile.width < 112 || tile.height < 80 ||
      tile.x > SIDE - tile.width || tile.y > SIDE - tile.height)
    return false;
  tile.id = item["id"] | "";
  if (tile.id.empty()) return false;
  const auto content = item["content"];
  tile.kind = content["kind"] | "";
  tile.title = item["label"] | "";
  if (tile.kind == "timer") {
    int minutes = content["minutes"] | 0;
    if (minutes < 1 || minutes > 999) return false;
    tile.duration = tile.remaining = minutes * 60000U;
    if (tile.title.empty()) tile.title = "Timer";
  } else if (tile.kind == "text") {
    tile.note = content["text"] | "";
    if (tile.note.empty()) return false;
    if (tile.title.empty()) tile.title = "Note";
  } else if (tile.kind == "reading" || tile.kind == "trend" || tile.kind == "alert" ||
             tile.kind == "target") {
    const auto binding = content["binding"];
    if (binding["kind"] != "measure") return false;
    tile.unit = binding["unit"] | "";
    if (tile.title.empty()) tile.title = binding["name"] | "";
    if (tile.unit.empty()) return false;
    if (tile.kind == "target" || tile.kind == "alert") {
      const bool alert = tile.kind == "alert";
      const auto limit = alert ? content["threshold"] : content["target"];
      if (!limit.is<double>() || !std::isfinite(limit.as<double>()) || tile.unit == "open")
        return false;
      tile.threshold = limit.as<double>();
      const char *prefix = "Target";
      if (alert) {
        if (content["direction"] != "above" && content["direction"] != "below") return false;
        tile.above = content["direction"] == "above";
        prefix = tile.above ? "Alert >" : "Alert <";
      }
      char comparison[64];
      const int n = snprintf(comparison, sizeof(comparison), "%s %.1f %s", prefix, tile.threshold,
                             tile.unit.c_str());
      if (n <= 0 || n >= int(sizeof(comparison))) return false;
      tile.reference = comparison;
      // Check the widest label, including the alert marker and age, before accepting.
      std::string widest = (alert ? "! " : "") + tile.reference + " / 888s";
      if (!fits(widest.c_str(), &lv_font_montserrat_12, tile.inner_width())) return false;
    }
  } else if (tile.kind == "status") {
    if (tile.title.empty()) tile.title = "Status";
  } else
    return false;
  return !tile.title.empty();
}

inline lv_obj_t *label(lv_obj_t *parent, const char *text, const lv_font_t *font, uint32_t color,
                       int x, int y) {
  auto *obj = lv_label_create(parent);
  lv_obj_set_style_text_color(obj, lv_color_hex(color), 0);
  lv_obj_set_style_text_font(obj, font, 0);
  lv_label_set_text(obj, text);
  lv_obj_set_pos(obj, x, y);
  return obj;
}

inline lv_obj_t *box(lv_obj_t *parent, int x, int y, int width, int height, uint32_t color) {
  auto *obj = lv_obj_create(parent);
  lv_obj_remove_style_all(obj);
  lv_obj_set_pos(obj, x, y);
  lv_obj_set_size(obj, width, height);
  lv_obj_set_scrollable(obj, false);
  lv_obj_set_style_bg_color(obj, lv_color_hex(color), 0);
  lv_obj_set_style_bg_opa(obj, LV_OPA_COVER, 0);
  return obj;
}

class Display {
 public:
  void start() {
    auto *screen = lv_screen_active();
    lv_obj_set_scrollable(screen, false);
    lv_obj_clean(screen);
    root_ = box(screen, 0, 0, SIDE, SIDE, 0x1c1816);
    // The offset strokes of the Kiji mark stay clear of panel names.
    box(root_, 16, 19, 18, 3, APRICOT);
    box(root_, 17, 26, 18, 3, APRICOT);
    box(root_, 24, 14, 3, 20, APRICOT);
    title_ = label(root_, "Kiji Pantry", &label_font, INK, 46, 14);
    status_ = label(root_, "", &lv_font_montserrat_12, 0xffbd85, 0, 0);
  }

  void status(const char *text) {
    lv_label_set_text(status_, text);
    lv_obj_align(status_, LV_ALIGN_TOP_RIGHT, -16, 17);
  }

  void message(const char *title, const char *body) {
    if (page_) lv_obj_delete(page_);
    tiles_.clear();
    revision_ = 0;
    lv_label_set_text(title_, "Kiji Pantry");
    page_ = box(root_, 0, HEADER, SIDE, SIDE - HEADER, 0x1c1816);
    auto *heading = label(page_, title, &lv_font_montserrat_32, 0xffbd85, 0, 0);
    lv_obj_align(heading, LV_ALIGN_CENTER, 0, -48);
    auto *help = label(page_, body, &lv_font_montserrat_16, 0xffffff, 0, 0);
    lv_obj_set_style_text_align(help, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_align(help, LV_ALIGN_CENTER, 0, 24);
  }

  void offline(const char *reason) {
    status(reason);
    for (auto &tile : tiles_)
      if (!tile.duration && tile.kind != "text") tile.unavailable("Offline");
  }

  void tick(uint32_t ms, int64_t now) {
    for (auto &tile : tiles_) {
      if (tile.duration)
        tile.timer(ms);
      else
        tile.age(now);
    }
  }

  uint64_t revision() const { return revision_; }
  std::vector<Tile> &tiles() { return tiles_; }

  // Validate the whole release before replacing any part of the visible screen.
  bool show(JsonObjectConst feed, int64_t now, bool cached = false) {
    if (!feed["revision"].is<uint64_t>() || !feed["widgets"].is<JsonArrayConst>()) return false;
    const auto revision = feed["revision"].as<uint64_t>();
    const auto items = feed["widgets"].as<JsonArrayConst>();
    const auto facts = feed["facts"].as<JsonArrayConst>();
    if (!revision || revision < revision_ || items.size() == 0 || items.size() > 32 ||
        (!cached && facts.size() != items.size()))
      return false;
    std::vector<Tile> next;
    next.reserve(items.size());
    for (size_t i = 0; i < items.size(); ++i) {
      Tile tile;
      if (!decode_tile(items[i], tile) || (!cached && !valid_fact(tile, facts[i]))) return false;
      for (const auto &other : next) {
        if (tile.id == other.id ||
            (tile.x < other.x + other.width && other.x < tile.x + tile.width &&
             tile.y < other.y + other.height && other.y < tile.y + tile.height))
          return false;
      }
      next.push_back(std::move(tile));
    }
    if (revision != revision_) {
      auto *page = box(root_, 0, HEADER, SIDE, SIDE - HEADER, 0x1c1816);
      for (auto &tile : next) {
        if (tile.duration) {
          for (const auto &old : tiles_)
            if (old.id == tile.id && old.duration == tile.duration) {
              tile.running = old.running;
              tile.reset_required = old.reset_required;
              tile.timer_dirty = old.timer_dirty;
              tile.last = old.last;
              tile.remaining = old.remaining;
            }
        }
        if (!build(page, tile)) {
          lv_obj_delete(page);
          return false;
        }
      }
      if (page_) lv_obj_delete(page_);
      page_ = page;
      tiles_ = std::move(next);
      revision_ = revision;

    } else {
      if (next.size() != tiles_.size()) return false;
      for (size_t i = 0; i < tiles_.size(); ++i)
        if (next[i].id != tiles_[i].id || next[i].kind != tiles_[i].kind ||
            next[i].unit != tiles_[i].unit || next[i].reference != tiles_[i].reference ||
            next[i].note != tiles_[i].note || next[i].title != tiles_[i].title)
          return false;
    }
    // A panel rename does not change the published layout revision.
    lv_label_set_text(title_, feed["name"] | "Kiji Pantry");
    lv_obj_set_width(title_, 310);
    lv_label_set_long_mode(title_, LV_LABEL_LONG_MODE_DOTS);
    if (cached) {
      offline("Offline");
      return true;
    }
    for (size_t i = 0; i < tiles_.size(); ++i) tiles_[i].update(facts[i], now);
    lv_label_set_text_fmt(status_, "Pantry   v%u", unsigned(revision_));
    lv_obj_align(status_, LV_ALIGN_TOP_RIGHT, -16, 17);
    return true;
  }

 private:
  bool build(lv_obj_t *page, Tile &tile) {
    uint32_t fill = STONE;
    if (tile.kind == "target") fill = 0x493123;
    if (tile.kind == "alert") fill = COOL;
    if (tile.kind == "text") fill = 0x382f29;
    if (tile.duration) fill = 0x413027;
    auto *obj = box(page, tile.x, tile.y - HEADER, tile.width, tile.height, fill);
    lv_obj_set_style_radius(obj, 12, 0);
    const int margin = tile.margin();
    int caption_room = tile.inner_width();
    if (tile.wide_alert()) caption_room -= 155;
    const auto *caption = caption_font(tile.title, caption_room);
    if (!caption) return false;
    label(obj, tile.title.c_str(), caption, tile.kind == "alert" ? 0xedf9f2 : APRICOT, margin,
          margin);
    if (tile.kind == "text") {
      const auto *body = caption_font(tile.note, tile.inner_width());
      if (tile.height >= 82 && std::all_of(tile.note.begin(), tile.note.end(), is_ascii) &&
          fits(tile.note.c_str(), &lv_font_montserrat_22, tile.inner_width()))
        body = &lv_font_montserrat_22;
      if (!body) return false;
      tile.value = label(obj, tile.note.c_str(), body, 0xffffff, margin,
                         tile.height - margin - body->line_height - 4);
      return true;
    }
    const auto *font = &lv_font_montserrat_16;
    if (tile.height >= 100 && fits("888:88", &lv_font_montserrat_32, tile.inner_width()))
      font = &lv_font_montserrat_32;
    int center = tile.height / 2;
    if (tile.timer_button()) {
      if (tile.height >= 146 && fits("88:88", &lv_font_montserrat_48, tile.inner_width()) &&
          tile.duration < 6000000)
        font = &lv_font_montserrat_48;
      center -= 6;
    }
    tile.value = label(obj, "", font, INK, margin, center - font->line_height / 2);
    tile.detail =
        label(obj, "", &lv_font_montserrat_12, 0xd8d5ce, margin, tile.height - margin - 15);
    if (tile.tall_target()) {
      tile.badge = label(obj, "", &lv_font_montserrat_16, APRICOT, margin, tile.height / 2 - 10);
      chip(tile.badge, 0x67452e, 0xffce96);
      box(obj, margin, tile.height - 88, tile.inner_width(), 1, 0x805838);
      label(obj, tile.reference.c_str(), caption_font(tile.reference, tile.inner_width()), INK,
            margin, tile.height - 70);
    }
    if (tile.wide_alert()) {
      tile.badge = label(obj, "", &lv_font_montserrat_16, MINT, 0, 0);
      const auto *limit_font = caption_font(tile.reference, tile.inner_width() - 92);
      if (!limit_font) return false;
      auto *limit = label(obj, tile.reference.c_str(), limit_font, INK, 0, 0);
      lv_obj_align(limit, LV_ALIGN_BOTTOM_RIGHT, -margin, -margin);
    }
    if (tile.kind == "status") {
      tile.marker = box(obj, margin, tile.height / 2 - 5, 10, 10, MINT);
      lv_obj_set_style_radius(tile.marker, 5, 0);
    }
    if (tile.kind == "trend" && tile.width >= 272) {
      for (int row = 0; row < 3; row++)
        box(obj, tile.width / 2, tile.height / 4 + row * tile.height * 22 / 100,
            tile.width * 46 / 100, 1, 0x504741);
      tile.line = lv_line_create(obj);
      lv_obj_set_pos(tile.line, tile.width / 2, tile.height / 4);
      lv_obj_set_style_line_width(tile.line, 3, 0);
      lv_obj_set_style_line_color(tile.line, lv_color_hex(0x8dc8ff), 0);
      tile.marker = box(obj, 0, 0, 8, 8, 0x8dc8ff);
      lv_obj_set_style_radius(tile.marker, 4, 0);
      lv_obj_set_hidden(tile.marker, true);
      lv_obj_set_hidden(tile.line, true);
    }
    if (tile.duration) {
      if (tile.timer_button()) chip(tile.detail, APRICOT, 0x241d18);
      lv_obj_set_clickable(obj, true);
      lv_obj_add_event_cb(obj, Tile::tap, LV_EVENT_CLICKED, &tile);
      tile.timer(lv_tick_get());
    }
    return true;
  }
  lv_obj_t *root_ = nullptr, *page_ = nullptr, *title_ = nullptr, *status_ = nullptr;
  std::vector<Tile> tiles_;
  uint64_t revision_ = 0;
};
}  // namespace kiji
