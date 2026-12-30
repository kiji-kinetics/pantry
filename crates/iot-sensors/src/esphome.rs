#[derive(Debug, PartialEq)]
pub enum Message {
    State { measure: String, value: f64 },
    Status(bool),
}

pub fn topics(node: &str) -> [String; 2] {
    [format!("{node}/sensor/+/state"), format!("{node}/status")]
}

pub fn every_node_topics() -> [String; 2] {
    topics("+")
}

pub fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_')
}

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
