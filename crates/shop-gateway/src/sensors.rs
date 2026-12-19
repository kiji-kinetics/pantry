//! The sensor adapter: the `iot-sensors` library behind Pantry's protocol.
//!
//! The library (`crates/iot-sensors`) runs the broker that the shop's LoRaWAN
//! network server and its Wi-Fi sensors (ESPHome) publish to, reads each
//! sensor's messages and judges its health from `sensors.json` in the
//! gateway's folder. This adapter only maps its sensors to devices of the
//! hello (kind `other`, the library's sensor id as the source key:
//! `lorawan:<deveui>` or `esphome:<node>`), its readings to `samples` and its
//! health changes to `health` reports. A person sets a sensor's limits on
//! Pantry's Devices page: Pantry sends them (`sensor_limits_set`), the library
//! keeps them in the gateway's folder, and the adapter reports the limits in
//! force (`sensor_limits`) when Pantry asks and after each change.
//!
//! A Wi-Fi sensor needs no entry in `sensors.json`: the library finds a board
//! that connects with the broker's password, and the session then sends a new
//! hello, so that the board waits on the Devices page for a person. When a
//! person removes a sensor there, Pantry says so (`sensor_forget`), and the
//! library forgets a sensor that it found.

use std::path::Path;

use iot_sensors::{Event, Health, Limit, SensorInfo, SensorLimits};
use serde_json::{Value, json};

/// The protocol takes at most this many samples in one message.
const SAMPLES_PER_MESSAGE: usize = 256;

#[derive(Default)]
pub struct Sensors {
    sensors: Option<iot_sensors::Sensors>,
    /// The library found a sensor since the last hello.
    found: bool,
}

fn report(sensor: &str, health: &Health) -> Value {
    json!({
        "sourceKey": sensor,
        "health": health.state.as_str(),
        "faultCode": health.code,
        "faultText": health.text,
    })
}

fn found_device(sensor: &SensorInfo) -> Value {
    json!({
        "sourceKey": sensor.id,
        "kind": "other",
        "suggestedName": sensor.name,
        "model": sensor.model,
        "serial": sensor.serial,
        "firmwareVersion": null,
        "capabilities": [],
    })
}

/// A sensor's limits in the shape of the protocol: one entry for each bound.
fn limits_report(sensor: &str, limits: &SensorLimits) -> Value {
    let bound = |limit: &Limit, side: &str, value: f64| {
        json!({
            "measure": limit.measure,
            "side": side,
            "value": value,
            "minutes": limit.minutes,
        })
    };
    let entries: Vec<Value> = limits
        .limits
        .iter()
        .flat_map(|limit| {
            let above = limit.above.map(|value| bound(limit, "above", value));
            let below = limit.below.map(|value| bound(limit, "below", value));
            above.into_iter().chain(below)
        })
        .collect();
    json!({
        "sourceKey": sensor,
        "limits": entries,
        "doorOpenMinutes": limits.door_open_minutes,
    })
}

/// The limits of a `sensor_limits_set` message, for the library.
fn limits_of(message: &Value) -> Result<SensorLimits, String> {
    let entries = message
        .get("limits")
        .and_then(Value::as_array)
        .ok_or("the message has no limits")?;
    let mut limits = Vec::new();
    for entry in entries {
        let measure = entry
            .get("measure")
            .and_then(Value::as_str)
            .ok_or("a limit names no measure")?;
        let value = entry
            .get("value")
            .and_then(Value::as_f64)
            .ok_or("a limit has no value")?;
        let (above, below) = match entry.get("side").and_then(Value::as_str) {
            Some("above") => (Some(value), None),
            Some("below") => (None, Some(value)),
            _ => return Err("a limit is not above or below".to_string()),
        };
        limits.push(Limit {
            measure: measure.to_string(),
            above,
            below,
            minutes: entry.get("minutes").and_then(Value::as_f64).unwrap_or(0.0),
        });
    }
    Ok(SensorLimits {
        limits,
        door_open_minutes: message.get("doorOpenMinutes").and_then(Value::as_f64),
    })
}

/// `after` says what the report answers: Pantry's `read` or its `set`.
fn limits_message(after: &str, reports: Vec<Value>) -> Value {
    json!({ "type": "sensor_limits", "after": after, "reports": reports })
}

