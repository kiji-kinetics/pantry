# DEV-01 — Devices

The Devices page of Kiji Pantry shows each device in the shop in one list. It is the
Devices entry of the sidebar, under the heading "Gantry". For each device, it answers
one question: can this device take the next task, and if not, why not? A shop gateway is
a small computer in the shop. It
enrolls one time with a one-time code, dials out and holds one socket to the
`DeviceFleetActor` of its location. Pantry never calls the gateway. People and Sous Chef
agents read devices, pause work and change access through one set of operations (FND-12),
with role checks, decision cards and receipts. The Devices page has no motion control, and
the gateway protocol has no raw motion command. Emergency stop stays on the machine.

## What it does

### The Devices page

- One list holds menu screens, shop Macs, payment terminals, gateways and the kitchen
  devices behind them. The top line counts the devices, and one bar below it shows how
  many are ready, busy, in need of attention or in another state. The **Needs attention**
  filter shows the count of devices that need attention.
- For an operator, the row of a gateway or a kitchen device has two charts: the last hour
  of one measure with its latest value, and one strip of the last 24 hours (OK, fault,
  paused, offline). The measure is the one that the gateway names first in its newest
  message (a gateway sends a device's most important measure first); among equals, the
  one with the most samples, then the first name. A reading with the unit `open` is a
  door and reads **Open** (1) or **Closed** (0). The strip of a device starts at its
  record: the part before it stays empty, and the words start with "Since <time>". The
  page reads the history one time a minute while it is visible. A row with no history
  shows when Pantry last heard the device. A viewer sees no chart.
- The row of a device in fault or with a warning gives the reason: the device's own text
  in quotation marks for an operator, else a known code in words (`ABOVE_LIMIT`,
  `BELOW_LIMIT`, `DOOR_OPEN`, `SILENT`, `BATTERY_LOW`), else the code.
- The controls are a search and filters for **Needs attention** and kind. The location
  filter shows only when the Organisation has more than one location.
  Kitchen devices group by station (Bakery, Bar, "No station yet"), the others by kind.
  The page reads the list every 15 s. If one kind cannot be read, a notice names it.
- The drawer of a gateway or a kitchen device is the shared `SideDrawer`, and nothing in
  it folds. From the top, it shows:
  - the state and the current work (the task label and the run reference, with no link)
  - the one action that the state asks for: **Mark as checked** for an unknown result,
    the confirm form for a new device, **Resume** after a pause, or **Request pause**
    (only for a device with a capability: a device with none takes no task)
  - the strip of the last 24 hours, with the time that was not OK in words
  - one chart for each measure of the last two hours, with a mark at each fault
  - the facts, with the capabilities
  - one form for the name and the station, with one **Save**
  - the snapshots of a camera and the activity
  - access: **Restrict** or **Lift restriction**, and **Revoke access**
- Resume, Mark as checked, Revoke and turning on snapshots ask in place before they run.
  The drawer says "Emergency stop stays on the machine." The drawer of another kind links
  to the page that manages it.
- If a person does not have the role for an action, a dialog in place names the role and
  tells the person to ask an owner. It sends no request.

### Touchscreen designer

Operators, admins and owners can open **Touchscreen designer** from Devices.
**Save draft** stores the named layout in the Organisation Actor. **Save as new
layout** copies it under a new name. Each organisation has up to 40 layouts.
A draft holds up to 32 widgets, their source identifiers and their settings.
When Pantry has no Bench draft, the editor offers the previous browser draft.
A successful save removes that browser copy. Reopen the designer if another person
saved first. Panels receive published versions only.

- Bench pairs temperature and humidity with a trend, timer and equipment status.
  Fermentation shows the difference from the target. Refrigeration shows the
  limit and highlights a breach. Saved layouts keep their widget positions.
  Save a copy before applying a new template to an existing layout.
- Bind each measurement before
  publication. Reading, trend, target and alert widgets use the device ID, name
  of the measure and unit. Status uses the fleet list. Text shows a short note.
  Targets and alerts are display settings. An alert compares the latest reading
  strictly above or below the threshold. Equality, missing data and stale data
  do not trigger it. The gateway retains its independent limits and fault rules.
- The 480 × 480 canvas reserves the top 48 pixels for status. Drag widgets, resize
  from eight handles or enter exact coordinates. The editor shares rulers, guides
  and snapping with Menu Designer. Hold Space and drag to pan. Use the zoom
  controls to inspect a widget or fit the full screen. Zoom leaves the published
  coordinates unchanged. Alt suspends snapping. Arrows move one pixel,
  or ten with Shift. Escape cancels a drag. Undo records one step per drag.
- Local timers can run together. Tap to start, pause or resume. Browsers store
  the deadline or paused duration. Guition saves timer transitions in flash
  and waits for a valid clock after a restart. Expired timers show zero.
- A missing device or changed unit never selects another source automatically.
  Users can preview a bound sensor without samples. Publishing still requires a
  matching device, property and unit. Overlaps, clipped text and incomplete
  bindings prevent preview but permit draft saves.

#### Guition preview

**Preview** loads the [firmware renderer](../../../../services/shop-gateway/esphome/panel_ui.h)
as WebAssembly. It draws a 480 × 480 RGB565 frame locally. At 100% zoom each
screen pixel occupies one CSS pixel. The editor keeps its own selection handles
and guides. Choose a paired screen to use its name and release number. A new
release uses the next number. An unpaired draft uses the layout name and v1.
Timers show their initial values. Preview does not read physical timer state.

**Current data** uses the latest available samples and the firmware clock rules.
A sample expires after five minutes. **Offline** and **Fault** affect the selected
sensor. **Stale** expires its measurements. Other devices keep their own states.
For an alert, choose **Within limit** or **Alert triggered**. A synthetic sample
one unit on the selected side of the threshold updates every widget bound to
that measurement. Only layouts with alert widgets offer these choices.
Simulations stay in the browser and disable publishing. They cannot change
gateway alarms, start timers or send commands to equipment.

Run `bash scripts/shop-gateway/panel-shift.sh` after compiling the ESPHome
panel. The native replay checks timer recovery, simulated storage failures
and touch gestures. With the Portal development server on port 5399 and
Playwright available, run
`node scripts/shop-gateway/panel-parity.cjs http://127.0.0.1:5399`.
Compare the browser and native frames in `output/guition/parity/`. Test
actual touch accuracy, network loss and power recovery on the hardware.

#### Pair and publish

1. Start the [Guition firmware](../../../../services/shop-gateway/README.md#guition-bench-panel)
   or open `/tv?panel` on a browser touchscreen at the Pantry origin. The player
   requests a six-character code. It lasts ten minutes.
2. In **Devices → Touchscreen designer → Touchscreens**, an admin or owner
   enters the name and code. Pairing grants no access to other panels or drafts.
3. Save and preview the draft. Select **Publish layout** beside the target and
   confirm the name and version. The server checks the saved draft and target
   revisions, dimensions, overlaps, source membership, measures and units.
   For a Guition or an unidentified panel, the server runs the saved layout
   through the same renderer as Preview. It uses the published labels if
   another screen already has that version. A rejected layout leaves the draft
   available for edits and preserves the previous release and local grants.
   A panel that reports `Pantry browser/1` uses the browser player instead.
4. **Pending** means that the server assigned the layout. **Applied** means the
   panel acknowledged that exact revision after rendering it. It does not assert
   that the panel is still online. Other screens keep their releases.
5. Choose **Published versions** and **Load for review** to restore an earlier
   snapshot. Save and publish it to the chosen panel. Pantry retains the latest
   20 published drafts per layout. Each panel's release number increases even
   when an earlier draft or a different layout replaces the current layout.
6. **Unpair** invalidates the Pantry credential. An offline panel can retain the last
   layout until it reconnects. The next authenticated read returns 401, and the
   browser clears the layout and requests a fresh code.

#### Identify and monitor a panel

The panel list shows each name, the final six characters of the panel ID, the
last contact with Pantry and the reported firmware. A valid feed request in
the past minute means **Connected**. This describes contact with Pantry only.
A missing firmware header shows **Firmware unknown**. The browser sends
`X-Panel-Firmware: Pantry browser/1`. A hardware panel sends its version in the
same header (up to 64 printable ASCII characters).

An admin or owner can rename a panel without changing its release. **Identify**
requests the current name and short ID in the header for up to 45 seconds.
A panel picks up the request on its next feed read. The feed gives
`identifyUntil` in Unix milliseconds or zero. An offline browser hides the
identifier. Identification does not interrupt timers or acknowledge a layout.

The Organisation Actor records contact in memory on each authenticated feed.
It saves a checkpoint on first contact, on version changes and at most every
15 minutes otherwise. A continuously connected panel with unchanged firmware
adds at most 2,880 checkpoint writes in 30 days. A shop with no connected
panels adds none. After an Actor restart the last known time may be up to
15 minutes early until the next feed. The [lifecycle journey](../../../../scripts/frontend-foundation/panel-lifecycle-journey.js)
captures Devices and the identified display in `output/playwright/panel-lifecycle/`.

The [shared pairing store](../../../../foundation/control/worker/screen-pairing.ts)
uses separate pairing ID prefixes for TVs and panels. Both use the same rate
limits, single claim and secret-protected token collection. A panel token only
reads its own published feed and acknowledges its revision. The Organisation
Actor stores a hash of its secret, the latest layout and last acknowledged
revision. It has no appliance command path.

| Endpoint                              | Caller             | Purpose                                                                                       |
| ------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------- |
| `GET …/devices/panels?layout=ID`      | Operator and above | Named draft, published versions, panel list and assignments. Add `&version=N` for a snapshot. |
| `POST /v1/device-gateways/panels`     | Enrolled gateway   | Register private HTTPS address and certificate authority. Read local grants.                  |
| `POST /v1/screens/panel-pairings`     | New screen         | Start pairing                                                                                 |
| `GET /v1/screens/pairings/:pairingId` | Pairing secret     | Collect the credential once                                                                   |
| `GET /v1/screens/panel`               | Paired screen      | Read its release and only the facts its widgets use                                           |
| `POST /v1/screens/panel`              | Paired screen      | Acknowledge the displayed revision                                                            |

An open panel reads on reconnect and every 15 seconds, at most 172,800
scheduled reads per continuously open panel in 30 days. It saves the layout
without live readings. A network failure marks remote widgets offline. Devices
refreshes the panel list with its existing fleet refresh while the editor is
open. A shop with no open screens or editor adds no scheduled work.

#### Optional shop network feed

A Guition panel sends `X-Panel-LAN: 1` on its authenticated feed request. Pantry
selects the first eligible sensor gateway in widget order that has advertised
a private HTTPS endpoint. It returns that address, the certificate authority
and a separate local bearer. The gateway receives only a verifier and the
measure and unit allowed at each widget position. Unassigned positions are
null. Grants name the panel and exact release. A gateway can serve only its
own active sensor bindings. It cannot publish, change timers or command hardware.

The [gateway setup](../../../../services/shop-gateway/README.md#local-readings-during-an-internet-outage)
is opt-in. It refreshes grants every 30 seconds, up to 86,400 requests per
enabled gateway in 30 days. A disconnected gateway cannot learn about new
revocations. It can use its last grants for up to 24 hours. Removing a panel
ends Pantry access immediately and takes effect locally at the next grant refresh
or expiry. Disabled gateways add no work.

A configured Guition polls that gateway about every five seconds between Pantry
reads. During a Pantry outage it hides remote equipment states and measurements
outside the local grant. A Wi-Fi outage hides all measurements. Browser panels
require Pantry for readings. The device needs an accurate clock to establish
HTTPS after a cold restart.

The Guition client uses ESPHome and LVGL. It makes HTTPS requests on a separate
task and keeps the token and layout in the device's nonvolatile storage.
It validates the complete layout before replacing the current one. It acknowledges
the revision after it saves the layout and timer state and requests an immediate
display refresh. A failed timer write keeps the change pending. The panel retries
after 15 seconds. A mismatched timer record cannot restore a different release.
While the panel waits for time after a restart, it disables timer taps.
After clock sync, a timer needs one valid deadline or one paused duration
for its ID, duration and release. A missing, duplicate or ambiguous record
shows **--:--** with **Reset**. Reset restores the initial duration without
starting the timer. Other valid timers continue. Pantry receives no new
acknowledgement until the panel saves the complete set. A previously applied
release retains its historical acknowledgement.
The acknowledgement cannot verify the physical LCD or touch controller.

The [publication journey](../../../../scripts/frontend-foundation/panel-publish-journey.js)
uses two browsers and a local Worker. Evidence is in `output/playwright/panel-publish/`.
The [gateway journey](../../../../workers/platform/tests/e2e/device-touchscreen.test.ts)
checks role boundaries, stale writes, scoped readings, token collection and revocation.

Run [the panel browser journey](../../../../scripts/frontend-foundation/panel-designer-journey.js)
with Playwright CLI on a fresh Portal dev session. It writes alignment, restored
draft, offline, stale, fault and alert screenshots to `output/playwright/`.

### Enrollment

1. An admin selects **Add gateway** and gives a name and a location. Pantry makes a
   gateway id (`dgw_…`) and a one-time code that ends after 15 minutes. It stores only
   the SHA-256 hash of the code.
2. The Portal shows one install command. `services/shop-gateway/install.sh` checks the
   SHA-256 of the binary and enrolls. The code works one time. It gives the credential
   `sgw1.<organisationId>.<gatewayId>.<secret>`. Pantry stores only the secret's hash.
3. The gateway opens one outbound WebSocket and sends `hello` with the devices it found.
4. Each new device is `pending` (`dev_…`). An admin confirms it with a name and a
   station. The Portal asks the admin to check the serial number. A confirm sends nothing
   to the gateway, so no machine moves.
5. A confirmed device is `active`. Only a Plan 24 bake run or the Register gives it work.

A later `hello` with other capabilities starts a new revision. The list hides a pending
gateway after one day and a revoked row after seven days, unless its result is unknown.

### The four facts and readiness

A row keeps four facts apart. A pause is a separate flag (`paused`, `pauseConfirmed`).

| Fact       | Values                                                                                         | Source                                                              |
| ---------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Enrollment | `pending`, `active`, `restricted`, `revoked`                                                   | `device_enrollment.state`                                           |
| Connection | `connected`, `quiet`, `offline`, `unknown`, `closed`, `never_connected`, `managed_by_provider` | The receipt time of the gateway's last message, and its open socket |
| Health     | `ok`, `warning`, `fault`, `not_reported`                                                       | The device, through its gateway                                     |
| Work       | `idle`, `reserved`, `running`, `result_unknown`                                                | The Plan 24 reserve and the gateway's cobot reports                 |

A gateway is `quiet` when its socket is closed or it is silent for more than 90 s, and
`offline` after 180 s. A device has its gateway's connection. It is `unknown` behind a
quiet or offline gateway, and `closed` when revoked. A Square terminal is
`managed_by_provider`. When nothing blocks it, its row says "Managed by Square".

`deviceReadiness` (`areas/devices/server/readiness.ts`) gives the one answer:

1. Blocked, in this order: work `result_unknown`; enrollment `revoked`, `pending` or
   `restricted`; a connection that is not `connected` (`connection_lost`); health
   `fault`; a pause. A `warning` does not block.
2. Work `reserved` or `running`: `busy`, with `taskRef` and `runRef`.
3. Otherwise `ready`. A camera or a device with no capabilities is `not_applicable`.

The Plan 24 reserve (`reserveDeviceWork` in `devices/work.ts`) reads the same answer, so
the page and dispatch cannot disagree. Telemetry can block work, but it cannot complete a
task. A row needs attention when a kitchen device is blocked (not revoked), an active
gateway is not connected or is below `DEVICE_GATEWAY_MINIMUM_VERSION` (`0.1.0`), a menu
screen or an enrolled shop Mac is not connected, or a payment terminal is blocked or has
a Square problem. `readDeviceList` (`devices/device-list.ts`) builds the list of the page
with this mark. "What needs me" (FND-12) reads the same list, so Today and the agent
name the same devices as the **Needs attention** filter.

### Observability and alerts

| Signal                    | From                                           | Stored in                                                                          | Kept for     |
| ------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------- | ------------ |
| Heartbeat                 | Gateway, every 30 s                            | The socket attachment, and `device_gateway.last_heard_at` at most every 5 minutes  | Latest value |
| Connection change         | `DeviceFleetActor`                             | `gateway_presence` (Actor SQLite) and a `device_event` row                         | 90 days      |
| Health change, fault      | Device, through its gateway                    | `device_enrollment` and a `device_event` row, only on a change                     | 90 days      |
| Samples                   | Gateway, every 60 s, or at each LoRaWAN uplink | `device_sample` (Actor SQLite), one value per measure in the minute of its reading | 7 days       |
| Person and agent commands | Platform                                       | A `device_event` row; its `event_id` is the receipt id                             | 90 days      |
| Snapshot images           | Camera, through its gateway                    | R2 `ARCHIVE` and `device_snapshot`                                                 | 7 days       |

| Alert kind             | Opens when                                                                                         | Slack card                                                                                                                    |
| ---------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `task_connection_lost` | A gateway is quiet or offline, and a device behind it has a reserved or running task               | At once                                                                                                                       |
| `task_device_fault`    | A device with a reserved or running task reports a fault                                           | At once                                                                                                                       |
| `task_result_unknown`  | A task result becomes unknown: an `indeterminate` report, a lost socket, or a revoke during a task | At once                                                                                                                       |
| `gateway_offline`      | A gateway is offline, in shop hours, and silent for the offline delay                              | After the delay: 5 minutes, or 1 to 120. The alert also needs `offline` (180 s), so a delay below 3 minutes acts as 3 minutes |
| `device_fault`         | A confirmed device that takes no task (a sensor, a camera) reports a fault                         | At once, at each hour                                                                                                         |
| `device_warning`       | The same device reports a warning                                                                  | After 5 minutes, at each hour, if the warning still stands. A warning that ends earlier makes no card                         |

- One subject has at most one open alert of each kind. One incident makes one Slack card,
  and its end updates that card. The card has its text and an **Open Devices** link
  (`slack/device-alert-card.ts`). The alert card controls no device. The Plan 24 bake
  run card has a **Pause** button, which reaches `runDeviceCommand`.
- A device that takes no task has at most one of `device_fault` and `device_warning`
  open, for its health and its fault code. The card holds the device's confirmed name
  and Pantry's own words for the code (`ABOVE_LIMIT`, `BELOW_LIMIT`, `DOOR_OPEN`,
  `OFFLINE`, `SILENT`, `BATTERY_LOW`), never the device's own text. A change of the code
  ends the incident and opens a new one with a new card, so a low battery that becomes
  silence reaches the shop again. A device reports its worst state only, so the card of
  a state that gave way to a worse or an equal one says only that the device reports a
  different problem. A fault or a warning that stands when a person confirms the device
  opens its alert then. When a person revokes a device or its gateway, each open health
  alert of the device ends, and its card says that the device was removed.
- A problem that started and ended while Pantry could not hear the gateway makes one card,
  which says from when to when it lasted, in the time zone of the shop hours, and that
  Pantry could not tell the shop at that time. With no saved shop hours, it says how long
  it lasted. A warning shorter than its 5 minutes makes no such card. The card of a problem
  that still stands gives its start when Pantry heard of it more than 60 s late. The alert
  and the activity line keep the true times.
- An alert that is due also wakes the private chats that watch it (`event_watch`, FND-12),
  with or without an operations channel. The delivery marks of an alert say what is told.
- `deliverOperationsCard` sends the card to the operations Slack channel through the
  Connector, which keeps the receipt. No agent turn takes part in the card. A send that fails in the
  Actor alarm or at a health report goes again after 60 s, and the Actor arms its alarm
  for the end of a warning's 5 minutes. A send that fails in a route command (confirm,
  revoke, settle) waits for the next alarm of that Actor, at most one day. With no operations
  channel, or when the incident ends first, no card goes.
- An admin sets the offline delay (**Alert times**). The shop hours come from the Hours
  & roster page (`shop_hours` and `shop_special_day`, Plan 102): a closed day or a special
  day counts too. With no saved shop hours, all hours are shop hours. Platform errors go
  to `traceWarn`.

### Sensors: Wi-Fi and LoRaWAN

- Sensors (fridge probes, door contacts, room sensors) reach one MQTT broker of the shop
  gateway, on port 1883 of the LAN, with the user name and password of `sensors.json` in
  its folder (`lorawan.json`, the old name, when there is no `sensors.json`). The broker,
  the ESPHome messages, the LoRaWAN decoders and the health rules are the library
  `crates/iot-sensors`, which knows nothing of Pantry; the gateway's `src/sensors.rs` maps
  its events to the protocol.
- A Wi-Fi sensor runs ESPHome firmware (`services/shop-gateway/esphome/`) and publishes
  each sensor's state on `<node>/sensor/<measure>/state`, and its connection on
  `<node>/status` (`online`; `offline` as its will and at its shutdown). The broker
  delivers a node's will when the node goes away without DISCONNECT. A node's temperature probe publishes under its
  `probes` name; a probe that cannot read sends `nan`, which is not a reading, so the
  sensor turns `SILENT` after its silence. A node sends each measure in its own message, so the
  library waits until all its measures came or two seconds passed, and then reports them
  in the order of `sensors.json`.
- **A Wi-Fi sensor needs no entry in `sensors.json`.** The broker takes the messages of
  each node that connects with its user name and password. A node that no file names is
  found at its first state: the library keeps it in `found-sensors.json` in the gateway's
  folder (at most 32, each with at most 8 measures), and the gateway sends a new hello,
  so the sensor waits on the Devices page under its node name ("Kiji fridge" for
  `kiji-fridge`). Its reports wait for Pantry's welcome to that hello. Each measure that
  the node sends is one of its readings, in the order in which they first came:
  `humidity` in %, `pressure` in hPa, each other one a temperature in °C. A start of the
  gateway knows the found sensors before they send, so a board that stays silent is
  `SILENT`. An entry of `sensors.json` for the same node replaces a found sensor.
  `"discover": false` in `sensors.json` stops it, and a broker with no user name finds
  no sensor.
- A LoRaWAN sensor sends by radio to the shop's LoRaWAN gateway. Its network server
  (ChirpStack, for example on a SenseCAP M2) publishes the uplink events
  (`application/+/device/+/event/up`) to the same broker. The library decodes each
  uplink's bytes itself, so the network server needs no codec. It decodes the SenseCAP
  S2101 and S2107 and the Milesight EM300-TH and EM300-MCS, as the makers' own decoders
  do.
- Each sensor of `sensors.json` and each found sensor is a device of kind `other`. A Wi-Fi sensor has the model
  "ESPHome (Wi-Fi)" and its node name as the serial (`esphome:<node>` as its source key);
  a LoRaWAN sensor has its model and its DevEUI as the serial (`lorawan:<deveui>`). A
  person confirms it as any other device. Each reading becomes a sample, the most
  important first: `door` for the EM300-MCS (1 open, 0 closed, unit `open`), then
  `temperature` and `humidity`, or the probe names of `sensors.json` in their order (`°C`,
  `%`, `hPa`). The Actor keeps each sample's place in its device's measures of one
  message (`device_sample.position`, schema version 6).
- The gateway judges the health, and sends a report only when it changes. A reading past
  a limit of `sensors.json` for its minutes is a fault (`ABOVE_LIMIT`, `BELOW_LIMIT`), and
  a door open for its minutes is a fault (`DOOR_OPEN`). The minutes count between the
  sensor's own reading times. A Wi-Fi sensor that shuts down or loses its connection is a
  warning at once (`OFFLINE`). A sensor silent for its silence (5 minutes for Wi-Fi, 35 for
  LoRaWAN, or its own `silentMinutes`) is a warning (`SILENT`), and a battery under 20 %
  is a warning (`BATTERY_LOW`).
- **Limits.** An admin sets the limits of a confirmed device that takes no task in its
  **Limits** on the Devices page: for each measure a value above or below with the
  minutes that a reading must stay past it (at most 8, one for each side of a measure),
  and for a door the minutes that it may stay open. Pantry holds them
  (`device_enrollment.limits_json`) and sends them to the device's gateway
  (`sensor_limits_set`), at once and again after a hello when the gateway reports other
  limits. The gateway keeps them in `sensor-limits.json` in its folder and judges with
  them, also with no connection to Pantry. The page says that the limits are not in
  force until the gateway reports them (`sensor_limits`); an older gateway never does.
  A gateway's `sensors.json` can give a sensor its first limits: Pantry asks for them
  after its welcome (`sensor_limits_read`) and takes them as the record when it holds
  none, so the page shows each limit that is in force. Limits that the page cannot hold
  stay the gateway's own. An operator reads the limits, and a viewer does not: a limit
  names a measure in the gateway's words. An operator can ask the agent for new limits:
  the operation has a decide role (FND-12), so an owner or an admin decides the card.
- **A removed sensor.** When a person revokes a device that takes no task, Pantry tells
  its gateway (`sensor_forget`), at once and again after each hello that still names the
  device. The gateway forgets a sensor that it found: it leaves the board unread, also
  after a start, so the board is not found again. A sensor of `sensors.json` stays until
  a person takes it out of the file. The Actor keeps no sample of a revoked device.
- A fault shows on the Devices page as **Needs attention**, and it reaches the
  operations Slack channel at once, at each hour (`device_fault`). A warning reaches
  Slack when it stands for 5 minutes (`device_warning`), so a Wi-Fi sensor that drops
  and returns makes no card. No sensor alert reaches Slack while the gateway is offline:
  only its own `gateway_offline` alert tells the shop, in shop hours.
- **An outage.** The gateway reads and judges its sensors also with no connection
  (`crates/shop-gateway/src/backlog.rs`). It keeps each change of health with its time (at
  most 32 for each sensor; the oldest warning goes first) and the last readings of each
  sensor in each minute (at most 20,000, which is about 13 days of one sensor; the oldest
  goes first). It sends them after the next welcome, each with its age. It keeps them in
  memory only, so a start of the gateway in the outage loses them. It asks Pantry with a
  WebSocket ping at each heartbeat, and it takes a line with no answer for 75 s as lost.
  It drops a kept message only when a later ping was answered, so a message that went into
  a dead line goes again. Pantry applies a report that it already has to nothing.
- `pnpm --filter @kiji-kinetics/iot-sensors-simulator demo` plays the network server and
  one ESPHome node on the gateway's computer, with no radio and no board (the gateway
  README). The journeys `device-lorawan-sensors` and `device-wifi-sensors` prove both
  paths through the real gateway, and `device-sensor-discovery` proves a Wi-Fi sensor
  with no entry in `sensors.json`. `device-sensor-outage` cuts the line of the real
  gateway while a fridge passes its limit and cools down.

