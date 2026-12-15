//! The uplink payload decoders of the LoRaWAN sensors that Pantry supports.
//!
//! Each decoder follows the maker's own decoder, so that the network server
//! needs no codec:
//!
//! - SenseCAP S2101 (air temperature and humidity): the S210x frame format of
//!   `Seeed-Solution/SenseCAP-Decoder` (`S210X/TTN`). 7-byte frames of channel,
//!   measurement id (u16 LE) and value (i32 LE / 1000), then a CRC-16/KERMIT
//!   (u16 LE) of the frames. Id 4097 is the temperature (°C), 4098 the
//!   humidity (%RH), and id 7 holds the battery (%) in its low 16 bits.
//! - SenseCAP S2107 (three PT1000 probes): the packets of `S2107/TTN`. `0x47`
//!   holds three i16 BE / 100 (°C, `0x8000` for a closed channel), `0x49` the
//!   battery (%), `0x48` the channel states, and `0x7F` + length opens the
//!   stored readings (`0x46`, each with its own time).
//! - Milesight EM300-TH and EM300-MCS: the channel pairs of
//!   `Milesight-IoT/SensorDecoders` (`em-series`). `01 75` battery (%), `03 67`
//!   temperature (i16 LE / 10, °C), `04 68` humidity (u8 / 2, %RH) and, on the
//!   MCS, `06 00` the door contact (1 open). `20 CE` is a stored reading.
//!
//! A decoder skips the stored readings, which carry their own time: each
//! reading here is a reading of now.

use serde::Deserialize;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
pub enum Model {
    #[serde(rename = "sensecap-s2101")]
    SensecapS2101,
    #[serde(rename = "sensecap-s2107")]
    SensecapS2107,
    #[serde(rename = "milesight-em300-th")]
    MilesightEm300Th,
    #[serde(rename = "milesight-em300-mcs")]
    MilesightEm300Mcs,
}

impl Model {
    pub fn label(self) -> &'static str {
        match self {
            Self::SensecapS2101 => "SenseCAP S2101",
            Self::SensecapS2107 => "SenseCAP S2107",
            Self::MilesightEm300Th => "Milesight EM300-TH",
            Self::MilesightEm300Mcs => "Milesight EM300-MCS",
        }
    }

    /// The unit of a measure name: every measure is a temperature, except the
    /// humidity.
    pub fn unit_of(measure: &str) -> &'static str {
        if measure == HUMIDITY { "%" } else { CELSIUS }
    }
}

const CELSIUS: &str = "°C";
const TEMPERATURE: &str = "temperature";
const HUMIDITY: &str = "humidity";

#[derive(Debug, PartialEq)]
pub struct Reading {
    /// The measure's name, or the probe channel (from 0) of a multi-probe
    /// sensor, which `lorawan.json` names.
    pub name: &'static str,
    pub channel: Option<usize>,
    pub value: f64,
    pub unit: &'static str,
}

#[derive(Debug, Default, PartialEq)]
pub struct Decoded {
    pub readings: Vec<Reading>,
    /// The battery in percent, when this uplink reports it.
    pub battery: Option<f64>,
    /// The door contact, when this uplink reports it.
    pub door_open: Option<bool>,
}

pub fn decode(model: Model, bytes: &[u8]) -> Result<Decoded, String> {
    match model {
        Model::SensecapS2101 => decode_s210x(bytes),
        Model::SensecapS2107 => decode_s2107(bytes),
        Model::MilesightEm300Th | Model::MilesightEm300Mcs => decode_em300(bytes),
    }
}

fn temperature(value: f64) -> Reading {
    Reading {
        name: TEMPERATURE,
        channel: None,
        value,
        unit: CELSIUS,
    }
}

fn humidity(value: f64) -> Reading {
    Reading {
        name: HUMIDITY,
        channel: None,
        value,
        unit: "%",
    }
}

fn crc16_kermit(bytes: &[u8]) -> u16 {
    let mut crc = 0u16;
    for byte in bytes {
        crc ^= u16::from(*byte);
        for _ in 0..8 {
            crc = if crc & 1 == 1 {
                (crc >> 1) ^ 0x8408
            } else {
                crc >> 1
            };
        }
    }
    crc
}

