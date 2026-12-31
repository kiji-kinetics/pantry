# Shop gateway

A small program on a computer in the shop (Plan 85). It enrolls once, dials out and holds one
socket to the Platform. Only the sensor broker and the optional touchscreen feed listen on the shop network.

- Source: `crates/shop-gateway`. Protocol: `packages/control-api/src/device-gateway.ts`.
- `build.sh` builds a binary for a Mac with Apple silicon and for ARM and x86 Linux. Then it
  writes `dist/source.json`, the record of the gateway source of the builds (`builds.mjs`).
- `pack.mjs` places the install script, the binaries and the record in the Portal's assets.
  A production upload refuses builds whose record names other gateway source than the
  release, so a change of the gateway needs `build.sh` before the deploy.
- `install.sh` checks the download's SHA-256, enrolls and installs a service.

Run with no hardware: `shop-gateway run --simulate scripts/shop-gateway/simulation.json`.
Plan 24 adds a typed adapter for each physical device.

`shop-gateway relay` runs the same session as `run` on standard input and
output, with no socket: each input line is one Platform message, or
`{"relay":"connected"}` (the gateway sends its hello again) or
`{"relay":"disconnected"}`. Each output line is one gateway message. The E2E
journeys carry these lines to their simulated socket.

## Cobots and the oven (Plan 24)

The `cobot` adapter speaks the controller protocol: JSON lines over TCP, one
connection for each device. Pantry sends named tasks (`cobot_task`,
`cobot_inquire`) and `pause`, `resume` and `stop`; it never talks to a
controller. Write `cobots.json` in the gateway's folder:

```json
{
  "controllers": [
    { "sourceKey": "cobot-1", "host": "127.0.0.1", "port": 47110 }
  ]
}
```

A `--simulate` file takes the same list as `cobots`. The adapter adds each
controller's device to the hello. `cobot-journal.json` records each dispatch
before the `submit`: a second `cobot_task` with the same `requestId` answers
from the journal with `replayed: true` and sends nothing. After a reconnect to
a controller, a welcome or a restart, the adapter asks `status` for each open
task; it never submits again. A pause, a resume or a stop gets its `ack` after
the controller answers, or `refused` after 5 s. The controller simulator is
[`crates/bakery-native/controller`](../../crates/bakery-native/controller/README.md).
The types of the controller lines are in `crates/cobot-protocol`. The adapter
and the simulator both use that crate.

While the journal holds an open task, the adapter sends `cobot_clock` at most
one time each second. A bake run needs the clocks before its first task, so
Pantry sends `cobot_clock_read` with a `requestId`. The adapter answers at once
with a `cobot_clock` that has the same `requestId` and the last clock of each
controller. It asks no controller. If no controller has sent a clock, the
adapter sends nothing and writes the reason to stderr.

## Receipt printer and cash drawer (Plan 90 Phase 5)

The gateway prints on a Star mC-Print3 (`MCP31LB`) over the shop LAN, and it
opens an `mJ-Drawer` on the printer's DK port. Pantry sends a receipt layout;
the gateway encodes StarPRNT. Pantry never learns the printer's address.

1. Give the printer a fixed address on the shop network.
2. Write `printers.json` in the gateway's folder (`~/.pantry-gateway`):

   ```json
   [
     {
       "sourceKey": "printer-1",
       "host": "192.168.1.50",
       "port": 9100,
       "drawer": true,
       "name": "Counter printer"
     }
   ]
   ```

3. Restart the gateway. It reports the printer in its hello.
4. On the Devices page, an admin confirms the printer. A printer on a gateway
   of the counter's location then prints for the Register.

`printer-journal.json` in the same folder records each request. A request that
comes again gets its first answer, so a socket drop never prints twice or opens
the drawer twice. To check a printer by hand, pipe one `receipt_print` or
`cash_drawer_kick` message into `shop-gateway answer`.

For a run with no printer, add `printers` to the simulation file:
`{ "sourceKey": "printer-1", "drawer": true, "status": "ready", "outputDir": "out" }`.
The status can be `ready`, `offline`, `paper_out` or `cover_open`. A simulated
printer appends the StarPRNT bytes to `<sourceKey>.starprnt` and a plain-text
rendering to `<sourceKey>.txt` in `outputDir`.