impl Sensors {
    /// Each sensor's limits in force, for Pantry's `sensor_limits_read`. None
    /// for a gateway with no sensors.
    pub fn limits_now(&self) -> Option<Value> {
        let sensors = self.sensors.as_ref()?;
        Some(limits_message(
            "read",
            sensors
                .limits()
                .iter()
                .map(|(sensor, limits)| limits_report(sensor, limits))
                .collect(),
        ))
    }

    /// Takes the limits that a person set on the Devices page for one sensor,
    /// and answers with that sensor's limits in force.
    pub fn set_limits(&mut self, message: &Value) -> Result<Value, String> {
        let sensors = self.sensors.as_mut().ok_or("this gateway has no sensors")?;
        let sensor = message
            .get("sourceKey")
            .and_then(Value::as_str)
            .ok_or("the message names no sensor")?;
        let limits = limits_of(message)?;
        sensors.set_limits(sensor, limits.clone())?;
        Ok(limits_message("set", vec![limits_report(sensor, &limits)]))
    }

    /// Pantry says that a person removed a device. A sensor that the library
    /// found is forgotten: its board stays unread from now on.
    pub fn forget(&mut self, message: &Value) {
        let (Some(sensors), Some(sensor)) = (
            self.sensors.as_mut(),
            message.get("sourceKey").and_then(Value::as_str),
        ) else {
            return;
        };
        match sensors.forget(sensor) {
            Ok(true) => eprintln!(
                "Kiji Pantry removed the sensor {sensor}. Its board is not read from now on."
            ),
            Ok(false) => {}
            Err(error) => eprintln!("Kiji Pantry removed a sensor, and {error}."),
        }
    }

    /// True one time after the library found a sensor: the hello has a new
    /// device.
    pub fn take_found(&mut self) -> bool {
        std::mem::take(&mut self.found)
    }

    /// The sensors of `sensors.json` in the gateway's folder, with those that
    /// the library found before; none without the file.
    pub fn load(folder: &Path) -> Result<Self, String> {
        Ok(Self {
            sensors: iot_sensors::Sensors::from_folder(folder)?,
            found: false,
        })
    }

    /// Each sensor, in the shape of the hello.
    pub fn found_devices(&self) -> Vec<Value> {
        self.sensors
            .as_ref()
            .map(|sensors| sensors.sensors().iter().map(found_device).collect())
            .unwrap_or_default()
    }

    /// Each sensor's health now, for the hello: Pantry learns the state
    /// again after each connection.
    pub fn health_reports(&mut self) -> Vec<Value> {
        self.sensors
            .as_mut()
            .map(|sensors| {
                sensors
                    .health_now()
                    .iter()
                    .map(|(sensor, health)| report(sensor, health))
                    .collect()
            })
            .unwrap_or_default()
    }

    /// The samples of each uplink and node update since the last tick, and
    /// each changed health. Called only while Pantry is connected.
    pub fn tick(&mut self) -> Vec<Value> {
        let Some(sensors) = self.sensors.as_mut() else {
            return Vec::new();
        };
        let mut samples = Vec::new();
        let mut reports = Vec::new();
        let mut found: Vec<String> = Vec::new();
        for event in sensors.poll() {
            match event {
                Event::Found { sensor } => {
                    eprintln!(
                        "The sensor broker found {sensor}. It waits on the Devices page of Kiji Pantry."
                    );
                    found.push(sensor);
                }
                // Pantry does not know a found sensor before the next hello,
                // which holds each sensor's health.
                Event::Health { sensor, .. } if found.contains(&sensor) => {}
                Event::Reading {
                    sensor,
                    measure,
                    value,
                    unit,
                } => samples.push(json!({
                    "sourceKey": sensor,
                    "name": measure,
                    "value": value,
                    "unit": unit,
                })),
                Event::Health { sensor, health } => reports.push(report(&sensor, &health)),
                Event::Skipped { topic, reason } => {
                    eprintln!("A sensor message on {topic} is skipped: {reason}");
                }
            }
        }
        self.found |= !found.is_empty();
        let mut messages: Vec<Value> = samples
            .chunks(SAMPLES_PER_MESSAGE)
            .map(|chunk| json!({ "type": "samples", "samples": chunk }))
            .collect();
        if !reports.is_empty() {
            messages.push(json!({ "type": "health", "reports": reports }));
        }
        messages
    }
}
