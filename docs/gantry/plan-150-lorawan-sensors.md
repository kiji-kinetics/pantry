# Plan 150 — LoRaWAN sensors

Status: proposed on 15 December 2026. Phases 0 and 1 are done: the adapter went live on
15 December 2026, the production demo ran on 16 December 2026, and the fix of the four
faults that the demo found went live the same day. On 16 December the owner chose Wi-Fi
sensors first (`D5`): Phase 1b went live on 17 December 2026. The LoRaWAN hardware
waits until the owner buys it. Phase 2 (sensor alerts) went live on 18 December 2026.
Phase 5 (limits on the Devices page) and Phase 5b (a Wi-Fi sensor with no file edit)
went live on 20 December 2026. No real sensor ran them yet. Phases 3, 4 and 6 are open.
The decisions `D3` and `D4` wait for the owner; each has a default.

Connects to: [DEV-01 — Devices](../specs/areas/devices/01-devices.md) (the section
"Sensors: Wi-Fi and LoRaWAN" and its open work), the gateway README
(`services/shop-gateway/README.md`), and the sensor list with its Japan radio approvals
(`docs/equipment/sensors-and-robots.md`, kept on the owner's machine only).

Owner: Devices (`areas/devices`, `crates/shop-gateway`). The library `crates/iot-sensors`
and the package `@kiji-kinetics/iot-sensors-simulator` belong to Devices too, but they
know nothing of Pantry.

## Goal

The café must know at all times that its fridges and freezers are cold, and it must
keep a record of their temperatures. Japanese hygiene rules ask for 10 °C or less in a
fridge and −15 °C or less in a freezer. Today a person reads a dial thermometer and
writes the value on paper.

With this plan:

- Each cold unit has a probe. Its reading shows on the Devices page every 10 minutes.
- A fridge that stays too warm, or a door that stays open, reaches a person at once,
  also at night.
- The readings stay as a record, also through an internet outage.
- A sensor with a power outlet, such as a bench sensor, can use the shop Wi-Fi instead
  of LoRaWAN (Phase 1b).
- A shop installs the kit in about one hour, with no cables and no Wi-Fi setup.

## Economics

- **Shop value.** No lost stock from a failed fridge (butter, cream, laminated dough),
  and a hygiene record with no paper.
- **Hardware for one shop.** About ¥75,000 plus the probes: one SenseCAP M2 Japan
  gateway (about ¥25,000), one SenseCAP S2107 for up to three cold units, one Milesight
  EM300-MCS door contact, one or two SenseCAP S2101 room sensors. Prices seen on 15
  December 2026 on the makers' and the Japanese sellers' pages; the EM300-MCS and probe
  prices are not checked.
- **Platform cost.** No cron, alarm, poll or queue. An Organisation with no sensors
  writes nothing. A shop with 6 sensors at 10-minute uplinks writes about 1,700 sample
  rows a day in its fleet Actor, about 52,000 a month: about $0.05 a month.
- **Model cost.** None. All decoding and every rule is plain code.

## Rules

- `crates/iot-sensors` imports no Pantry code and names no Pantry message. It takes
  `sensors.json`, uplinks and ESPHome messages, and it gives typed events. Only
  `crates/shop-gateway/src/sensors.rs` maps them to the protocol.
- A new sensor model needs the maker's published example payload in the journey, with
  the maker's decoded values. A decoder follows the maker's own decoder.
- The gateway sends a health report only when the health changes. A run with no
  change writes nothing.
- Each radio device that the plan names must have Japanese radio approval (技適) for
  its 920 MHz part. The Milesight TS301 has none: do not use it in Japan.
- The adapter only reads. No message of this plan reaches a sensor.

## Facts from the code (`e4d86014c`)

- The SenseCAP M2's network server (ChirpStack) is an MQTT client. The shop gateway is
  its broker: `crates/iot-sensors/src/broker.rs` listens on port 1883 of the LAN with
  the user name and password of `lorawan.json`, and keeps only
  `application/+/device/+/event/up`.
- `crates/iot-sensors/src/payload.rs` decodes the SenseCAP S2101 (S210x frames with a
  CRC-16/KERMIT) and S2107 (packet `0x47`), and the Milesight EM300-TH and EM300-MCS.
  It skips the stored offline readings (S2107 `0x46`, EM300 `20 CE`).
- `crates/iot-sensors/src/sensors.rs` judges the health: `ABOVE_LIMIT`, `BELOW_LIMIT`
  and `DOOR_OPEN` are faults, `SILENT` and `BATTERY_LOW` are warnings. A limit's minutes
  count between the sensor's own uplink times.
- A sensor is a device of kind `other` (`lorawan:<deveui>`). The D1 column
  `device_kind` has a CHECK with no `sensor`.
- A fault makes the device **Needs attention**, but it opens no alert:
  `syncDeviceFaultAlert` in `areas/devices/server/alerts.ts` opens `task_device_fault`
  only for a device with a task, and `device_alert.kind` has a CHECK with four kinds.
- A sample has no time (`sampleSchema` in `packages/control-api/src/device-gateway.ts`).
  The fleet Actor files it at its arrival minute (`#applySamples`), and keeps one value
  for each measure and minute for 7 days.
- The limits live only in `lorawan.json` on the shop's computer. The Portal cannot show
  or change them.
- The journey `workers/platform/tests/e2e/device-lorawan-sensors.test.ts` proves Phase 0.
  `pnpm --filter @kiji-kinetics/iot-sensors-simulator demo` plays the network server
  with no radio.

## Phases

0. **Built: the adapter, the library and the demo.** The library, the thin adapter,
   the simulator package, the journey, DEV-01 and the README. Commit `e4d86014c`.
1. **Release and production demo.** Done. The gateway builds with the adapter went live on
   2026-12-15. A later gateway change needs `bash services/shop-gateway/build.sh`, then
   `deploy:portal` (`docs/runbooks/platform-production-deploy.md`). On 2026-12-16 the demo
   ran on the owner's Mac against production (Sleepy Shih Tzu Cafe): the three demo
   sensors showed on the Devices page, a round raised `ABOVE_LIMIT` and `DOOR_OPEN` and
   ended them, and the sensors were then revoked. The demo found four faults of the
   page, fixed after it and live on 16 December 2026 with new gateway builds: the row
   named a fault by its code only; the row showed the alphabetically first measure (the
   freezer, the humidity), not the gateway's first (the fridge, the door's state); a new
   sensor's strip said "Offline for 24 h"; and a sensor that takes no task offered
   **Request pause**. The door's state is now a reading (`door`, unit `open`).

   **1b. Wi-Fi sensors with ESPHome.** Built on 16 December 2026, after the owner chose
   Wi-Fi first. The same broker takes ESPHome nodes beside the LoRaWAN network server,
   and the file is now `sensors.json` (a gateway still reads `lorawan.json`). A node's
   readings go in the order of the file, and its will (`<node>/status` `offline`) makes
   it `OFFLINE` at once. `services/shop-gateway/esphome/` holds the configurations of
   the bench sensor (M5Stack ATOM Lite with the ENV III unit) and the fridge sensor
   (ATOM Lite with a DS18B20 probe on 3.3 V), with a setup hotspot for a new Wi-Fi
   password. The demo adds a Wi-Fi bench, and the journey `device-wifi-sensors` proves
   the path, also a fridge probe that cannot read. It went live on 17 December 2026 with
   new gateway builds. Not checked yet: a real ESPHome node against the broker.

