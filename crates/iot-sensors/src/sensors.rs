//! The sensors of `lorawan.json`: their readings and their health.
//!
//! Each uplink becomes readings, the most important first: `door` for a door
//! contact (1 open, 0 closed, unit `open`), then `temperature` and `humidity`,
//! or the probe names of `lorawan.json` in their order for a multi-probe
//! sensor. Pantry shows the first reading of a sensor on its row. The health of a sensor
//! changes on these rules: a reading past a limit for its minutes is a fault
//! (`ABOVE_LIMIT`, `BELOW_LIMIT`), a door open for its minutes is a fault
//! (`DOOR_OPEN`), a sensor that sends nothing for its silence is a warning
//! (`SILENT`), and a battery under 20 % is a warning (`BATTERY_LOW`). A limit's
//! minutes count between the sensor's own uplink times, so a late or replayed
//! uplink cannot raise a fault at once. Each text stays the same while its
//! state lasts, so a change of health is one event.
//!
//! ```json
//! {
//!   "listen": { "username": "pantry", "password": "…" },
//!   "sensors": [
//!     { "devEui": "2CF7F1C0610000A1", "model": "sensecap-s2107",
//!       "name": "Cold units", "probes": ["fridge", "freezer"],
//!       "limits": [{ "measure": "fridge", "above": 10, "minutes": 15 },
//!                  { "measure": "freezer", "above": -15, "minutes": 15 }] },
//!     { "devEui": "24E124136B000001", "model": "milesight-em300-mcs",
//!       "name": "Fridge door", "doorOpenMinutes": 5 }
//!   ]
//! }
//! ```
//!
//! `listen` holds the broker's user name and password, which the network
//! server's MQTT settings repeat; it may also give `host` (default every
//! address), `port` (1883) and `topic`. A sensor may give its own
//! `silentMinutes` (default 35, or the file's `silentMinutes`).

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::sync::mpsc::{Receiver, channel};
use std::time::Instant;

use serde::Deserialize;

use crate::broker::{self, Delivery, Listen};
use crate::payload::{Model, decode};
use crate::uplink;