### Cameras

- Snapshots are off for each Organisation until an admin turns them on
  (`device_camera_policy`). A camera sends one still JPEG on a fault or when a person
  asks. Pantry keeps no live or recorded video. Reads of an image stop after 7 days. The
  daily upkeep of the Actor deletes the image, so it can stay about 8 days, and only
  while that Actor knows a gateway.
- A new fault on a device asks each active camera at the same station, behind a gateway
  of the same location. The gateway uploads the image within 2 minutes, for its own
  camera only. Pantry refuses an image above 1 MiB or an image that is not a JPEG.
- An admin or an owner sees snapshots. An operator needs a grant on `device.camera.read`.
  The catalogue checks this grant before it lists the capture action. A grant to a
  conversation alone does not let an operator read snapshot history or take a picture.

### Agents

The two read tools are in `areas/devices/server/agent-tools/devices/`. A turn offers a
tool when it holds the capability. No image reaches a model.

| Tool                   | Capability           | What it does                                                                                                                                                                                                                                                                                                                     |
| ---------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `device_read`          | `device.read`        | Gateways, kitchen devices and shop Macs, as the page shows them, with the serial number of a device. Fault text (`deviceSaid`), the spans of the last 24 hours (`last24Hours`), each measure of the last hour (`readings`) and a sensor's limits only when the person who asked is an operator or higher. No Mac network address |
| `device_snapshot_read` | `device.camera.read` | The time and reason of each snapshot, with no image and no id of an image. The requester must also have access to snapshots on the Devices page                                                                                                                                                                                  |