fn decode_s210x(bytes: &[u8]) -> Result<Decoded, String> {
    if bytes.len() < 2 || !(bytes.len() - 2).is_multiple_of(7) {
        return Err(format!("an S210x uplink of {} bytes", bytes.len()));
    }
    let (frames, crc) = bytes.split_at(bytes.len() - 2);
    if crc16_kermit(frames) != u16::from_le_bytes([crc[0], crc[1]]) {
        return Err("the S210x CRC does not match".to_string());
    }
    let mut decoded = Decoded::default();
    for frame in frames.chunks_exact(7) {
        let id = u16::from_le_bytes([frame[1], frame[2]]);
        let raw = [frame[3], frame[4], frame[5], frame[6]];
        match id {
            4097 => decoded
                .readings
                .push(temperature(f64::from(i32::from_le_bytes(raw)) / 1000.0)),
            4098 => decoded
                .readings
                .push(humidity(f64::from(i32::from_le_bytes(raw)) / 1000.0)),
            7 => decoded.battery = Some(f64::from(u16::from_le_bytes([raw[0], raw[1]]))),
            _ => {}
        }
    }
    Ok(decoded)
}

fn decode_s2107(bytes: &[u8]) -> Result<Decoded, String> {
    let mut decoded = Decoded::default();
    let mut rest = bytes;
    while let Some((&id, body)) = rest.split_first() {
        let length = match id {
            0x47 => 6,
            0x49 => 7,
            0x46 | 0x48 => 10,
            // The stored readings: a length byte, then `0x46` packets.
            0x7f => 1,
            other if decoded == Decoded::default() => {
                return Err(format!("an S2107 packet 0x{other:02x}"));
            }
            _ => break,
        };
        let value = body
            .get(..length)
            .ok_or_else(|| format!("an S2107 packet 0x{id:02x} is cut short"))?;
        match id {
            0x47 => {
                for (channel, pair) in value.chunks_exact(2).enumerate() {
                    if pair == [0x80, 0x00] {
                        continue;
                    }
                    decoded.readings.push(Reading {
                        name: TEMPERATURE,
                        channel: Some(channel),
                        value: f64::from(i16::from_be_bytes([pair[0], pair[1]])) / 100.0,
                        unit: CELSIUS,
                    });
                }
            }
            0x49 => decoded.battery = Some(f64::from(value[0])),
            _ => {}
        }
        rest = &body[length..];
    }
    Ok(decoded)
}

fn decode_em300(bytes: &[u8]) -> Result<Decoded, String> {
    let mut decoded = Decoded::default();
    let mut index = 0;
    while index + 2 <= bytes.len() {
        let (channel, kind) = (bytes[index], bytes[index + 1]);
        index += 2;
        let length = match (channel, kind) {
            (0x01, 0x75) | (0x04, 0x68) | (0x06, 0x00) => 1,
            (0x03, 0x67) => 2,
            (0x20, 0xce) => 8,
            // The device's own facts, sent after it joins.
            (0xff, 0x01 | 0x0f | 0xfe | 0x0b) => 1,
            (0xff, 0x09 | 0x0a | 0xff | 0xe7) => 2,
            (0xff, 0xe8) => 4,
            (0xff, 0x16) => 8,
            // The maker's decoder stops at a pair that it does not know.
            _ => break,
        };
        let value = bytes
            .get(index..index + length)
            .ok_or_else(|| format!("an EM300 channel {channel:02x} {kind:02x} is cut short"))?;
        match (channel, kind) {
            (0x01, 0x75) => decoded.battery = Some(f64::from(value[0])),
            (0x03, 0x67) => decoded.readings.push(temperature(
                f64::from(i16::from_le_bytes([value[0], value[1]])) / 10.0,
            )),
            (0x04, 0x68) => decoded.readings.push(humidity(f64::from(value[0]) / 2.0)),
            (0x06, 0x00) => decoded.door_open = Some(value[0] == 1),
            _ => {}
        }
        index += length;
    }
    if decoded == Decoded::default() && !bytes.is_empty() && bytes[0] != 0xff {
        return Err("an EM300 uplink with no known channel".to_string());
    }
    Ok(decoded)
}
