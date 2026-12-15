//! The uplink event of a ChirpStack v4 network server, as its MQTT
//! integration publishes it in JSON (`application/{id}/device/{devEui}/event/up`).
//! Only three fields matter here: `deviceInfo.devEui`, `data` (the uplink's
//! bytes in base64) and `time` (RFC 3339).

use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::Value;

/// One uplink of one device.
#[derive(Debug, PartialEq)]
pub struct Uplink {
    /// The DevEUI in lower-case hexadecimal.
    pub dev_eui: String,
    pub bytes: Vec<u8>,
    /// Seconds since 1970: the network server's time, or the arrival time
    /// when the event has none.
    pub at: f64,
}

/// The uplink of one event's JSON.
pub fn parse(json: &[u8]) -> Result<Uplink, String> {
    let event: Value = serde_json::from_slice(json).map_err(|error| error.to_string())?;
    let dev_eui = event
        .pointer("/deviceInfo/devEui")
        .and_then(Value::as_str)
        .ok_or("it has no deviceInfo.devEui")?
        .to_ascii_lowercase();
    let data = event
        .get("data")
        .and_then(Value::as_str)
        .ok_or("it has no data")?;
    let bytes = base64_decode(data).ok_or("its data is not base64")?;
    let at = event
        .get("time")
        .and_then(Value::as_str)
        .and_then(rfc3339_seconds)
        .unwrap_or_else(now_seconds);
    Ok(Uplink { dev_eui, bytes, at })
}

fn now_seconds() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0.0, |elapsed| elapsed.as_secs_f64())
}

/// Seconds since 1970 of an RFC 3339 time such as
/// `2026-12-15T08:54:20.071524+00:00` or `2026-12-15T08:54:20Z`.
fn rfc3339_seconds(text: &str) -> Option<f64> {
    let (date, rest) = text.split_once('T')?;
    let mut parts = date.split('-');
    let year: i64 = parts.next()?.parse().ok()?;
    let month: i64 = parts.next()?.parse().ok()?;
    let day: i64 = parts.next()?.parse().ok()?;
    let zone_at = rest.find(['Z', 'z', '+', '-'])?;
    let (clock, zone) = rest.split_at(zone_at);
    let mut clock_parts = clock.split(':');
    let hour: f64 = clock_parts.next()?.parse().ok()?;
    let minute: f64 = clock_parts.next()?.parse().ok()?;
    let second: f64 = clock_parts.next()?.parse().ok()?;
    let offset = match zone.chars().next()? {
        'Z' | 'z' => 0.0,
        sign => {
            let (hours, minutes) = zone[1..].split_once(':')?;
            let total = hours.parse::<f64>().ok()? * 3600.0 + minutes.parse::<f64>().ok()? * 60.0;
            if sign == '-' { -total } else { total }
        }
    };
    // Days from 1970-01-01 to the date (Howard Hinnant's days_from_civil).
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let year_of_era = year - era * 400;
    let day_of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    let days = era * 146_097 + day_of_era - 719_468;
    Some(days as f64 * 86_400.0 + hour * 3600.0 + minute * 60.0 + second - offset)
}

fn base64_decode(text: &str) -> Option<Vec<u8>> {
    let mut bits = 0u32;
    let mut count = 0;
    let mut bytes = Vec::with_capacity(text.len() * 3 / 4);
    for symbol in text.bytes() {
        let value = match symbol {
            b'A'..=b'Z' => symbol - b'A',
            b'a'..=b'z' => symbol - b'a' + 26,
            b'0'..=b'9' => symbol - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' => break,
            _ => return None,
        };
        bits = (bits << 6) | u32::from(value);
        count += 6;
        if count >= 8 {
            count -= 8;
            bytes.push((bits >> count) as u8);
        }
    }
    Some(bytes)
}
