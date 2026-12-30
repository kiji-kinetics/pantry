use std::{
    hash::{BuildHasher, RandomState},
    io::{self, Write},
    sync::{
        OnceLock,
        mpsc::{SyncSender, sync_channel},
    },
    thread,
    time::{SystemTime, UNIX_EPOCH},
};

use bytes::Bytes;
use http_body_util::Full;
use hyper::{HeaderMap, Response, StatusCode, header::CONTENT_TYPE};
use serde_json::{Value, json};
use tokio::net::TcpListener;

pub async fn listen() -> io::Result<TcpListener> {
    let address = std::env::var("LISTEN_ADDRESS");
    TcpListener::bind(address.as_deref().unwrap_or("0.0.0.0:8080")).await
}

pub fn json_response(status: StatusCode, body: Vec<u8>) -> Response<Full<Bytes>> {
    Response::builder()
        .status(status)
        .header(CONTENT_TYPE, "application/json")
        .body(Full::new(Bytes::from(body)))
        .expect("static JSON response is valid")
}

pub fn empty_response(status: StatusCode) -> Response<Full<Bytes>> {
    Response::builder()
        .status(status)
        .body(Full::new(Bytes::new()))
        .expect("static empty response is valid")
}

const SPAN_BATCH_COUNT_MAX: usize = 8;
const LOG_LINE_COUNT_MAX: usize = 64;

pub type Clock = fn() -> SystemTime;

pub struct RequestTrace {
    clock: Clock,
    continued: Option<ContinuedTrace>,
}

struct ContinuedTrace {
    service: &'static str,
    trace_id: String,
    caller_span_id: String,
    span_id: String,
    started: SystemTime,
    stages: Vec<Value>,
}

impl RequestTrace {
    pub fn start(service: &'static str, headers: &HeaderMap, clock: Clock) -> Self {
        let caller = headers
            .get("traceparent")
            .and_then(|value| value.to_str().ok())
            .and_then(parse_traceparent);
        let continued = caller.map(|(trace_id, caller_span_id)| ContinuedTrace {
            service,
            trace_id,
            caller_span_id,
            span_id: new_span_id(),
            started: clock(),
            stages: Vec::with_capacity(SPAN_BATCH_COUNT_MAX),
        });
        Self { clock, continued }
    }

    pub fn now(&self) -> SystemTime {
        (self.clock)()
    }

    pub fn stage(&mut self, name: &'static str, started: SystemTime) {
        let ended = self.now();
        if let Some(trace) = &mut self.continued
            && trace.stages.len() + 1 < SPAN_BATCH_COUNT_MAX
        {
            let span = trace.span(
                name,
                &new_span_id(),
                &trace.span_id,
                started,
                ended,
                json!([]),
            );
            trace.stages.push(span);
        }
    }

    pub fn finish(self, name: &'static str, status: u16) {
        let ended = self.now();
        let Some(mut trace) = self.continued else {
            return;
        };
        let attributes = json!([{
            "key": "http.response.status_code",
            "value": { "intValue": status.to_string() },
        }]);
        let request = trace.span(
            name,
            &trace.span_id,
            &trace.caller_span_id,
            trace.started,
            ended,
            attributes,
        );
        let mut spans = std::mem::take(&mut trace.stages);
        spans.push(request);
        print_line(
            json!({ "resourceSpans": [{
                "resource": { "attributes": [{
                    "key": "service.name",
                    "value": { "stringValue": trace.service },
                }] },
                "scopeSpans": [{ "scope": { "name": "pantry" }, "spans": spans }],
            }] })
            .to_string(),
        );
    }
}

fn print_line(line: String) {
    static LINES: OnceLock<SyncSender<String>> = OnceLock::new();
    let lines = LINES.get_or_init(|| {
        let (sender, receiver) = sync_channel::<String>(LOG_LINE_COUNT_MAX);
        thread::spawn(move || {
            for line in receiver {
                let _ = writeln!(io::stdout(), "{line}");
            }
        });
        sender
    });
    let _ = lines.try_send(line);
}

impl ContinuedTrace {
    fn span(
        &self,
        name: &str,
        span_id: &str,
        parent_span_id: &str,
        started: SystemTime,
        ended: SystemTime,
        attributes: Value,
    ) -> Value {
        json!({
            "traceId": self.trace_id,
            "spanId": span_id,
            "parentSpanId": parent_span_id,
            "name": name,
            "kind": 2,
            "startTimeUnixNano": unix_nanos(started),
            "endTimeUnixNano": unix_nanos(ended),
            "attributes": attributes,
        })
    }
}

fn parse_traceparent(value: &str) -> Option<(String, String)> {
    let mut parts = value.split('-');
    let (version, trace_id, span_id, flags) =
        (parts.next()?, parts.next()?, parts.next()?, parts.next()?);
    let valid = parts.next().is_none()
        && version == "00"
        && is_lower_hex(trace_id, 32)
        && is_lower_hex(span_id, 16)
        && is_lower_hex(flags, 2);
    valid.then(|| (trace_id.to_owned(), span_id.to_owned()))
}

fn is_lower_hex(value: &str, length: usize) -> bool {
    value.len() == length
        && value
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

fn new_span_id() -> String {
    format!("{:016x}", RandomState::new().hash_one(0_u8))
}

fn unix_nanos(time: SystemTime) -> String {
    time.duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
        .to_string()
}
