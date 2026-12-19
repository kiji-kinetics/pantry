//! The MQTT messages of a Wi-Fi sensor with ESPHome firmware.
//!
//! ESPHome's MQTT component publishes the state of each sensor on
//! `<node>/sensor/<measure>/state` as decimal text ("21.4", or "nan" when the
//! sensor cannot read), and the node's connection on `<node>/status`:
//! `online` when it connects, and `offline` when it shuts down and as its
//! will, which the broker delivers when the node goes away. `<node>` is the
//! node's name (ESPHome's `topic_prefix`) and `<measure>` the sensor's
//! object id, so a node's YAML names each sensor as `sensors.json` names its
//! measure (`services/shop-gateway/esphome/`).

/// One message of a node.
#[derive(Debug, PartialEq)]
pub enum Message {
    /// A sensor's new state.
    State { measure: String, value: f64 },
    /// The node connected (true), or shut down or went away (false).
    Status(bool),
}

/// The topic filters of one node's messages.
pub fn topics(node: &str) -> [String; 2] {
    [format!("{node}/sensor/+/state"), format!("{node}/status")]
}

/// The topic filters of every node's messages, for a broker that finds the
/// nodes that connect to it.
pub fn every_node_topics() -> [String; 2] {
    topics("+")
}

/// True for a node name or a measure name that can stand as one topic level:
/// lower-case letters, digits, `-` and `_`, as ESPHome names them.
pub fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_')
}

/// The node of a topic and its message, or None when the topic is not a
/// node's message (a LoRaWAN uplink event, for example).
pub fn parse(topic: &str, payload: &[u8]) -> Option<(String, Result<Message, String>)> {
    let levels: Vec<&str> = topic.split('/').collect();
    let text = String::from_utf8_lossy(payload);
    let text = text.trim();
    match levels.as_slice() {
        [node, "status"] => {
            let message = match text {
                "online" => Ok(Message::Status(true)),
                "offline" => Ok(Message::Status(false)),
                other => Err(format!("the status {other:?} is not online or offline")),
            };
            Some((node.to_string(), message))
        }
        [node, "sensor", measure, "state"] => {
            let message = match text.parse::<f64>() {
                Ok(value) if value.is_finite() => Ok(Message::State {
                    measure: measure.to_string(),
                    value,
                }),
                _ => Err(format!("the {measure} state {text:?} is not a number")),
            };
            Some((node.to_string(), message))
        }
        _ => None,
    }
}
