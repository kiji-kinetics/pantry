#pragma once
#include <sys/time.h>

#include <ctime>

#include "esp_crt_bundle.h"
#include "esp_heap_caps.h"
#include "esp_http_client.h"
#include "esphome/components/json/json_util.h"
#include "esphome/components/wifi/wifi_component.h"
#include "esphome/core/log.h"
#include "esphome/core/preferences.h"
#include "esphome/core/version.h"
#include "nvs.h"
#include "panel_runtime.h"

namespace kiji {

// HTTPS runs on its own task. The UI never waits for a socket or calls LVGL from that task.
struct LocalAccess {
  std::string origin, ca, token;
  bool load(JsonObjectConst obj) {
    std::string url = obj["origin"] | "", cert = obj["ca"] | "", auth = obj["token"] | "";
    if (url.rfind("https://", 0) != 0 || url.find_first_of("/?#@", 8) != std::string::npos ||
        cert.rfind("-----BEGIN CERTIFICATE-----", 0) != 0 || auth.size() != 64 ||
        auth.find_first_not_of("0123456789abcdef") != std::string::npos) {
      url.clear();
      cert.clear();
      auth.clear();
    }
    bool changed = origin != url || ca != cert || token != auth;
    origin = std::move(url);
    ca = std::move(cert);
    token = std::move(auth);
    return changed;
  }
};

class Transport {
 public:
  static constexpr size_t capacity = 128 * 1024;
  uint8_t *body = nullptr;
  size_t length = 0;
  int status = 0;