2. **Sensor alerts.** Done. It went live on 18 December 2026. A fault of a confirmed
   device that takes no task opens an alert of kind `device_fault` and sends one Slack
   card at once, at each hour (`D1`); the end of the fault updates that card. A warning
   (`OFFLINE`, `SILENT`, `BATTERY_LOW`) opens `device_warning`, and its card goes only
   when the warning stands for 5 minutes, so a Wi-Fi sensor that drops and returns makes
   no card. A change of the fault code is a new incident with a new card. The card
   holds the confirmed name and Pantry's own words for the code, not the sensor's text.
   A revoke ends the device's cards. The release applied the regional D1 patch
   `plan-150-sensor-alerts-d1-patch.sql` (the CHECK of `device_alert.kind`) before the
   Platform upload, and it needed no new gateway builds. Both sensor journeys prove the
   cards. Not checked yet: a real sensor in production. No sensor is connected there,
   so no real card went out. Not built: an offline gateway outside shop hours still
   tells nobody, so a power cut at night reaches Slack only when the shop opens (DEV-01,
   open work).
3. **A `sensor` device kind.** The gateway sends `sensor`, not `other`. The Devices page
   names it in English and Japanese and groups the sensors. This needs a regional D1
   patch for the CHECK of `device_kind` (a table rebuild in SQLite), the protocol
   union, and the Portal labels. Pantry must accept `sensor` before a gateway sends it;
   one release ships both, because the Portal serves the gateway binary.