## Sensors: Wi-Fi and LoRaWAN

The `sensors` adapter reports fridge probes, door contacts and room sensors.
Two kinds of sensor reach the same broker of the shop gateway, on port 1883 of
the LAN, with the same user name and password:

- A **Wi-Fi sensor** runs [ESPHome](https://esphome.io) firmware and publishes
  its own readings over MQTT. `esphome/` holds two configurations for an
  M5Stack ATOM Lite: a bench sensor with the ENV III unit
  (`kiji-bench.yaml`), and a fridge sensor with one DS18B20 temperature probe
  (`kiji-fridge.yaml`). Both take their Wi-Fi, hotspot, update and MQTT
  settings from `esphome/common/node.yaml`.
- A **LoRaWAN sensor** sends by radio to the shop's LoRaWAN gateway (a
  SenseCAP M2 AS923 Japan, for example), whose network server publishes each
  uplink. The shop gateway decodes the bytes itself. Supported models:
  SenseCAP S2101 and S2107, Milesight EM300-TH and EM300-MCS.

The sensor work is a library of its own, `crates/iot-sensors`: the broker, the
ESPHome messages, the LoRaWAN decoders and the health rules, with no knowledge
of Pantry. The gateway's `src/sensors.rs` only maps its readings and health
changes to Pantry's messages. The stand-ins of the demo and the journeys (a
network server and an ESPHome node) are the workspace package
`@kiji-kinetics/iot-sensors-simulator`.

### The file

Write `sensors.json` in the gateway's folder (`~/.pantry-gateway`), readable
only by you (`chmod 600`). A gateway still reads `lorawan.json`, the file's
old name, when there is no `sensors.json`.

For Wi-Fi sensors, the file needs only the broker's user name and password.
You write it one time:

```json
{ "listen": { "username": "pantry", "password": "a long random text" } }
```