  bool start() {
    body = static_cast<uint8_t *>(heap_caps_malloc(capacity, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
    done_ = xSemaphoreCreateBinary();
    return body && done_ && xTaskCreate(worker, "pantry", 12288, this, 1, &task_) == pdPASS;
  }

  void send(std::string url, const std::string &token, bool post, std::string payload) {
    ca_.clear();
    url_ = std::move(url);
    auth_ = token.empty() ? "" : "Bearer " + token;
    post_ = post;
    payload_ = std::move(payload);
    xTaskNotifyGive(task_);
  }
  void read_local(const LocalAccess &access) {
    url_ = access.origin + "/v1/panel";
    auth_ = "Bearer " + access.token;
    ca_ = access.ca;
    post_ = false;
    xTaskNotifyGive(task_);
  }
  bool ready() { return xSemaphoreTake(done_, 0) == pdTRUE; }

 private:
  static void worker(void *arg) {
    auto &self = *static_cast<Transport *>(arg);
    for (;;) {
      ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
      self.exchange();
      xSemaphoreGive(self.done_);
    }
  }
  static esp_err_t receive(esp_http_client_event_t *event) {
    if (event->event_id != HTTP_EVENT_ON_DATA || event->data_len <= 0) return ESP_OK;
    auto &self = *static_cast<Transport *>(event->user_data);
    if (size_t(event->data_len) > capacity - self.length) {
      self.overflow_ = true;
      return ESP_FAIL;
    }
    memcpy(self.body + self.length, event->data, event->data_len);
    self.length += event->data_len;
    return ESP_OK;
  }
  void exchange() {
    status = 0;
    length = 0;
    overflow_ = false;
    esp_http_client_config_t config{};
    config.url = url_.c_str();
    if (ca_.empty())
      config.crt_bundle_attach = esp_crt_bundle_attach;
    else
      config.cert_pem = ca_.c_str();
    config.disable_auto_redirect = true;
    config.timeout_ms = ca_.empty() ? 6000 : 2000;
    config.event_handler = receive;
    config.user_data = this;
    config.method = post_ ? HTTP_METHOD_POST : HTTP_METHOD_GET;
    auto *client = esp_http_client_init(&config);
    if (!client) return;
    if (!auth_.empty()) esp_http_client_set_header(client, "Authorization", auth_.c_str());
    if (ca_.empty() && !post_) {
      esp_http_client_set_header(client, "X-Panel-Firmware",
                                 "Guition/1.0 ESPHome/" ESPHOME_VERSION);
      esp_http_client_set_header(client, "X-Panel-LAN", "1");
    }
    if (post_) {
      esp_http_client_set_header(client, "Content-Type", "application/json");
      esp_http_client_set_post_field(client, payload_.c_str(), payload_.size());
    }
    if (esp_http_client_perform(client) == ESP_OK && !overflow_ &&
        esp_http_client_is_complete_data_received(client))
      status = esp_http_client_get_status_code(client);
    esp_http_client_cleanup(client);
  }
  std::string url_, auth_, payload_, ca_;
  bool post_ = false, overflow_ = false;
  TaskHandle_t task_ = nullptr;
  SemaphoreHandle_t done_ = nullptr;
};

enum class Request { StartPairing, Collect, Feed, Ack, Local };
class Panel {
 public:
  void start(const char *origin) {
    display_.start();
    origin_ = origin;
    if (origin_.rfind("https://", 0) != 0 ||
        origin_.find_first_of("/?#@", 8) != std::string::npos || !net_.start() ||
        nvs_open("kiji_panel", NVS_READWRITE, &store_) != ESP_OK) {
      display_.message("Setup error", "Check HTTPS origin, PSRAM and storage");
      return;
    }
    // Keep the bearer credential scoped to the host that issued it across firmware updates.
    char saved_origin[256];
    size_t origin_length = sizeof(saved_origin);
    if (nvs_get_str(store_, "origin", saved_origin, &origin_length) != ESP_OK ||
        origin_ != saved_origin) {
      nvs_erase_all(store_);
      nvs_commit(store_);
    }
    install_reset<confirm_reset>();
    char token[513];
    size_t size = sizeof(token);
    if (nvs_get_str(store_, "token", token, &size) == ESP_OK && set_token(token)) {
      size = net_.capacity;
      if (nvs_get_blob(store_, "layout", net_.body, &size) == ESP_OK) {
        auto cached = esphome::json::parse_json(net_.body, size);
        if (cached["panelId"] == panel_id_ &&
            display_.show(cached.as<JsonObjectConst>(), 0, true)) {
          local_.load(cached["local"].as<JsonObjectConst>());
          restore_pending_ = true;
          wait_for_clock(display_);
        }
      }
    }
    if (!display_.revision()) display_.message("Connecting", "Waiting for shop Wi-Fi and time");
    log_memory();
    started_ = true;
  }

  void tick(bool clock_ready) {
    if (!started_) return;
    const auto now = lv_tick_get();
    const int64_t epoch = std::time(nullptr);
    if (now - last_log_ >= 15U * 60U * 1000U) log_memory();
    if (restore_pending_ && clock_ready) restore(now);
    if (now - last_tick_ >= 500 && !restore_pending_) {
      display_.tick(now, epoch);
      last_tick_ = now;
      checkpoints_.sync(display_, *this, now, wall_millis());
    }
    const bool connected = esphome::wifi::global_wifi_component->is_connected() && clock_ready;
    const bool received = busy_ && net_.ready();
    if (received) {
      busy_ = false;
      finish(epoch);
    }
    if (checkpoints_.write_failed && received) display_.status("Timer save error");
    if (!connected) {
      if (!offline_ || received)
        display_.offline(clock_ready ? "Wi-Fi offline" : "Waiting for time");
      offline_ = true;
      return;
    }
    if (busy_) return;
    if (!offline_ && int32_t(now - next_) < 0) {
      if (!local_.token.empty() && int32_t(now - next_local_) >= 0) {
        busy_ = true;
        request_ = Request::Local;
        net_.read_local(local_);
      }
      return;
    }
    offline_ = false;
    busy_ = true;
    if (token_.empty()) {
      if (pairing_.empty() || epoch >= expires_) {
        request_ = Request::StartPairing;
        display_.message("Pair touchscreen", "Requesting a Pantry code");
        net_.send(origin_ + "/v1/screens/panel-pairings", "", true, "{}");
      } else {
        request_ = Request::Collect;
        net_.send(origin_ + "/v1/screens/pairings/" + pairing_, secret_, false, "");
      }
    } else if (pending_ && checkpoints_.ready(display_)) {
      request_ = Request::Ack;
      net_.send(origin_ + "/v1/screens/panel", token_, true,
                "{\"revision\":" + std::to_string(pending_) + "}");
    } else {
      request_ = Request::Feed;
      net_.send(origin_ + "/v1/screens/panel", token_, false, "");
    }
  }

 private:
  // A serial record for the bench trial. Do not log credentials, labels or sample values.
  void log_memory() {
    last_log_ = lv_tick_get();
    ESP_LOGI("kiji.panel", "uptime=%us heap=%u min_heap=%u psram=%u release=%u",
             unsigned(last_log_ / 1000),
             unsigned(heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT)),
             unsigned(heap_caps_get_minimum_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT)),
             unsigned(heap_caps_get_free_size(MALLOC_CAP_SPIRAM)), unsigned(display_.revision()));
  }
  static int64_t wall_millis() {
    timeval now{};
    gettimeofday(&now, nullptr);
    return int64_t(now.tv_sec) * 1000 + now.tv_usec / 1000;
  }
  void restore(uint32_t tick) {
    restore_pending_ = false;
    size_t size = net_.capacity;
    JsonDocument doc;
    if (nvs_get_blob(store_, "timers", net_.body, &size) == ESP_OK)
      doc = esphome::json::parse_json(net_.body, size);
    checkpoints_.restore(display_, doc.as<JsonObjectConst>(), wall_millis(), tick);
  }