### The changes

Each change of the Devices page is an operation (FND-12) in
`areas/devices/server/operations/`. The page and the agent ask for the same step, with the
same checks, and the gate writes one line of the activity. The tool of an operation has its
id with `_` for the dot, such as `device_pause`.

| Operation                   | Capability              | Lowest role | Level | Who decides when the agent asks      | What it does                                                                                             |
| --------------------------- | ----------------------- | ----------- | ----: | ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `device.pause`              | `device.pause`          | Operator    |     1 | Nobody: it runs at once              | Stops new work on one device and asks its gateway to pause. `device.resume` takes it back                |
| `device.resume`             | `device.resume`         | Operator    |     3 | Each person with the role, on a card | Ends the pause. A machine can start after it, so no spoken phrase decides it                             |
| `device.restrict`           | `device.change`         | Operator    |     2 | The person who asked                 | The device takes no task, with a reason that each member reads                                           |
| `device.restriction_lift`   | `device.change`         | Admin       |     2 | The person who asked                 | The device takes tasks again                                                                             |
| `device.rename`             | `device.change`         | Operator    |     2 | The person who asked                 | A new name for a gateway or a device                                                                     |
| `device.station_set`        | `device.change`         | Admin       |     2 | The person who asked                 | Another station for a confirmed device                                                                   |
| `device.confirm`            | `device.change`         | Admin       |     2 | The person who asked                 | Confirms a found device with a name and a station. The card shows its model and its serial number        |
| `device.result_check`       | `device.change`         | Operator    |     3 | Each person with the role, on a card | Marks an unknown task result as checked, so that the device takes work again                             |
| `device.revoke`             | `device.change`         | Admin       |     3 | Each person with the role, on a card | Removes a gateway or a device for good. The card of a gateway counts the devices behind it               |
| `device.limits_set`         | `device.change`         | Operator    |     3 | Each owner and admin, on a card      | Replaces the limits of a confirmed sensor. An operator asks, and an owner or an admin decides            |
| `device_alert_settings.set` | `device.change`         | Admin       |     2 | The person who asked                 | The offline delay of the alerts                                                                          |
| `device_camera_policy.set`  | `device.change`         | Admin       |     3 | Each person with the role, on a card | Turns the camera snapshots on or off                                                                     |
| `device_snapshot.take`      | `device.camera.capture` | Operator    |     2 | The person who asked                 | Asks one camera for one image. The person needs the snapshot access of the page. The answer has no image |

