//! ```json
//! ```

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, channel};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::broker::{self, Delivery, Listen};
use crate::esphome::{self, Message};
use crate::payload::{Model, decode};
use crate::uplink;

const FILE: &str = "sensors.json";
const LIMITS_FILE: &str = "sensor-limits.json";
const FOUND_FILE: &str = "found-sensors.json";
const OLD_FILE: &str = "lorawan.json";
const DEFAULT_TOPIC: &str = "application/+/device/+/event/up";
const DEFAULT_HOST: &str = "0.0.0.0";
const DEFAULT_PORT: u16 = 1883;
const DEFAULT_SILENT_MINUTES: f64 = 35.0;
const DEFAULT_WIFI_SILENT_MINUTES: f64 = 5.0;
const SETTLE: Duration = Duration::from_secs(2);
const LOW_BATTERY_PERCENT: f64 = 20.0;
const WIFI_READINGS: [&str; 3] = ["temperature", "humidity", "pressure"];
const MOST_FOUND: usize = 32;
const MOST_MEASURES: usize = 8;
const LONGEST_NAME: usize = 40;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SensorsFile {
    #[serde(default)]
    listen: ListenFile,
    #[serde(default)]
    sensors: Vec<SensorFile>,
    silent_minutes: Option<f64>,
    discover: Option<bool>,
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
    dev_eui: Option<String>,
    model: Option<Model>,
    esphome: Option<String>,
    name: String,
    #[serde(default)]
    probes: Vec<String>,
    #[serde(default)]
    readings: Vec<String>,
    #[serde(default)]
    limits: Vec<Limit>,
    door_open_minutes: Option<f64>,
    silent_minutes: Option<f64>,
}

impl SensorFile {
    fn found(node: &str) -> Self {
        Self {
            dev_eui: None,
            model: None,
            esphome: Some(node.to_string()),
            name: capitalised(&node.replace('-', " ")),
            probes: Vec::new(),
            readings: Vec::new(),
            limits: Vec::new(),
            door_open_minutes: None,
            silent_minutes: None,
        }
    }
}