  friend struct Checkpoints;
  bool write_checkpoint(const char *key, const JsonDocument &doc) {
    // Only reuse the response buffer when the network worker has released it.
    // Timer taps can arrive while the worker is receiving a feed.
    const auto size = measureJson(doc);
    if (!size || size >= net_.capacity) return false;
    std::string temporary;
    if (busy_) temporary.resize(size + 1);
    auto *data = busy_ ? temporary.data() : reinterpret_cast<char *>(net_.body);
    return serializeJson(doc, data, size + 1) == size &&
           nvs_set_blob(store_, key, data, size) == ESP_OK && nvs_commit(store_) == ESP_OK;
  }
  static void confirm_reset(lv_event_t *) {
    esphome::global_preferences->reset();
    esp_restart();
  }
  void identify(JsonObjectConst json, int64_t now) {
    int64_t ms = json["identifyUntil"].as<int64_t>() - now * 1000;
    if (ms <= 0 || json["identifyUntil"] == identified_) return;
    identified_ = json["identifyUntil"];
    auto *banner = box(lv_layer_top(), 0, 0, SIDE, HEADER, 0x944300);
    label(banner, json["name"] | "Kiji", &label_font, 0xffffff, 14, 13);
    label(banner, panel_id_.substr(panel_id_.size() - 6).c_str(), &lv_font_montserrat_16, 0xffffff,
          390, 13);
    lv_obj_delete_delayed(banner, std::min<int64_t>(ms, 45000));
  }
  bool set_token(const std::string &value) {
    constexpr size_t panel_id_size = 30;  // panel_ plus 24 hexadecimal digits
    constexpr size_t secret_size = 43;
    const auto pos = value.find(".panel_");
    if (value.rfind("pnl1.", 0) != 0 || value.size() > 512 || pos == std::string::npos ||
        value.size() != pos + 2 + panel_id_size + secret_size ||
        value[pos + panel_id_size + 1] != '.' || value.find_first_of("\r\n") != std::string::npos)
      return false;
    token_ = value;
    panel_id_ = value.substr(pos + 1, panel_id_size);
    return true;
  }
  void reset() {
    nvs_erase_all(store_);
    nvs_commit(store_);
    token_.clear();
    pairing_.clear();
    secret_.clear();
    panel_id_.clear();
    local_ = {};
    cloud_down_ = false;
    checkpoints_ = {};
    pending_ = applied_ = 0;
    display_.message("Unpaired", "Requesting a new code");
    next_ = lv_tick_get() + 1000;
  }
  void finish(int64_t now) {
    if (request_ == Request::Local) {
      next_local_ = lv_tick_get() + 5000;
      if (net_.status == 200) {
        auto data = esphome::json::parse_json(net_.body, net_.length);
        if (apply_local(display_, data.as<JsonObjectConst>(), panel_id_, now, cloud_down_)) return;
      }
      if (cloud_down_)
        display_.offline("Gateway offline");
      else
        display_.status("Pantry / LAN offline");
      return;
    }
    next_ = lv_tick_get() + 15000;
    if ((net_.status == 401 || net_.status == 404) && request_ == Request::Collect) {
      reset();
      return;
    }
    if (net_.status == 401 && !token_.empty()) {
      reset();
      return;
    }
    if (request_ == Request::Ack && net_.status == 409) {
      pending_ = 0;
      next_ = lv_tick_get();
      return;
    }
    if (net_.status != 200 && net_.status != 201) {
      if (local_.token.empty())
        display_.offline("Pantry offline");
      else {
        cloud_down_ = true;
        next_local_ = lv_tick_get();
        display_.status("Checking gateway");
      }
      if (net_.status == 429) next_ = lv_tick_get() + 60000;
      if (request_ == Request::Ack) pending_ = 0;
      return;
    }
    auto response = esphome::json::parse_json(net_.body, net_.length);
    auto json = response.as<JsonObjectConst>();
    switch (request_) {
      case Request::Local:
        return;
      case Request::StartPairing: {
        std::string code = json["code"] | "";
        std::string id = json["pairingId"] | "";
        std::string secret = json["secret"] | "";
        expires_ = json["expiresAt"].as<int64_t>() / 1000;
        if (code.size() != 6 || id.size() != 30 || id.rfind("panel_", 0) != 0 ||
            secret.size() != 43 || expires_ <= now) {
          display_.status("Invalid code");
          return;
        }
        pairing_ = id;
        secret_ = secret;
        display_.message(code.c_str(),
                         "Devices > Touchscreen designer\nTouchscreens > Pair touchscreen");
        display_.status("Pairing");
        next_ = lv_tick_get() + 3000;
        break;
      }
      case Request::Collect:
        if (json["state"] == "paired" && set_token(json["token"] | "")) {
          if (nvs_set_str(store_, "origin", origin_.c_str()) != ESP_OK ||
              nvs_set_str(store_, "token", token_.c_str()) != ESP_OK ||
              nvs_commit(store_) != ESP_OK) {
            reset();
            display_.status("Storage error");
            return;
          }
          secret_.clear();
          pairing_.clear();
          display_.message("Paired", "Loading published layout");
          next_ = lv_tick_get();
        } else
          next_ = lv_tick_get() + 3000;
        break;
      case Request::Feed: {
        if (json["panelId"] != panel_id_ || !json["revision"].is<uint64_t>()) {
          display_.offline("Invalid feed");
          return;
        }
        identify(json, now);
        const uint64_t revision = json["revision"].as<uint64_t>();
        if (!revision && !display_.revision()) {
          display_.status("Paired");
          display_.message("Ready", "Publish a layout in Devices");
          return;
        }
        if (!display_.show(json, now)) {
          display_.offline("Layout error");
          return;
        }
        cloud_down_ = false;
        const bool changed = local_.load(json["local"].as<JsonObjectConst>());
        if (!checkpoints_.accept(display_, *this, response, changed, lv_tick_get(), wall_millis()))
          return;
        if (applied_ == revision) return;
        lv_refr_now(lv_display_get_default());
        pending_ = revision;
        next_ = lv_tick_get();
        break;
      }
      case Request::Ack:
        if (json["ok"] == true) applied_ = pending_;
        pending_ = 0;
        break;
    }
  }
  LocalAccess local_;
  bool restore_pending_ = false, cloud_down_ = false;
  Checkpoints checkpoints_;
  int64_t identified_ = 0;
  uint32_t next_local_ = 0, last_log_ = 0;
  Display display_;
  Transport net_;
  std::string origin_, pairing_, secret_, token_, panel_id_;
  nvs_handle_t store_ = 0;
  Request request_ = Request::StartPairing;
  bool started_ = false, busy_ = false, offline_ = true;
  int64_t expires_ = 0;
  uint32_t next_ = 0, last_tick_ = 0;
  uint64_t pending_ = 0, applied_ = 0;
};
inline Panel panel;
}  // namespace kiji