- A pause has level 1: it stops work, and a resume gives the state back exactly. Each
  other step waits for a person, because it starts work, widens or removes access, changes
  a mapping or changes when a fridge is a fault.
- A step that the record does not take now gets no card: the tool answers with the reason
  in words (`deviceCommandOpen` in `devices/commands.ts`).
- A name, a reason and the measure of a limit are text of a person or of a device. On a
  card they are values that are marked as written, never labels.
- The start of a gateway enrollment is not an operation. Its answer holds a one-time code,
  which only the page of the admin shows. An agent sends the person to the Devices page.
- An Organisation can set `device.pause`, `device.resume`, `device.change` and `device.camera.capture` to
  "with approval" (FND-06). Then each step waits for a person with the role.

### What an agent reads

An agent and the page route of a read use the reads of FND-12 in
`areas/devices/server/reads/`. They write nothing.

| Read                         | Lowest role | What it gives                                                                                                                                                    |
| ---------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `device_alarms.read`         | Operator    | The alerts that were open at a time of a window (92 days at most), of one device or of all: the kind, the text, and when each one opened and closed              |
| `device_activity.read`       | Operator    | The changes of one gateway or device in a window (32 days at most), and its measures: the latest value, and the lowest and highest value of 12 parts of a window |
| `device_alert_settings.read` | Viewer      | The offline delay, whether an offline alert waits for the shop hours, the wait of a warning, and whether cameras may take pictures                               |

