//! The LoRaWAN sensor adapter: the `iot-gateway` library behind Pantry's
//! protocol.
//!
//! The library (`crates/iot-gateway`) runs the broker that the shop's LoRaWAN
//! network server publishes to, decodes each sensor's uplinks and judges its
//! health from `lorawan.json` in the gateway's folder. This adapter only maps
//! its sensors to devices of the hello (kind `other`, source key
//! `lorawan:<deveui>`, the DevEUI as the serial), its readings to `samples`
//! and its health changes to `health` reports.

use std::path::Path;

use iot_gateway::{Event, Health, SensorInfo};
use serde_json::{Value, json};

/// The protocol takes at most this many samples in one message.
const SAMPLES_PER_MESSAGE: usize = 256;

#[derive(Default)]
pub struct Sensors {
    sensors: Option<iot_gateway::Sensors>,
}

fn source_key(dev_eui: &str) -> String {
    format!("lorawan:{dev_eui}")
}

fn report(dev_eui: &str, health: &Health) -> Value {
    json!({
        "sourceKey": source_key(dev_eui),
        "health": health.state.as_str(),
        "faultCode": health.code,
        "faultText": health.text,
    })
}

fn found_device(sensor: &SensorInfo) -> Value {
    json!({
        "sourceKey": source_key(&sensor.dev_eui),
        "kind": "other",
        "suggestedName": sensor.name,
        "model": sensor.model.label(),
        "serial": sensor.dev_eui.to_ascii_uppercase(),
        "firmwareVersion": null,
        "capabilities": [],
    })
}

impl Sensors {
    /// The sensors of `lorawan.json` in the gateway's folder; none without it.
    pub fn load(folder: &Path) -> Result<Self, String> {
        Ok(Self {
            sensors: iot_gateway::Sensors::from_folder(folder)?,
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
                    .map(|(dev_eui, health)| report(dev_eui, health))
                    .collect()
            })
            .unwrap_or_default()
    }

    /// The samples of each uplink since the last tick, and each changed
    /// health. Called only while Pantry is connected.
    pub fn tick(&mut self) -> Vec<Value> {
        let Some(sensors) = self.sensors.as_mut() else {
            return Vec::new();
        };
        let mut samples = Vec::new();
        let mut reports = Vec::new();
        for event in sensors.poll() {
            match event {
                Event::Reading {
                    dev_eui,
                    measure,
                    value,
                    unit,
                } => samples.push(json!({
                    "sourceKey": source_key(&dev_eui),
                    "name": measure,
                    "value": value,
                    "unit": unit,
                })),
                Event::Health { dev_eui, health } => reports.push(report(&dev_eui, &health)),
                Event::Skipped { topic, reason } => {
                    eprintln!("A LoRaWAN uplink on {topic} is skipped: {reason}");
                }
            }
        }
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