/// ChirpStack v4 publishes each uplink of each application here.
const DEFAULT_TOPIC: &str = "application/+/device/+/event/up";
/// Every address of this computer, so that the LoRaWAN gateway reaches it.
const DEFAULT_HOST: &str = "0.0.0.0";
const DEFAULT_PORT: u16 = 1883;
/// Sensors send every 10 minutes by default, so this allows three lost uplinks.
const DEFAULT_SILENT_MINUTES: f64 = 35.0;
const LOW_BATTERY_PERCENT: f64 = 20.0;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LorawanFile {
    #[serde(default)]
    listen: ListenFile,
    #[serde(default)]
    sensors: Vec<SensorFile>,
    silent_minutes: Option<f64>,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ListenFile {
    host: Option<String>,
    port: Option<u16>,
    username: Option<String>,
    password: Option<String>,
    topic: Option<String>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SensorFile {
    dev_eui: String,
    model: Model,
    name: String,
    /// The measure names of a multi-probe sensor's channels, in order.
    #[serde(default)]
    probes: Vec<String>,
    #[serde(default)]
    limits: Vec<Limit>,
    /// A door open for this long is a fault.
    door_open_minutes: Option<f64>,
    /// This sensor's own silence before a warning, for a model that sends
    /// less often.
    silent_minutes: Option<f64>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Limit {
    measure: String,
    above: Option<f64>,
    below: Option<f64>,
    /// How long the reading must stay past the limit. 0 judges each reading.
    #[serde(default)]
    minutes: f64,
}

/// A sensor as `lorawan.json` names it.
#[derive(Clone, Debug)]
pub struct SensorInfo {
    /// The DevEUI in lower-case hexadecimal.
    pub dev_eui: String,
    pub name: String,
    pub model: Model,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum HealthState {
    Ok,
    Warning,
    Fault,
    /// No uplink yet.
    NotReported,
}

impl HealthState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ok => "ok",
            Self::Warning => "warning",
            Self::Fault => "fault",
            Self::NotReported => "not_reported",
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Health {
    pub state: HealthState,
    /// `ABOVE_LIMIT`, `BELOW_LIMIT`, `DOOR_OPEN`, `SILENT` or `BATTERY_LOW`.
    pub code: Option<&'static str>,
    pub text: Option<String>,
}

/// The reading of a door contact: 1 while the door is open, 0 when it is closed.
pub const DOOR: &str = "door";
/// The unit of an open-or-closed reading.
pub const DOOR_UNIT: &str = "open";

#[derive(Debug, PartialEq)]
pub enum Event {
    /// One measure of one uplink.
    Reading {
        dev_eui: String,
        measure: String,
        value: f64,
        unit: &'static str,
    },
    /// A sensor's health changed.
    Health { dev_eui: String, health: Health },
    /// An uplink that is not a reading, and why.
    Skipped { topic: String, reason: String },
}

/// From the first to the latest uplink of a state, in uplink time (seconds).
#[derive(Clone, Copy)]
struct Span {
    since: f64,
    latest: f64,
}

impl Span {
    fn extend(span: Option<Span>, at: f64) -> Span {
        span.map_or(
            Span {
                since: at,
                latest: at,
            },
            |span| Span {
                since: span.since,
                latest: at.max(span.latest),
            },
        )
    }

    fn minutes(self) -> f64 {
        (self.latest - self.since) / 60.0
    }
}

struct Sensor {
    file: SensorFile,
    /// The last uplink's arrival, for a silent sensor.
    last_heard: Option<Instant>,
    /// For each limit, the uplinks since when it has been past.
    past: BTreeMap<usize, Span>,
    /// The uplinks since when the door has been open.
    open: Option<Span>,
    battery: Option<f64>,
    /// The health of the last event, or of the last `health_now`.
    told: Option<Health>,
}

pub struct Sensors {
    sensors: Vec<Sensor>,
    deliveries: Receiver<Delivery>,
    started: Instant,
    silent_minutes: f64,
}

impl Sensors {
    /// Reads `lorawan.json` in `folder` and starts its broker. None when the
    /// folder has no such file.
    pub fn from_folder(folder: &Path) -> Result<Option<Self>, String> {
        let path = folder.join("lorawan.json");
        let text = match fs::read_to_string(&path) {
            Ok(text) => text,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(format!("{}: {error}", path.display())),
        };
        Self::start(&text)
            .map(Some)
            .map_err(|error| format!("{}: {error}", path.display()))
    }

    /// Starts the broker of one `lorawan.json` text.
    pub fn start(json: &str) -> Result<Self, String> {
        let file: LorawanFile = serde_json::from_str(json).map_err(|error| error.to_string())?;
        let mut sensors = Vec::new();
        for sensor in file.sensors {
            let dev_eui = sensor.dev_eui.to_ascii_lowercase();
            if dev_eui.len() != 16 || !dev_eui.chars().all(|c| c.is_ascii_hexdigit()) {
                return Err(format!(
                    "the devEui {} is not 16 hexadecimal digits",
                    sensor.dev_eui
                ));
            }
            sensors.push(Sensor {
                file: SensorFile { dev_eui, ..sensor },
                last_heard: None,
                past: BTreeMap::new(),
                open: None,
                battery: None,
                told: None,
            });
        }
        if file.listen.username.is_none() {
            eprintln!(
                "lorawan.json gives the broker no user name: any computer on the LAN can send readings."
            );
        }
        let (sender, deliveries) = channel();
        broker::spawn(
            Listen {
                host: file.listen.host.unwrap_or_else(|| DEFAULT_HOST.to_string()),
                port: file.listen.port.unwrap_or(DEFAULT_PORT),
                username: file.listen.username,
                password: file.listen.password,
                topic: file
                    .listen
                    .topic
                    .unwrap_or_else(|| DEFAULT_TOPIC.to_string()),
            },
            sender,
        );
        Ok(Self {
            sensors,
            deliveries,
            started: Instant::now(),
            silent_minutes: file.silent_minutes.unwrap_or(DEFAULT_SILENT_MINUTES),
        })
    }

    pub fn sensors(&self) -> Vec<SensorInfo> {
        self.sensors
            .iter()
            .map(|sensor| SensorInfo {
                dev_eui: sensor.file.dev_eui.clone(),
                name: sensor.file.name.clone(),
                model: sensor.file.model,
            })
            .collect()
    }

    /// Each sensor's health now, for a program that must learn the whole
    /// state again (after a reconnect, for example).
    pub fn health_now(&mut self) -> Vec<(String, Health)> {
        self.health_changes(true)
    }

    /// The readings of each uplink since the last poll, then each change of
    /// health.
    pub fn poll(&mut self) -> Vec<Event> {
        let arrived: Vec<Delivery> = self.deliveries.try_iter().collect();
        let mut events = Vec::new();
        for delivery in arrived {
            if let Err(reason) = self.apply(&delivery.payload, &mut events) {
                events.push(Event::Skipped {
                    topic: delivery.topic,
                    reason,
                });
            }
        }
        events.extend(
            self.health_changes(false)
                .into_iter()
                .map(|(dev_eui, health)| Event::Health { dev_eui, health }),
        );
        events
    }

    /// Each sensor's health (`all`), or each one that changed since it was
    /// last told.
    fn health_changes(&mut self, all: bool) -> Vec<(String, Health)> {
        let now = Instant::now();
        let mut changes = Vec::new();
        for sensor in &mut self.sensors {
            let health = sensor.health(now, self.started, self.silent_minutes);
            if all || sensor.told.as_ref() != Some(&health) {
                changes.push((sensor.file.dev_eui.clone(), health.clone()));
                sensor.told = Some(health);
            }
        }
        changes
    }

    /// The readings of one uplink event, after the sensor's state.
    fn apply(&mut self, json: &[u8], events: &mut Vec<Event>) -> Result<(), String> {
        let uplink = uplink::parse(json)?;
        let Some(sensor) = self
            .sensors
            .iter_mut()
            .find(|sensor| sensor.file.dev_eui == uplink.dev_eui)
        else {
            return Err(format!(
                "the device {} is not in lorawan.json",
                uplink.dev_eui
            ));
        };
        let decoded = decode(sensor.file.model, &uplink.bytes)?;
        let at = uplink.at;
        sensor.last_heard = Some(Instant::now());
        if let Some(battery) = decoded.battery {
            sensor.battery = Some(battery);
        }
        if let Some(open) = decoded.door_open {
            sensor.open = open.then(|| Span::extend(sensor.open, at));
            events.push(Event::Reading {
                dev_eui: uplink.dev_eui.clone(),
                measure: DOOR.to_string(),
                value: if open { 1.0 } else { 0.0 },
                unit: DOOR_UNIT,
            });
        }
        for reading in decoded.readings {
            let measure = match reading.channel {
                Some(index) => sensor
                    .file
                    .probes
                    .get(index)
                    .cloned()
                    .unwrap_or_else(|| format!("probe_{}", index + 1)),
                None => reading.name.to_string(),
            };
            for (index, limit) in sensor.file.limits.iter().enumerate() {
                if limit.measure != measure {
                    continue;
                }
                let past = limit.above.is_some_and(|above| reading.value > above)
                    || limit.below.is_some_and(|below| reading.value < below);
                if past {
                    let span = Span::extend(sensor.past.get(&index).copied(), at);
                    sensor.past.insert(index, span);
                } else {
                    sensor.past.remove(&index);
                }
            }
            events.push(Event::Reading {
                dev_eui: uplink.dev_eui.clone(),
                measure,
                value: reading.value,
                unit: reading.unit,
            });
        }
        Ok(())
    }
}

impl Sensor {
    fn health(&self, now: Instant, started: Instant, silent_minutes: f64) -> Health {
        for (index, limit) in self.file.limits.iter().enumerate() {
            let Some(span) = self.past.get(&index).copied() else {
                continue;
            };
            if span.minutes() + 1e-9 < limit.minutes {
                continue;
            }
            let unit = Model::unit_of(&limit.measure);
            let (code, side, bound) = match (limit.above, limit.below) {
                (Some(above), _) => ("ABOVE_LIMIT", "above", above),
                (None, Some(below)) => ("BELOW_LIMIT", "below", below),
                (None, None) => continue,
            };
            return fault(
                code,
                format!(
                    "{} reads {side} {} {unit} for {} minutes or more.",
                    capitalised(&limit.measure),
                    round_tenth(bound),
                    round_tenth(limit.minutes)
                ),
            );
        }
        if let (Some(span), Some(minutes)) = (self.open, self.file.door_open_minutes)
            && span.minutes() + 1e-9 >= minutes
        {
            return fault(
                "DOOR_OPEN",
                format!(
                    "The door is open for {} minutes or more.",
                    round_tenth(minutes)
                ),
            );
        }
        let silent_minutes = self.file.silent_minutes.unwrap_or(silent_minutes);
        let quiet = now.duration_since(self.last_heard.unwrap_or(started));
        if quiet.as_secs_f64() >= silent_minutes * 60.0 {
            return warning(
                "SILENT",
                format!(
                    "No reading for {} minutes or more.",
                    round_tenth(silent_minutes)
                ),
            );
        }
        if self
            .battery
            .is_some_and(|battery| battery < LOW_BATTERY_PERCENT)
        {
            return warning(
                "BATTERY_LOW",
                format!("The battery is under {LOW_BATTERY_PERCENT}%."),
            );
        }
        Health {
            state: if self.last_heard.is_none() {
                HealthState::NotReported
            } else {
                HealthState::Ok
            },
            code: None,
            text: None,
        }
    }
}

fn fault(code: &'static str, text: String) -> Health {
    Health {
        state: HealthState::Fault,
        code: Some(code),
        text: Some(text),
    }
}

fn warning(code: &'static str, text: String) -> Health {
    Health {
        state: HealthState::Warning,
        code: Some(code),
        text: Some(text),
    }
}

fn capitalised(text: &str) -> String {
    let spaced = text.replace('_', " ");
    let mut letters = spaced.chars();
    letters
        .next()
        .map(|first| first.to_uppercase().chain(letters).collect())
        .unwrap_or_default()
}

fn round_tenth(value: f64) -> f64 {
    (value * 10.0).round() / 10.0
}