- `device_read` gives the devices, their state now and their limits. The reads above do
  not repeat them.
- An id that the shop does not have answers `missing`. If the `DeviceFleetActor` does not
  answer for the measures, the read answers `unavailable`, not an empty list.
- Each name and each text of a device counts as written outside the Organisation.
- No read gives a camera picture. `device_snapshot_read` gives its time and its reason,
  and a person looks at the picture on the Devices page.

## Contracts

- Regional D1 (`workers/platform/migrations-regional/0001_current_schema.sql`):
  `device_gateway`, `device_enrollment`, `device_event`, `device_alert`,
  `device_alert_setting`, `device_camera_policy` and `device_snapshot`.
- `DeviceFleetActor` (`areas/devices/server/actors/device-fleet.ts`): one for each
  Organisation and location, named `device_fleet:<organisationId>:<locationId>` and
  placed with the Organisation (`devices/contract/fleet-stub.ts`). Its SQLite tables
  (`device-fleet-schema.ts`) are `device_fleet_scope`, `gateway_presence`,
  `device_sample`, `fleet_upkeep` and `device_command`. Plans 90 and 24 add task tables.
- TypeBox contracts in `packages/control-api/src/`: `devices.ts` (page views),
  `device-gateway.ts` (the protocol), `device-cobot.ts` (Plan 24), `device-shapes.ts`.