The gateway finds each Wi-Fi sensor that connects with this user name and
password, and the sensor then waits on the Devices page (see "A Wi-Fi sensor
with ESPHome" below). A LoRaWAN sensor needs an entry in `sensors`, because
its model decides how its bytes are read. A Wi-Fi sensor can have one too,
when you want to choose its first name or the order of its readings:

```json
{
  "listen": { "username": "pantry", "password": "a long random text" },
  "sensors": [
    {
      "esphome": "kiji-bench",
      "name": "Bench",
      "readings": ["temperature", "humidity"]
    },
    { "esphome": "kiji-fridge", "name": "Fridge", "probes": ["fridge"] },
    {
      "devEui": "2CF7F1C0610000A1",
      "model": "sensecap-s2107",
      "name": "Cold units",
      "probes": ["fridge", "freezer"]
    },
    {
      "devEui": "24E124136B000001",
      "model": "milesight-em300-mcs",
      "name": "Fridge door"
    }
  ]
}
```

- A Wi-Fi sensor's entry names its ESPHome node (`esphome`), its `readings`
  (`temperature`, `humidity`, `pressure`) and its temperature `probes`, the
  most important first. Its serial on the Devices page is the node name. A
  probe's name is its measure: the node publishes it on
  `<node>/sensor/<probe>/state`.
- A Wi-Fi sensor with no entry gets its node name as its first name ("Kiji
  fridge" for `kiji-fridge`), and each measure that it sends is one of its
  readings, in the order in which they first came. A measure named
  `humidity` is in %, one named `pressure` in hPa, and each other one is a
  temperature in °C. The gateway keeps the sensors that it found in
  `found-sensors.json` in its folder. Do not edit that file. `"discover":
false` in `sensors.json` stops the gateway from finding sensors, and a
  broker with no user name finds none.
- A LoRaWAN sensor names its `devEui` and its `model`: `sensecap-s2101`,
  `sensecap-s2107`, `milesight-em300-th` or `milesight-em300-mcs`. A
  multi-probe sensor names its channels in `probes`. Its serial is its
  DevEUI.
- The gateway sends a sensor's readings in order, the most important first,
  and the Devices page shows the first one on the sensor's row: the door's
  state (`door`, 1 open, 0 closed), the first probe, or the temperature.
- An admin sets each sensor's limits on the Devices page, in the sensor's
  **Limits**: for each reading a value above or below, and the minutes that
  the reading must stay past it; for a door, the minutes that it may stay
  open. Pantry sends them to the gateway, which keeps them in
  `sensor-limits.json` in its folder and judges with them, also with no
  connection to Pantry. Do not edit that file.
- The file can still give a sensor its first limits (`limits`, each with a
  `measure`, `above` or `below` and `minutes`, and `doorOpenMinutes`). The
  gateway reports them, so the Devices page shows them. After the first
  change on the page, the file's limits of that sensor are not read.
- A Wi-Fi sensor that loses its connection is a warning at once
  (`OFFLINE`). A sensor that sends nothing for its silence (5 minutes for
  Wi-Fi, 35 for LoRaWAN, or its own `silentMinutes`) is a warning, and so is
  a battery under 20 %. `listen` may also set `host`, `port` and `topic` (the
  LoRaWAN network server's topic).

Give this computer a fixed address on the shop network, and restart the
gateway after each change of the file. If macOS asks, allow incoming
connections for `shop-gateway`. On the Devices page, an admin confirms each
sensor.

When the internet is down, the gateway still reads the sensors and judges
their limits. It keeps each change of state and one set of readings for each
sensor and minute, and sends them with their times when the connection
returns. So a fridge that was too warm in the outage gets its card in Slack,
also when it is cold again. The gateway keeps this in memory only. Do not
restart it in an outage, and give this computer a power supply with a battery.
The gateway sees a dead line after about 75 seconds.

When an admin revokes a sensor on the Devices page, Pantry keeps no more
readings of it. The gateway leaves a board that it found unread from then
on, and does not find it again. To use that board again, flash it with a new
node name (`esphome -s node kiji-fridge-2 run kiji-fridge.yaml`). A sensor
with an entry in `sensors.json` stays in the gateway until you take the entry
out.

### A Wi-Fi sensor with ESPHome

1. Install ESPHome on this computer: `pipx install esphome` (or
   `pip install esphome`).
2. In `services/shop-gateway/esphome/`, copy `secrets.example.yaml` to
   `secrets.yaml` (git ignores it) and fill in the shop Wi-Fi, this
   computer's address, and the user name and password of `sensors.json`.
3. Connect the ATOM Lite by USB-C and run `esphome run kiji-bench.yaml` (or
   `kiji-fridge.yaml`). The first flash goes over USB; later ones can go over
   Wi-Fi.
4. Open the Devices page. After the board's first reading, it waits there
   under its node name ("Kiji bench"), with its readings. An admin confirms
   it, gives it the shop's own name, and sets its limits. The gateway needs
   no restart and no change of `sensors.json`.

For a second node of the same kind, give its node name (and a fridge's probe
name) on each run: `esphome -s node kiji-freezer -s probe freezer run
kiji-fridge.yaml`. Each node needs its own name. If a node has an entry in
`sensors.json`, its name must be the same in its flash and in the entry.

A fridge sensor's ATOM Lite stays outside the fridge, because Wi-Fi does not
pass the metal walls. Only the probe's cable goes in, under the door seal on
the hinge side. Connect the probe to the ATOM Lite's header with a Grove to
male jumper cable, not to its Grove port: the port gives 5 V, and the probe's
pull-up would put 5 V on a 3.3 V pin. Red goes to 3V3, black to GND, yellow
(the data) to G22, and white stays free. A probe that cannot read sends
`nan`, which is not a reading, so the fridge shows `SILENT` after 5 minutes.

If a node cannot join the Wi-Fi, for example after the shop changes its
Wi-Fi password, it opens its own hotspot `<node>-setup`, such as
`kiji-bench-setup` (password: `setup_password` of `secrets.yaml`). Join it
with a phone and choose the new network; no new flash is needed.

### Local readings during an internet outage

The gateway can serve a paired panel over HTTPS on the shop network.
Leave this off if the shop uses no local panels. To enable it:

1. Give the gateway a fixed private IPv4 address on the shop network.
2. As the gateway user, run `sh services/shop-gateway/setup-panels.sh 192.168.1.20`
   with the actual address. The script needs OpenSSL. A deployed Portal also
   serves the script at `/shop-gateway/setup-panels.sh`.
3. Restart the gateway. Allow TCP port 8443 from shop panels only. Never
   forward the port from the internet. Connect the panel to Pantry first.

The script issues a three-year server certificate and deletes the signing key.
The server key stays in the private gateway folder. Reissue the certificate
before it expires or when the address changes, then reconnect to Pantry.
To disable local reads, remove `panels.json` and restart the gateway.

While enabled, the gateway asks Pantry for panel permissions every 30 seconds.
An offline gateway retains each permission for at most 24 hours after the
last successful refresh. Until then, it cannot learn about new revocations.
A new permission list replaces the old one. Pantry's refusal of the gateway
clears all permissions. A restart restores unexpired permissions for this
enrollment and certificate only. Readings resume with the next sensor report.

The only endpoint is `GET /v1/panel`. The local token grants access to the
published panel's measurements only. It cannot control equipment or join
the MQTT broker. The gateway sends up to 60 minute samples for each measure.
After five minutes without an update, it hides the value. An offline sensor,
a silent sensor, and a sensor fault have separate states.

Run `python3 scripts/shop-gateway/panel-lan.py` from the repository root
to check pairing permissions, actual MQTT and local TLS, a restart during an
outage, and revocation. The journey uses loopback, temporary credentials
and an isolated gateway folder. It writes `output/guition/lan-report.json`.

To verify a specific build, add `--gateway /path/to/shop-gateway`. The check
runs a copy with temporary settings. It leaves the installed service running.
Use a computer with loopback port 8443 free. Compare the SHA-256 in
`output/guition/gateway-preflight/<digest>/lan-report.json` with the file you
intend to install. Builds with the same version string can support different
features. A failed endpoint registration means the build has not passed the
panel check. Resolve it before changing the shop configuration.

### Guition bench panel

Use [kiji-panel.yaml](esphome/kiji-panel.yaml) for the 4-inch
[Guition ESP32-S3-4848S040](https://devices.esphome.io/devices/guition-esp32-s3-4848s040/).
It has a 480 × 480 ST7701S display and GT911 touch controller. Use USB power.
Leave the relay terminals disconnected. The firmware has no machine controls.

1. Use a Pantry installation with the touchscreen endpoints in DEV-01. The
   panel needs shop Wi-Fi, network time and HTTPS access to that installation.
   The default origin is `https://pantry.kiji.sh`. For a test installation,
   pass `-s pantry_origin https://your-host` before `run`. Use a trusted
   certificate and omit the trailing slash. Changing the origin clears pairing.
2. In `services/shop-gateway/esphome`, set `wifi_ssid`, `wifi_password`,
   `setup_password` and `ota_password` in the ignored `secrets.yaml`. The screen uses no MQTT
   password. Keep the compiled images private because they contain credentials.
3. Use ESPHome 2026.12.2. Connect the panel by USB and run
   `esphome run kiji-panel.yaml`. For another panel, use a distinct node name,
   for example `esphome -s node kiji-panel-2 run kiji-panel.yaml`. The board
   uses GPIO19 and GPIO20 for touch and display. Logs use UART0 because these
   pins conflict with native USB Serial/JTAG.
4. In **Devices → Touchscreen designer → Touchscreens**, enter the six-character
   code on the display and a name. An admin or owner pairs and publishes.
5. Confirm the [bench sensor](esphome/kiji-bench.yaml) in Devices. Select the
   Bench template and bind the room and humidity readings to the ENV III.
   Bind the chart and status or remove them. Check the preview. Short English
   and Japanese captions are supported. Include [the font licence](esphome/BIZ-UDGothic-OFL.txt)
   when distributing an image. The built-in panel controls use English.
6. Save and select **Publish layout** for this panel. Wait for **Applied**.
   **Identify** shows the panel name and short ID. Use **Published versions**
   and **Load for review** to inspect an older layout before saving and publishing it.

The ATOM reports every minute. The panel reads Pantry every 15 seconds and
the optional local gateway about every five seconds. Allow a minute after
setup for the panel and gateway to receive their permissions. Verify **LAN +
Pantry** before testing an internet outage. **LAN / Pantry offline** means local
sensor readings can still update. **Gateway offline** means the local feed is
also unavailable. A reading five minutes old is stale.

Tap each timer to start, pause, resume or reset it after completion. A timer
continues without internet. After a reboot the panel needs network time to
restore deadlines and verify HTTPS. For cold starts without internet, set `-s time_server 192.168.1.10` before
`run` with the address of a working shop NTP server. The panel waits for time
before it restores timers or reads the gateway. UART0 reports uptime, free
and minimum internal heap, free PSRAM and the release at boot and every
15 minutes. Capture these records during physical acceptance. A **Timer save
error** means the panel could lose the latest timer change on restart. The
panel retries after 15 seconds. A restart before that retry can leave an
older, valid checkpoint in flash. Check the batch against an independent clock.

If a saved timer is missing or invalid, the panel shows **--:--** and **Reset**
after clock sync. Other valid timers continue. Verify the batch time first.
Tap **Reset** to restore the configured duration. It stays paused until you tap
**Start**. A new release stays pending until the panel can save all timers.

**Recovery.** If shop Wi-Fi changes, join the `<node>-setup` hotspot with the
setup password and select the new network. For a full reset, unpair the panel
in Pantry. Hold the panel's top strip, then confirm **Reset panel**. This clears
saved settings, timers, pairing and layout. It does not erase Wi-Fi defaults
compiled into firmware. Confirm **Cancel** leaves the display unchanged before
testing reset. Never distribute a unit with shop credentials in its image.

See [the touchscreen spec](../../docs/specs/areas/devices/01-devices.md#guition-preview) for the
repeatable software journeys and the remaining physical trial.

### LoRaWAN sensors

1. Add each sensor to `sensors.json` (above) and restart the gateway.
2. In the M2's settings (LoRa > LoRa Network), choose **Local Network
   Server**. Set the MQTT broker host to this computer's address, the port to
   1883, and the user name and password of `sensors.json`. Add each sensor in
   the ChirpStack page of the M2 (`http://<M2 address>:8080`); it needs no
   codec.

### The demo, with no sensor hardware

The demo of `@kiji-kinetics/iot-sensors-simulator` plays the M2's network server
and one ESPHome bench node on this computer. It sends the readings of three
LoRaWAN demo sensors and the demo bench, in a four-minute round: the fridge
door opens, the fridge warms past its limit, and both recover. The demo
limits are 30 seconds, so each round shows the faults.

1. Enroll a gateway on this computer with the values of the Portal's install
   command (**Devices > Add gateway**), or with a local build:
   `cargo build -p shop-gateway`, then
   `target/debug/shop-gateway enroll --url <Pantry URL> --organisation <id> --gateway <id> --code <code>`.
2. Run `pnpm --filter @kiji-kinetics/iot-sensors-simulator demo`. With no
   `sensors.json`, it writes the demo sensors there (on `127.0.0.1`), then
   waits.
3. Start the gateway (`shop-gateway run`, or `target/debug/shop-gateway run`).
   The demo connects and prints each reading.
4. Confirm the four demo sensors on the Devices page. Their charts and faults
   follow the demo.

Remove the demo sensors from `sensors.json` before the real sensors arrive,
and revoke them on the Devices page.

### Rebuild the Pantry Guition preview

After changes to the display code, fonts or LVGL configuration, compile
`kiji-panel.yaml` with ESPHome. Run the following command from the Pantry root
with CMake, Ninja, Python 3 and WASI SDK 25 installed.

```sh
WASI_SDK_PATH=/path/to/wasi-sdk bash scripts/shop-gateway/panel-preview.sh
```

For an isolated ESPHome build, pass the directory that contains `src/lv_conf.h`
and `managed_components` as the first argument. The script uses the generated
Japanese bitmap data and the LVGL configuration. It compiles the display header
without the device network code. Keep the resulting `guition.wasm` asset with
the firmware changes. The browser loads this file when a user opens Preview. The Pantry Worker
also checks the saved release with this renderer before it assigns the layout
to a Guition or a panel that has not identified its player.
Run the [browser journey](../../docs/specs/areas/devices/01-devices.md#guition-preview)
and the native shift replay with the same ESPHome build.