4. **The record keeps its times.** Built in part on 25 December 2026, not released yet. A
   sample and a health report have an optional age (`agoMs`, not a time, so the clock of
   the shop's computer does not matter). The fleet Actor files a sample at its own minute,
   inside the 7 days that it keeps. The gateway judges the limits also while it has no
   connection, and reports what happened when the connection returns. An older gateway
   sends no age and keeps working. The journey `device-sensor-outage` proves it (DEV-01,
   "An outage"). Not built: the library still skips the readings that a LoRaWAN sensor
   stores itself (S2107 `0x46`, EM300 `20 CE`).
5. **Limits on the Devices page, and for the agent.** Done. It went live on
   20 December 2026. An admin sets each sensor's limits in its **Limits** on the Devices
   page. Pantry holds them and sends them to the gateway (`sensor_limits_set`), which keeps
   them in `sensor-limits.json` in its folder and reports the limits that it uses
   (`sensor_limits`), so the page says when they are in force. After a hello Pantry
   asks for the gateway's limits (`sensor_limits_read`) and sends its own again when
   they differ, so a replaced gateway computer gets them back. The limits of an older
   `sensors.json` stay in force and show on the page until a person changes them.
   The agent's `device_read` gives each reading and the limits, and `device_propose`
   stages new limits for an admin's confirmation (FND-09). The release applied the
   regional D1 patch `plan-150-sensor-limits-d1-patch.sql` before the Platform upload,
   and it shipped new gateway builds; an installed gateway takes limits from the page
   only after it is installed again. Not checked yet: a real sensor in production. No
   gateway is connected there, so no limit from the page reached a gateway. See `D2`.

   **5b. A Wi-Fi sensor with no file edit.** Done. It went live on 20 December 2026, in
   the release of Phase 5. The gateway's broker finds each ESPHome board that connects
   with its user name and password and sends a state. The gateway keeps the board in
   `found-sensors.json` and sends a new hello, so the board waits on the Devices page
   under its node name, with its readings, until an admin confirms it. Each measure
   that the board sends is one of its readings, in the order in which they first came.
   `sensors.json` then holds only the broker's user name and password (and each LoRaWAN
   sensor). When a person removes a sensor on the page, Pantry tells the gateway
   (`sensor_forget`), which leaves a board that it found unread from then on, also
   after a start. Pantry keeps no sample of a removed device. The journey
   `device-sensor-discovery` proves it with the real gateway. The release needed no
   database patch; an installed gateway finds boards only after it is installed again.
   Not checked yet: a real ESPHome board, and a gateway in production. Not built: a
   LoRaWAN sensor still needs its entry in `sensors.json`, because its model decides
   how its bytes are read; and a removed sensor cannot return under the same node
   name.

6. **Field test in the café.** Install the M2, the S2107 with its probes, the EM300-MCS
   and one S2101. Check the radio in the cold room, compare each probe with a reference
   thermometer for one week, and record the battery level. Write the evidence in
   `output/evidence/plan-150-field-test.md`.

Each phase delivers value alone. Phases 2 and 4 matter most for food safety.

## Proof

- Phase 1: a screenshot of the production Devices page with the demo sensors and a
  fault.
- Phases 2 to 5: the journey `device-lorawan-sensors` grows one step for each phase,
  with an outcome that a person sees: a Slack card, a sensor label, a reading at its
  own minute, a limit saved in the drawer.
- Phase 6: the field-test evidence file, with the probe and reference values.

## Not in this plan

- A Kiji-branded (white-label) sensor or gateway, and the vendor quotes for it. This is
  a business decision; its notes stay outside this public repository.
- Bluetooth or Wi-Fi sensors, cameras, and an oven probe (the oven has its own sensor).
- One box for the LoRaWAN radio and the shop gateway. No gateway with Japanese approval
  runs our ARM binary today.
- A daily hygiene report or PDF. It can follow Phase 4, when the record has its times.

## Decisions for the owner

- **D1. When does a sensor fault reach Slack?** Built with the default on 18 December
  2026: at once, at any hour, because a fridge that fails at night is the case that
  costs the most stock. The cost is a possible card at night.
- **D2. Where do the limits live?** Built on 19 December 2026 as recommended: on the
  Devices page (Phase 5), because a shop owner should not edit a JSON file.
- **D3. Add a `sensor` device kind?** Recommended: yes. The cost is one regional D1
  patch with a table rebuild. Default: yes, in Phase 3.
- **D4. Keep the stored offline readings?** Recommended: yes, so that the record has
  no gap after an outage. The cost is an optional field in the protocol and one change
  in the fleet Actor. Default: yes, in Phase 4.
- **D5. Buy the café hardware now?** Decided on 16 December 2026: Wi-Fi first (Phase
  1b), with an ESPHome bench sensor (recommended parts: M5Stack ATOM Lite and the ENV
  III unit, ¥3,113 at Switch Science). The LoRaWAN hardware (about ¥65,000–85,000) waits
  until the owner buys it, after Seeed sends the Japan certificate of the S2107, which
  its page lists with no file.