- The gateway: `crates/shop-gateway` (Rust, for macOS on Apple silicon and ARM and x86
  Linux) and `services/shop-gateway/README.md`. A production Platform upload refuses a
  Portal build without the three builds, or with builds whose record (`source.json`)
  names other gateway source than the release (`check-pack.mjs`, `builds.mjs`).
- The gateway protocol (`device-gateway.ts`) has no shell, no file transfer and no raw
  motion command. This area owns `hello`, `heartbeat`, `health`, `samples`, `ack` and
  `sensor_limits` from the gateway, and `welcome`, `pause`, `resume`, `snapshot`,
  `refused`, `sensor_limits_read`, `sensor_limits_set` and `sensor_forget` to it. A
  gateway ignores a message type that it does not know, and it reports its limits only
  when Pantry asks.
- **Late reports.** A health report and a sample can have an age, `agoMs`: how long ago the
  gateway saw it. Pantry subtracts it from the time of arrival, so the clock of the shop's
  computer does not matter. With no age, the report is of now. A gateway sends an age only
  after a `welcome` with `lateReports: true`. An older Pantry gives no such welcome, and it
  gets only the state of now and samples with no age. A sample older than 7 days is
  dropped. A health report that is not newer than the device's record changes nothing,
  except the last one of a message, which is the state of now.
