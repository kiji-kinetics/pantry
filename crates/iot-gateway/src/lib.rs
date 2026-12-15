//! LoRaWAN sensors on a shop LAN, as a library that knows nothing of Pantry.
//!
//! Sensors (fridge probes, door contacts, room sensors) send by radio to the
//! shop's LoRaWAN gateway. Its network server (ChirpStack, for example on a
//! SenseCAP M2) is an MQTT client that publishes one event for each uplink.
//! This library is the other end:
//!
//! - [`broker`]: a receive-only MQTT 3.1.1 and 5 broker that the network
//!   server connects to, with a user name and a password.
//! - [`uplink`]: the ChirpStack v4 uplink event: the DevEUI, the bytes and the
//!   time of an uplink.
//! - [`payload`]: the decoders of the supported sensor models, as the makers'
//!   own decoders read their bytes.
//! - [`Sensors`]: the sensors of a `lorawan.json`, their readings, and their
//!   health: limits that hold for a time, a door open too long, a silent
//!   sensor, a low battery.
//!
//! A program polls [`Sensors::poll`] and maps each [`Event`] to its own
//! messages; the Pantry shop gateway (`crates/shop-gateway`) is one such
//! program. The library needs only the standard library, `serde` and
//! `serde_json`, and no async runtime.

pub mod broker;
pub mod payload;
mod sensors;
pub mod uplink;

pub use payload::Model;
pub use sensors::{Event, Health, HealthState, SensorInfo, Sensors};
