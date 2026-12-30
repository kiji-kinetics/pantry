//! LoRaWAN and Wi-Fi sensors on a shop LAN, as a library that knows nothing
//! of Pantry.
//!
//! Sensors (fridge probes, door contacts, room sensors) reach one MQTT broker
//! on the shop's computer in one of two ways. A LoRaWAN sensor sends by radio
//! to the shop's LoRaWAN gateway, whose network server (ChirpStack, for
//! example on a SenseCAP M2) publishes one event for each uplink. A Wi-Fi
//! sensor with ESPHome firmware publishes its own readings. This library is
//! the other end:
//!
//! - [`broker`]: a receive-only MQTT 3.1.1 and 5 broker that the network
//!   server and the Wi-Fi sensors connect to, with a user name and a password.
//! - [`uplink`]: the ChirpStack v4 uplink event: the DevEUI, the bytes and the
//!   time of an uplink.
//! - [`payload`]: the decoders of the supported LoRaWAN sensor models, as the
//!   makers' own decoders read their bytes.
//! - [`esphome`]: the state and status messages of an ESPHome node.
//! - [`Sensors`]: the sensors of a `sensors.json`, their readings, and their
//!   health: limits that hold for a time, a door open too long, a Wi-Fi sensor
//!   offline, a silent sensor, a low battery.
//!   The program can replace a sensor's limits ([`Sensors::set_limits`]); the
//!   library keeps them in `sensor-limits.json` beside `sensors.json`.
//!   A Wi-Fi sensor needs no entry in the file: the broker finds each board
//!   that connects with its password ([`Event::Found`]) and keeps it in
//!   `found-sensors.json`, until the program forgets it ([`Sensors::forget`]).
//!
//! A program polls [`Sensors::poll`] and maps each [`Event`] to its own
//! messages; the Pantry shop gateway (`crates/shop-gateway`) is one such
//! program. The library needs only the standard library, `serde` and
//! `serde_json`, and no async runtime.

pub mod broker;
pub mod esphome;
pub mod payload;
mod sensors;
pub mod uplink;

pub use payload::Model;
pub use sensors::{Event, Health, Limit, Problem, ProblemCode, SensorInfo, SensorLimits, Sensors};