- COM-04 owns the `terminal_*` messages, and CAFE-01 owns `printer_result`, `receipt_print`
  and `cash_drawer_kick`. Plan 24 owns the `cobot_*` messages and `stop`.
- A message is at most 64 KiB, and a `hello` lists at most 64 devices. A message that
  fails the parse closes the socket (1008). A report about a key that the gateway does
  not hold gets `refused`. A newer socket closes the older one (4001). A revoke closes it
  with 4403, and the gateway stops. The Actor closes a socket that is silent for 180 s.
- The gateway routes (`devices/gateway-routes.ts`): `POST /v1/device-gateways/enroll`
  exchanges the code. The credential works only on `GET /v1/device-gateways/socket` and
  `POST /v1/device-gateways/snapshots/:id`.

The control routes (`areas/devices/server/control/routes/devices.ts`) are under
`/v1/control/organisations/:id/devices`:

| Route                                              | Role                          | Purpose                                                                                              |
| -------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET`                                              | Viewer                        | The list of all kinds                                                                                |
| `GET /alert-settings`                              | Viewer                        | Read the offline delay                                                                               |
| `POST /gateways`                                   | Admin                         | Start an enrollment: the code and the install command                                                |
| `GET /:id/snapshots`, `GET /snapshots/:snapshotId` | Operator with snapshot access | List and read images                                                                                 |
| `GET /history`                                     | Operator                      | For each gateway and kitchen device: the spans of the last 24 hours and one measure of the last hour |
| `GET /:id/activity`                                | Operator                      | The newest 50 events and 240 samples                                                                 |

Each change goes through `POST …/operations/:operation` (FND-12), not through a route of
this area.

`runDeviceCommand` (`devices/commands.ts`) is the one command path for the operations of
this area, the configuration drafts that waited before the operations (the
`deviceCommands` port) and the Plan 24 bake runs. The gate checks the role of an
operation. A draft checks `roleMayOperate`. A bake run uses no role map. The same key of a
call gives the same receipt. The capabilities `device.read`, `device.pause`, `device.resume`,
`device.change`, `device.camera.capture` and `device.camera.read` are in
`foundation/authority/authorization/capability-catalogue.ts`. An agent can ask for each
in the permission prompt. Each needs `scripts/capability-policy-backfill-sql.mjs`. An
agent read enters the turn under the `device_fleet` information-flow source label.

## Rules and limits

| Action                                            | Viewer | Operator                          | Admin and owner          | Agent                                                                                             |
| ------------------------------------------------- | ------ | --------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------- |
| See the list, readiness and last heard            | Yes    | Yes                               | Yes                      | `device_read`                                                                                     |
| See activity, history and a device's fault text   | No     | Yes                               | Yes                      | Fault text and history if the person who asked is an operator                                     |
| See a Mac's private address                       | No     | No                                | Yes                      | No                                                                                                |
| Rename a gateway or a device                      | No     | Yes                               | Yes                      | `device_rename`, with a card                                                                      |
| Request a pause                                   | No     | Yes                               | Yes                      | `device_pause`, at once                                                                           |
| Resume after a pause                              | No     | Yes, with a confirmation          | Yes, with a confirmation | `device_resume`, with a card for the role                                                         |
| Restrict a device, with a reason                  | No     | Yes                               | Yes                      | `device_restrict`, with a card                                                                    |
| Mark an unknown task result as checked (`settle`) | No     | Yes                               | Yes                      | `device_result_check`, with a card for the role                                                   |
| Confirm or move a device, lift a restriction      | No     | No                                | Yes                      | With a card, for an admin or the owner who asked                                                  |
| Start a gateway enrollment                        | No     | No                                | Yes                      | No: the code shows only on the page                                                               |
| Revoke a gateway or a device                      | No     | No                                | Yes, with a confirmation | `device_revoke`, with a card for the role                                                         |
| Set a sensor's limits                             | No     | No (reads them)                   | Yes                      | `device_limits_set`: an operator or a higher role asks, and an owner or an admin decides the card |
| Set alert times, turn snapshots on or off         | No     | No                                | Yes                      | With a card, for an admin or the owner who asked                                                  |
| Ask for and see a camera snapshot                 | No     | With a `device.camera.read` grant | Yes                      | Asks with a card. It gets the time and the reason only                                            |
| Raw motion, safety functions, emergency stop      | No     | No                                | No                       | No                                                                                                |

| Time limit                        | Value         | Constant                                                                    |
| --------------------------------- | ------------- | --------------------------------------------------------------------------- |
| One-time code                     | 15 minutes    | `DEVICE_GATEWAY_CODE_TTL_MS`                                                |
| Quiet, offline                    | 90 s, 180 s   | `DEVICE_CONNECTION_QUIET_MS`, `DEVICE_CONNECTION_OFFLINE_MS`                |
| D1 summary of the last heard time | 5 minutes     | `SUMMARY_INTERVAL_MS`                                                       |
| Event, sample, snapshot retention | 90, 7, 7 days | `DEVICE_EVENT_RETENTION_MS`, `SAMPLE_RETENTION_MS`, `SNAPSHOT_RETENTION_MS` |
| Settled pause and resume commands | 7 days        | `SETTLED_RETENTION_MS`                                                      |

The Actor deletes old rows one time a day. While it knows a gateway, its alarm wakes it
at least one time a day for this work. A heartbeat writes only the 5-minute D1 summary.

- **Device text is untrusted.** `devices/store.ts` removes control characters from the
  names, models, labels and fault text that a gateway sends. Sample names and units go
  into Actor SQLite as sent. A fault code is at most 16 characters (`A-Z`, `0-9`, `_`,
  `-`), and a fault text 500. The page shows fault text in quotation marks, and a viewer
  never reads it. `device_read` marks the name, the model, `deviceSaid`,
  the serial, the name and unit of a reading and the measure of a limit as untrusted. The
  description of each operation tells the agent to act only when a person asks.
- **Revocation.** A revoke of a gateway also revokes its devices. A reserved or running
  task becomes `result_unknown`. The revoke clears the credential hash, so each new
  connection is refused. Pantry asks the Actor to close the socket at once. If that call
  fails, the socket closes at its next D1 summary (every 5 minutes).
- **End of an Organisation.** The archive cleanup revokes each gateway and its devices
  (`revokeOrganisationDevicesStatements` in `devices/store.ts`). `devices/purge.ts`
  erases each fleet Actor. The purge deletes the snapshot images with their R2 prefix
  `device-snapshots` (`PURGE_R2_PREFIXES`).
- **Plan 24** owns cobot dispatch and receipts. It meets Devices in
  `areas/kitchen/server/bakes/run-ports.ts`, through the `bakeParts` port that the
  Worker registers: the reserve, the Work fact, the
  pause, resume and settle commands for a run's cobots, and the dispatch ledger
  (`device-fleet-cobot.ts`). The Actor forwards reports, clocks, faults, lost sockets and
  revokes to the run. For an unknown result, it sends `cobot_inquire`, not the task.
- **CAFE-01** owns the counter receipt, and **COM-04** the LAN payment terminal. The Register
  prints on the first active `receipt_printer` that an admin confirmed, behind an active
  gateway of its location (`#boundPrinter` in `actors/device-fleet.ts`).
  `actors/device-fleet-printer.ts` keeps the print jobs. The Register does not read
  `deviceReadiness`: a paused or faulted printer still prints. A pause stops only Plan 24
  dispatch.