#[derive(Clone, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FoundNode {
    #[serde(default)]
    measures: Vec<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    forgotten: bool,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Limit {
    pub measure: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub above: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub below: Option<f64>,
    #[serde(default)]
    pub minutes: f64,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SensorLimits {
    #[serde(default)]
    pub limits: Vec<Limit>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub door_open_minutes: Option<f64>,
}

impl SensorLimits {
    fn fault(&self) -> Option<String> {
        for limit in &self.limits {
            if limit.measure.is_empty() {
                return Some("a limit names no measure".to_string());
            }
            let bounds = [limit.above, limit.below];
            if bounds.iter().all(Option::is_none) {
                return Some(format!("the limit of {} gives no bound", limit.measure));
            }
            if bounds.iter().flatten().any(|bound| !bound.is_finite())
                || !limit.minutes.is_finite()
                || limit.minutes < 0.0
            {
                return Some(format!("the limit of {} has a wrong number", limit.measure));
            }
        }
        match self.door_open_minutes {
            Some(minutes) if !minutes.is_finite() || minutes < 0.0 => {
                Some("the door's minutes are a wrong number".to_string())
            }
            _ => None,
        }
    }
}

#[derive(Clone)]
enum Source {
    Lorawan { dev_eui: String, model: Model },
    Esphome(Node),
}

#[derive(Clone)]
struct Node {
    name: String,
    origin: Origin,
    measures: Vec<String>,
    offline: bool,
    update: Option<NodeUpdate>,
}

impl Node {
    fn new(name: String, origin: Origin, measures: Vec<String>) -> Self {
        Self {
            name,
            origin,
            measures,
            offline: false,
            update: None,
        }
    }

    fn learn(&mut self, measure: &str) -> Result<Option<Vec<String>>, String> {
        if self.measures.iter().any(|known| known == measure) {
            return Ok(None);
        }
        let name = &self.name;
        match self.origin {
            Origin::Listed => {
                return Err(format!(
                    "the node {name} sends {measure}, which sensors.json does not name"
                ));
            }
            Origin::Found => {}
        }
        if self.measures.len() >= MOST_MEASURES {
            return Err(format!(
                "the node {name} sends {measure}, and a found sensor has at most {MOST_MEASURES} measures"
            ));
        }
        let mut measures = self.measures.clone();
        measures.push(measure.to_string());
        if let Some(fault) = found_fault(name, &measures) {
            return Err(fault);
        }
        self.measures = measures.clone();
        Ok(Some(measures))
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Origin {
    Listed,
    Found,
}

#[derive(Clone)]
struct NodeUpdate {
    since: Instant,
    values: BTreeMap<String, f64>,
    grew: bool,
}

impl Source {
    fn of(file: &SensorFile) -> Result<Self, String> {
        let name = &file.name;
        match (&file.dev_eui, file.model, &file.esphome) {
            (Some(dev_eui), Some(model), None) => {
                let dev_eui = dev_eui.to_ascii_lowercase();
                if dev_eui.len() != 16 || !dev_eui.chars().all(|c| c.is_ascii_hexdigit()) {
                    return Err(format!("the devEui {dev_eui} is not 16 hexadecimal digits"));
                }
                if !file.readings.is_empty() {
                    return Err(format!(
                        "{name} is a LoRaWAN sensor: its model gives its readings"
                    ));
                }
                Ok(Self::Lorawan { dev_eui, model })
            }
            (None, None, Some(node)) => {
                if !esphome::valid_name(node) {
                    return Err(format!(
                        "the esphome node {node:?} needs lower-case letters, digits, - or _"
                    ));
                }
                if file.door_open_minutes.is_some() {
                    return Err(format!("{name} is a Wi-Fi sensor with no door contact"));
                }
                for reading in &file.readings {
                    if !WIFI_READINGS.contains(&reading.as_str()) {
                        return Err(format!(
                            "{name} reads {reading}; a Wi-Fi sensor reads {}",
                            WIFI_READINGS.join(", ")
                        ));
                    }
                }
                for probe in &file.probes {
                    if !esphome::valid_name(probe) || WIFI_READINGS.contains(&probe.as_str()) {
                        return Err(format!("{name} cannot name a temperature probe {probe:?}"));
                    }
                }
                let measures: Vec<String> =
                    file.probes.iter().chain(&file.readings).cloned().collect();
                if measures.is_empty() {
                    return Err(format!("{name} names no readings and no probes"));
                }
                if let Some(twice) = measures.iter().enumerate().find_map(|(index, measure)| {
                    measures[..index].contains(measure).then_some(measure)
                }) {
                    return Err(format!("{name} names {twice} twice"));
                }
                Ok(Self::Esphome(Node::new(
                    node.clone(),
                    Origin::Listed,
                    measures,
                )))
            }
            _ => Err(format!(
                "{name} needs either devEui and model (LoRaWAN) or esphome (Wi-Fi)"
            )),
        }
    }

    fn id(&self) -> String {
        match self {
            Self::Lorawan { dev_eui, .. } => format!("lorawan:{dev_eui}"),
            Self::Esphome(node) => format!("esphome:{}", node.name),
        }
    }
}

#[derive(Clone, Debug)]
pub struct SensorInfo {
    pub id: String,
    pub name: String,
    pub model: &'static str,
    pub serial: String,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Health {
    NotReported,
    Ok,
    Warning(Problem),
    Fault(Problem),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Problem {
    pub code: ProblemCode,
    pub text: String,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum ProblemCode {
    AboveLimit,
    BelowLimit,
    DoorOpen,
    Offline,
    Silent,
    BatteryLow,
}

impl ProblemCode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::AboveLimit => "ABOVE_LIMIT",
            Self::BelowLimit => "BELOW_LIMIT",
            Self::DoorOpen => "DOOR_OPEN",
            Self::Offline => "OFFLINE",
            Self::Silent => "SILENT",
            Self::BatteryLow => "BATTERY_LOW",
        }
    }
}

pub const DOOR: &str = "door";
pub const DOOR_UNIT: &str = "open";

#[derive(Debug, PartialEq)]
pub enum Event {
    Reading {
        sensor: String,
        measure: String,
        value: f64,
        unit: &'static str,
    },
    Health {
        sensor: String,
        health: Health,
    },
    Found {
        sensor: String,
    },
    Skipped {
        topic: String,
        reason: String,
    },
}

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
    source: Source,
    id: String,
    limits: SensorLimits,
    last_heard: Option<Instant>,
    past: BTreeMap<usize, Span>,
    open: Option<Span>,
    battery: Option<f64>,
    told: Option<Health>,
}

impl Sensor {
    fn new(file: SensorFile, source: Source, limits: SensorLimits) -> Self {
        Self {
            id: source.id(),
            file,
            source,
            limits,
            last_heard: None,
            past: BTreeMap::new(),
            open: None,
            battery: None,
            told: None,
        }
    }

    fn found(node: &str, measures: Vec<String>) -> Self {
        Self::new(
            SensorFile::found(node),
            Source::Esphome(Node::new(node.to_string(), Origin::Found, measures)),
            SensorLimits::default(),
        )
    }

    fn node_mut(&mut self) -> Option<(&mut Node, &mut Option<Instant>)> {
        match &mut self.source {
            Source::Esphome(node) => Some((node, &mut self.last_heard)),
            Source::Lorawan { .. } => None,
        }
    }

    fn found_by_broker(&self) -> bool {
        match &self.source {
            Source::Esphome(node) => node.origin == Origin::Found,
            Source::Lorawan { .. } => false,
        }
    }
}

pub struct Sensors {
    sensors: Vec<Sensor>,
    deliveries: Receiver<Delivery>,
    started: Instant,
    silent_minutes: Option<f64>,
    limits_path: Option<PathBuf>,
    discover: bool,
    found: BTreeMap<String, FoundNode>,
    found_path: Option<PathBuf>,
}

impl Sensors {
    pub fn from_folder(folder: &Path) -> Result<Option<Self>, String> {
        for name in [FILE, OLD_FILE] {
            let path = folder.join(name);
            match fs::read_to_string(&path) {
                Ok(text) => {
                    let mut sensors = Self::start(&text)
                        .map_err(|error| format!("{}: {error}", path.display()))?;
                    sensors.read_found(folder.join(FOUND_FILE))?;
                    sensors.read_set_limits(folder.join(LIMITS_FILE))?;
                    return Ok(Some(sensors));
                }
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(format!("{}: {error}", path.display())),
            }
        }
        Ok(None)
    }

    pub fn start(json: &str) -> Result<Self, String> {
        let file: SensorsFile = serde_json::from_str(json).map_err(|error| error.to_string())?;
        let discover = match (file.discover, file.listen.username.is_some()) {
            (Some(true), false) => {
                return Err("discover needs a user name in listen".to_string());
            }
            (wanted, named) => wanted.unwrap_or(true) && named,
        };
        let mut sensors: Vec<Sensor> = Vec::new();
        let mut topics = vec![
            file.listen
                .topic
                .unwrap_or_else(|| DEFAULT_TOPIC.to_string()),
        ];
        if discover {
            topics.extend(esphome::every_node_topics());
        }
        for sensor in file.sensors {
            let source = Source::of(&sensor)?;
            let id = source.id();
            if sensors.iter().any(|known| known.id == id) {
                return Err(format!("{id} is in the file twice"));
            }
            if let (Source::Esphome(node), false) = (&source, discover) {
                topics.extend(esphome::topics(&node.name));
            }
            let limits = SensorLimits {
                limits: sensor.limits.clone(),
                door_open_minutes: sensor.door_open_minutes,
            };
            if let Some(fault) = limits.fault() {
                return Err(format!("{}: {fault}", sensor.name));
            }
            sensors.push(Sensor::new(sensor, source, limits));
        }
        if file.listen.username.is_none() {
            eprintln!(
                "sensors.json gives the broker no user name: any computer on the LAN can send readings."
            );
        }
        let (sender, deliveries) = channel();
        broker::spawn(
            Listen {
                host: file.listen.host.unwrap_or_else(|| DEFAULT_HOST.to_string()),
                port: file.listen.port.unwrap_or(DEFAULT_PORT),
                username: file.listen.username,
                password: file.listen.password,
                topics,
            },
            sender,
        );
        Ok(Self {
            sensors,
            deliveries,
            started: Instant::now(),
            silent_minutes: file.silent_minutes,
            limits_path: None,
            discover,
            found: BTreeMap::new(),
            found_path: None,
        })
    }

    fn read_found(&mut self, path: PathBuf) -> Result<(), String> {
        if !self.discover {
            return Ok(());
        }
        let found: BTreeMap<String, FoundNode> = read_keyed_file(&path)?;
        for (node, entry) in &found {
            if let Some(fault) = found_fault(node, &entry.measures) {
                return Err(format!("{}: {fault}", path.display()));
            }
            let named = format!("esphome:{node}");
            if !entry.forgotten && !self.sensors.iter().any(|known| known.id == named) {
                self.sensors
                    .push(Sensor::found(node, entry.measures.clone()));
            }
        }
        self.found = found;
        self.found_path = Some(path);
        Ok(())
    }

    fn keep_found(&mut self, node: &str, entry: FoundNode) -> Result<(), String> {
        if self.found.get(node) == Some(&entry) {
            return Ok(());
        }
        let mut found = self.found.clone();
        found.insert(node.to_string(), entry);
        if let Some(path) = &self.found_path {
            write_keyed_file(path, &found)?;
        }
        self.found = found;
        Ok(())
    }

    fn find(&mut self, node: &str, events: &mut Vec<Event>) -> Result<(), String> {
        if let Some(fault) = found_fault(node, &[]) {
            return Err(fault);
        }
        let read = self
            .sensors
            .iter()
            .filter(|sensor| sensor.found_by_broker())
            .count();
        if read >= MOST_FOUND {
            return Err(format!(
                "the esphome node {node} is new, and the broker reads {MOST_FOUND} found sensors already"
            ));
        }
        self.keep_found(node, FoundNode::default())?;
        let sensor = Sensor::found(node, Vec::new());
        events.push(Event::Found {
            sensor: sensor.id.clone(),
        });
        self.sensors.push(sensor);
        Ok(())
    }

    pub fn forget(&mut self, sensor: &str) -> Result<bool, String> {
        let Some(index) = self.sensors.iter().position(|known| known.id == sensor) else {
            return Ok(false);
        };
        let (name, measures) = match &self.sensors[index].source {
            Source::Esphome(node) if node.origin == Origin::Found => {
                (node.name.clone(), node.measures.clone())
            }
            Source::Esphome(_) | Source::Lorawan { .. } => {
                return Err(format!(
                    "the sensor {sensor} is in sensors.json: take it out of the file"
                ));
            }
        };
        self.keep_found(
            &name,
            FoundNode {
                measures,
                forgotten: true,
            },
        )?;
        self.sensors.remove(index);
        Ok(true)
    }

    pub fn limits(&self) -> Vec<(String, SensorLimits)> {
        self.sensors
            .iter()
            .map(|sensor| (sensor.id.clone(), sensor.limits.clone()))
            .collect()
    }

    pub fn set_limits(&mut self, sensor: &str, limits: SensorLimits) -> Result<(), String> {
        if let Some(fault) = limits.fault() {
            return Err(fault);
        }
        let Some(known) = self.sensors.iter_mut().find(|known| known.id == sensor) else {
            return Err(format!("the broker has no sensor {sensor}"));
        };
        if known.limits == limits {
            return Ok(());
        }
        let Some(path) = &self.limits_path else {
            known.take_limits(limits);
            return Ok(());
        };
        let mut set: BTreeMap<String, SensorLimits> = read_keyed_file(path)?;
        set.insert(sensor.to_string(), limits.clone());
        write_keyed_file(path, &set)?;
        known.take_limits(limits);
        Ok(())
    }

    fn read_set_limits(&mut self, path: PathBuf) -> Result<(), String> {
        let set: BTreeMap<String, SensorLimits> = read_keyed_file(&path)?;
        for (sensor, limits) in set {
            if let Some(fault) = limits.fault() {
                return Err(format!("{}: {sensor}: {fault}", path.display()));
            }
            if let Some(known) = self.sensors.iter_mut().find(|known| known.id == sensor) {
                known.limits = limits;
            }
        }
        self.limits_path = Some(path);
        Ok(())
    }

    pub fn sensors(&self) -> Vec<SensorInfo> {
        self.sensors
            .iter()
            .map(|sensor| {
                let (model, serial) = match &sensor.source {
                    Source::Lorawan { dev_eui, model } => {
                        (model.label(), dev_eui.to_ascii_uppercase())
                    }
                    Source::Esphome(node) => ("ESPHome (Wi-Fi)", node.name.clone()),
                };
                SensorInfo {
                    id: sensor.id.clone(),
                    name: sensor.file.name.clone(),
                    model,
                    serial,
                }
            })
            .collect()
    }

    pub fn health_now(&self) -> Vec<(String, Health)> {
        let now = Instant::now();
        self.sensors
            .iter()
            .map(|sensor| {
                let health = sensor.health(now, self.started, self.silent_minutes);
                (sensor.id.clone(), health)
            })
            .collect()
    }

    pub fn poll(&mut self) -> Vec<Event> {
        let arrived: Vec<Delivery> = self.deliveries.try_iter().collect();
        let mut events = Vec::new();
        for delivery in arrived {
            if let Err(reason) = self.apply(&delivery, &mut events) {
                events.push(Event::Skipped {
                    topic: delivery.topic,
                    reason,
                });
            }
        }
        let now = Instant::now();
        for sensor in &mut self.sensors {
            sensor.settle(now, &mut events);
        }
        for sensor in &mut self.sensors {
            let health = sensor.health(now, self.started, self.silent_minutes);
            if sensor.told.as_ref() != Some(&health) {
                sensor.told = Some(health.clone());
                events.push(Event::Health {
                    sensor: sensor.id.clone(),
                    health,
                });
            }
        }
        events
    }

    fn apply(&mut self, delivery: &Delivery, events: &mut Vec<Event>) -> Result<(), String> {
        match esphome::parse(&delivery.topic, &delivery.payload) {
            Some((node, _)) if self.forgot(&node) => Ok(()),
            Some((node, message)) => self.apply_node(&node, message?, events),
            None => self.apply_uplink(&delivery.payload, events),
        }
    }

    fn has_node(&self, name: &str) -> bool {
        self.sensors
            .iter()
            .any(|sensor| matches!(&sensor.source, Source::Esphome(node) if node.name == name))
    }

    fn forgot(&self, node: &str) -> bool {
        self.found.get(node).is_some_and(|entry| entry.forgotten) && !self.has_node(node)
    }

    fn apply_node(
        &mut self,
        name: &str,
        message: Message,
        events: &mut Vec<Event>,
    ) -> Result<(), String> {
        let known = self
            .sensors
            .iter_mut()
            .filter_map(Sensor::node_mut)
            .find(|(node, _)| node.name == name);
        let Some((node, last_heard)) = known else {
            return match (&message, self.discover) {
                (Message::State { .. }, true) => {
                    self.find(name, events)?;
                    self.apply_node(name, message, events)
                }
                (Message::Status(_), true) => Ok(()),
                (Message::State { .. } | Message::Status(_), false) => {
                    Err(format!("the esphome node {name} is not in sensors.json"))
                }
            };
        };
        let (measure, value) = match message {
            Message::Status(online) => {
                node.offline = !online;
                return Ok(());
            }
            Message::State { measure, value } => (measure, value),
        };
        let learned = node.learn(&measure)?;
        let now = Instant::now();
        let update = node.update.get_or_insert_with(|| NodeUpdate {
            since: now,
            values: BTreeMap::new(),
            grew: false,
        });
        update.values.insert(measure, value);
        update.grew |= learned.is_some();
        node.offline = false;
        *last_heard = Some(now);
        match learned {
            Some(measures) => self.keep_found(
                name,
                FoundNode {
                    measures,
                    forgotten: false,
                },
            ),
            None => Ok(()),
        }
    }

    fn apply_uplink(&mut self, json: &[u8], events: &mut Vec<Event>) -> Result<(), String> {
        let uplink = uplink::parse(json)?;
        let Some(sensor) = self.sensors.iter_mut().find(
            |sensor| matches!(&sensor.source, Source::Lorawan { dev_eui, .. } if *dev_eui == uplink.dev_eui),
        ) else {
            return Err(format!(
                "the device {} is not in sensors.json",
                uplink.dev_eui
            ));
        };
        let Source::Lorawan { model, .. } = sensor.source else {
            unreachable!("found by its DevEUI")
        };
        let decoded = decode(model, &uplink.bytes)?;
        let at = uplink.at;
        sensor.last_heard = Some(Instant::now());
        if let Some(battery) = decoded.battery {
            sensor.battery = Some(battery);
        }
        if let Some(open) = decoded.door_open {
            sensor.open = open.then(|| Span::extend(sensor.open, at));
            events.push(Event::Reading {
                sensor: sensor.id.clone(),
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
            sensor.judge(&measure, reading.value, at);
            events.push(Event::Reading {
                sensor: sensor.id.clone(),
                measure,
                value: reading.value,
                unit: reading.unit,
            });
        }
        Ok(())
    }
}

impl Sensor {
    fn take_limits(&mut self, limits: SensorLimits) {
        self.limits = limits;
        self.past.clear();
    }

    fn judge(&mut self, measure: &str, value: f64, at: f64) {
        for (index, limit) in self.limits.limits.iter().enumerate() {
            if limit.measure != measure {
                continue;
            }
            let past = limit.above.is_some_and(|above| value > above)
                || limit.below.is_some_and(|below| value < below);
            if past {
                let span = Span::extend(self.past.get(&index).copied(), at);
                self.past.insert(index, span);
            } else {
                self.past.remove(&index);
            }
        }
    }

    fn settle(&mut self, now: Instant, events: &mut Vec<Event>) {
        let Source::Esphome(node) = &mut self.source else {
            return;
        };
        let whole = node.measures.len();
        let settled = node.update.take_if(|update| {
            (!update.grew && update.values.len() >= whole)
                || now.duration_since(update.since) >= SETTLE
        });
        let Some(update) = settled else {
            return;
        };
        let readings: Vec<(String, f64)> = node
            .measures
            .iter()
            .filter_map(|measure| Some((measure.clone(), *update.values.get(measure)?)))
            .collect();
        let at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0.0, |elapsed| elapsed.as_secs_f64());
        for (measure, value) in readings {
            self.judge(&measure, value, at);
            events.push(Event::Reading {
                sensor: self.id.clone(),
                unit: unit_of(&measure),
                measure,
                value,
            });
        }
    }

    fn health(&self, now: Instant, started: Instant, silent_minutes: Option<f64>) -> Health {
        for (index, limit) in self.limits.limits.iter().enumerate() {
            let Some(span) = self.past.get(&index).copied() else {
                continue;
            };
            if span.minutes() + 1e-9 < limit.minutes {
                continue;
            }
            let unit = unit_of(&limit.measure);
            let (code, side, bound) = match (limit.above, limit.below) {
                (Some(above), _) => (ProblemCode::AboveLimit, "above", above),
                (None, Some(below)) => (ProblemCode::BelowLimit, "below", below),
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
        if let (Some(span), Some(minutes)) = (self.open, self.limits.door_open_minutes)
            && span.minutes() + 1e-9 >= minutes
        {
            return fault(
                ProblemCode::DoorOpen,
                format!(
                    "The door is open for {} minutes or more.",
                    round_tenth(minutes)
                ),
            );
        }
        let offline = match &self.source {
            Source::Esphome(node) => node.offline,
            Source::Lorawan { .. } => false,
        };
        if offline {
            return warning(ProblemCode::Offline, "The sensor is offline.".to_string());
        }
        let silent_minutes =
            self.file
                .silent_minutes
                .or(silent_minutes)
                .unwrap_or(match self.source {
                    Source::Lorawan { .. } => DEFAULT_SILENT_MINUTES,
                    Source::Esphome(_) => DEFAULT_WIFI_SILENT_MINUTES,
                });
        let quiet = now.duration_since(self.last_heard.unwrap_or(started));
        if quiet.as_secs_f64() >= silent_minutes * 60.0 {
            return warning(
                ProblemCode::Silent,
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
                ProblemCode::BatteryLow,
                format!("The battery is under {LOW_BATTERY_PERCENT}%."),
            );
        }
        match self.last_heard {
            None => Health::NotReported,
            Some(_) => Health::Ok,
        }
    }
}

fn found_fault(node: &str, measures: &[String]) -> Option<String> {
    let stands = |name: &str| esphome::valid_name(name) && name.len() <= LONGEST_NAME;
    if !stands(node) || !node.starts_with(|first: char| first.is_ascii_alphanumeric()) {
        return Some(format!(
            "the esphome node {node:?} needs at most {LONGEST_NAME} lower-case letters, digits, - or _, and a letter or a digit first"
        ));
    }
    measures
        .iter()
        .find(|measure| !stands(measure))
        .map(|measure| format!("the node {node} sends {measure:?}, which is no measure name"))
}

fn read_keyed_file<T: DeserializeOwned>(path: &Path) -> Result<BTreeMap<String, T>, String> {
    match fs::read_to_string(path) {
        Ok(text) => {
            serde_json::from_str(&text).map_err(|error| format!("{}: {error}", path.display()))
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(BTreeMap::new()),
        Err(error) => Err(format!("{}: {error}", path.display())),
    }
}

fn write_keyed_file<T: Serialize>(path: &Path, set: &BTreeMap<String, T>) -> Result<(), String> {
    let text = serde_json::to_string_pretty(set).map_err(|error| error.to_string())?;
    let draft = path.with_extension("json.new");
    fs::write(&draft, text)
        .and_then(|()| fs::rename(&draft, path))
        .map_err(|error| format!("{}: {error}", path.display()))
}

fn unit_of(measure: &str) -> &'static str {
    match measure {
        "humidity" => "%",
        "pressure" => "hPa",
        _ => "°C",
    }
}

fn fault(code: ProblemCode, text: String) -> Health {
    Health::Fault(Problem { code, text })
}

fn warning(code: ProblemCode, text: String) -> Health {
    Health::Warning(Problem { code, text })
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