- Menu screens (Plan 40B), shop Macs (Plans 82 and 82C) and Square terminals keep their
  records and pages. The Devices page only reads them.
- **Out of scope:** firmware updates; a VPN, private DNS and network rules for each
  device; live or recorded video and loss prevention; fleet optimization across sites.
  Repair access uses Cloudflare Tunnel with Access, not the Portal
  ([runbook](../../../runbooks/shop-gateway-repair-access.md)).

## Open work

- No controller of a real arm exists: the `cobot` adapter talks only to the simulator.
  [Plan 160](../../../gantry/plan-160-fairino-fr5-bridge.md) plans a bridge to a
  FAIRINO FR5.
- The gateway has no camera adapter: only a `--simulate` file sends an image. It has
  adapters for cobots, the oven and the receipt printer. Its LAN payment terminal
  adapter is a simulation. For another device, it answers a pause with `done` only.
- Only the sensor adapter reports real samples. The readings that a LoRaWAN sensor stores
  itself, while it cannot reach the shop's LoRaWAN gateway, are skipped.
- What the gateway saw in an outage is in its memory only: a start of the gateway or a
  power cut in the outage loses it. The other adapters (the cobot, the oven) report only
  with a connection.
- An offline gateway outside shop hours tells nobody, also when its sensors watch a
  fridge: a power cut at night reaches Slack only when the shop opens.
- A person adds a LoRaWAN sensor in the gateway's `sensors.json`, not on the Devices
  page: its model decides how its bytes are read.
- A revoked device cannot return under the same source key behind its gateway. A person
  gives a removed Wi-Fi board a new node name to use it again.
- [Plan 150](../../../gantry/plan-150-lorawan-sensors.md) plans a `sensor` kind, the
  readings that a LoRaWAN sensor stores, and a field test.
- Only `station_bakery` and `station_bar` exist. A location is a name of at most 64
  letters, digits, spaces, `_` and `-`, with no location table.
- The drawer names the run with no link, and the `task_result_unknown` card links only
  to the Devices page.
- The strip of the last 24 hours has no span for a task: a task has a start event and no
  end event. A span before the first recorded change of the period comes from that change
  (a resume means a pause before it); only a fault reads the event before the period.
- The role dialog sends no request. Pantry has no record for a request to change a role.
- Roles are Organisation roles. Grants for one location (Plan 85 D8) are not built.

## Sources

- Plan 85. Where it differs from the code, this
  spec follows the code. Its evidence in the archive:
  [Phase 1](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-85-phase-1.md),
  [Phases 2 to 4](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-85-phases-2-4.md),
  [Phase 5](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-85-phase-5.md).
  The boundary: the cobot bake path (formerly Plan 24).
- E2E journeys in `workers/platform/tests/e2e/`: `devices-page.test.ts`,
  `device-fleet.test.ts`, `device-agent.test.ts`, `device-fleet-camera.test.ts`,
  `device-commands.test.ts`, `device-fleet-end.test.ts`,
  `device-lorawan-sensors.test.ts` and `device-sensor-outage.test.ts`.
