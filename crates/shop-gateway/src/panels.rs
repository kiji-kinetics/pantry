use std::collections::{BTreeMap, VecDeque};
use std::fs;
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use iot_sensors::{Event, Health, ProblemCode};
use rustls::pki_types::{CertificateDer, PrivateKeyDer, pem::PemObject};
use rustls::{ServerConfig, ServerConnection, StreamOwned};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

use crate::journal::now_seconds;

const LEASE: Duration = Duration::from_secs(24 * 60 * 60);
const REFRESH: Duration = Duration::from_secs(30);
const STALE: Duration = Duration::from_secs(5 * 60);
const MAX_POINTS: usize = 60;
const PORT: u16 = 8443;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Settings {
    host: Ipv4Addr,
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Binding {
    source_key: String,
    measure: String,
    unit: String,
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Grant {
    id: String,
    revision: u64,
    hash: String,
    bindings: Vec<Option<Binding>>,
}

#[derive(Deserialize)]
struct Access {
    grants: Vec<Grant>,
}

fn lower_hex(text: &str, length: usize) -> bool {
    text.len() == length
        && text
            .bytes()
            .all(|byte| byte.is_ascii_digit() || matches!(byte, b'a'..=b'f'))
}

fn valid(grant: &Grant) -> bool {
    grant
        .id
        .strip_prefix("panel_")
        .is_some_and(|id| lower_hex(id, 24))
        && grant.revision > 0
        && lower_hex(&grant.hash, 64)
        && grant.bindings.len() <= 32
}

#[derive(Serialize, Deserialize)]
struct Cache {
    issuer: String,
    saved: u64,
    grants: Vec<Grant>,
}

#[derive(Serialize)]
struct Sample {
    at: u64,
    value: f64,
}

struct Series {
    unit: &'static str,
    updated: Instant,
    points: VecDeque<Sample>,
}

#[derive(Default)]
struct Sensor {
    problem: Option<&'static str>,
    readings: BTreeMap<String, Series>,
}

impl Sensor {
    fn fact(&self, binding: &Binding) -> Value {
        if let Some(reason) = self.problem {
            return state(reason);
        }
        let Some(series) = self.readings.get(&binding.measure) else {
            return state("missing");
        };
        if series.unit != binding.unit {
            return state("missing");
        }
        if series.updated.elapsed() >= STALE {
            return state("stale");
        }
        json!({"kind":"value","points":series.points})
    }

    fn record(&mut self, measure: &str, value: f64, unit: &'static str) {
        let now = Instant::now();
        let at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let series = self
            .readings
            .entry(measure.to_string())
            .or_insert_with(|| Series {
                unit,
                updated: now,
                points: VecDeque::new(),
            });
        if series.unit != unit {
            series.points.clear();
            series.unit = unit;
        }
        series.updated = now;
        if series
            .points
            .back()
            .is_some_and(|last| last.at / 60_000 == at / 60_000)
        {
            series.points.pop_back();
        }
        if series.points.len() == MAX_POINTS {
            series.points.pop_front();
        }
        series.points.push_back(Sample { at, value });
    }
}

fn state(label: &str) -> Value {
    json!({"kind":"state", "state":label})
}

struct Feed {
    cache: Cache,
    expires: Instant,
    sensors: BTreeMap<String, Sensor>,
    revoked: bool,
}

impl Feed {
    fn read(&self, hash: &str) -> Option<Value> {
        if self.revoked || Instant::now() >= self.expires {
            return None;
        }
        let grant = self
            .cache
            .grants
            .iter()
            .find(|grant| bool::from(grant.hash.as_bytes().ct_eq(hash.as_bytes())))?;
        let mut facts = Vec::new();
        for binding in &grant.bindings {
            let fact = match binding {
                None => Value::Null,
                Some(binding) => match self.sensors.get(&binding.source_key) {
                    Some(sensor) => sensor.fact(binding),
                    None => state("missing"),
                },
            };
            facts.push(fact);
        }
        Some(json!({"panelId":grant.id, "revision":grant.revision, "facts":facts}))
    }
}

#[derive(Clone)]
pub struct Panels {
    feed: Arc<Mutex<Feed>>,
    path: PathBuf,
}

impl Panels {
    pub fn start(folder: &Path, url: &str, credential: &str) -> Result<Option<Self>, String> {
        let config = folder.join("panels.json");
        if !config.exists() {
            return Ok(None);
        }
        let settings: Settings =
            serde_json::from_slice(&fs::read(config).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
        if !settings.host.is_private() && !settings.host.is_loopback() {
            return Err("the panel listener needs a private IPv4 address".into());
        }
        let origin = format!("https://{}:{PORT}", settings.host);
        let ca = fs::read_to_string(folder.join("panel-ca.pem")).map_err(|e| e.to_string())?;
        let key = PrivateKeyDer::from_pem_file(folder.join("panel-key.pem"))
            .map_err(|e| e.to_string())?;
        let leaf = CertificateDer::from_pem_file(folder.join("panel-cert.pem"))
            .map_err(|e| e.to_string())?;
        let tls =
            ServerConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
                .with_safe_default_protocol_versions()
                .map_err(|e| e.to_string())?
                .with_no_client_auth()
                .with_single_cert(vec![leaf], key)
                .map_err(|e| e.to_string())?;
        let path = folder.join("panel-grants.json");
        let issuer = format!(
            "{:x}",
            Sha256::digest(format!("{url}\n{credential}\n{origin}\n{ca}"))
        );
        let saved = fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Cache>(&bytes).ok());
        let cache = saved
            .filter(|c| c.issuer == issuer && c.grants.iter().all(valid))
            .unwrap_or(Cache {
                issuer,
                saved: 0,
                grants: vec![],
            });
        let remaining = now_seconds()
            .checked_sub(cache.saved)
            .map(Duration::from_secs)
            .and_then(|age| LEASE.checked_sub(age))
            .unwrap_or_default();
        let feed = Feed {
            cache,
            expires: Instant::now() + remaining,
            sensors: BTreeMap::new(),
            revoked: false,
        };
        let panels = Self {
            feed: Arc::new(Mutex::new(feed)),
            path,
        };
        let client = panels.clone();
        let endpoint = format!("{url}/v1/device-gateways/panels");
        let bearer = format!("Bearer {credential}");
        let registration = json!({"origin":origin,"ca":ca});
        thread::spawn(move || {
            let listener = loop {
                match TcpListener::bind((settings.host, PORT)) {
                    Ok(listener) => break listener,
                    Err(error) => {
                        eprintln!("Cannot listen for panels at {origin}: {error}. Retrying.");
                        thread::sleep(REFRESH);
                    }
                }
            };
            eprintln!("Kiji touchscreen feed listening on {origin}.");
            client.listen(listener, tls);
            client.refresh(&endpoint, &bearer, registration);
        });
        Ok(Some(panels))
    }

    fn listen(&self, listener: TcpListener, tls: ServerConfig) {
        let server = Arc::new(tls);
        let listener = Arc::new(listener);
        for _ in 0..4 {
            let listener = listener.clone();
            let server = server.clone();
            let client = self.clone();
            thread::spawn(move || {
                for connection in listener.incoming() {
                    match connection {
                        Ok(stream) => {
                            let _ = client.serve(stream, server.clone());
                        }
                        Err(_) => thread::sleep(Duration::from_secs(1)),
                    }
                }
            });
        }
    }

    pub fn observe(&self, events: &[Event]) {
        if events.is_empty() {
            return;
        }
        let mut feed = self.feed.lock().unwrap();
        for event in events {
            match event {
                Event::Reading {
                    sensor,
                    measure,
                    value,
                    unit,
                } => {
                    feed.sensors
                        .entry(sensor.clone())
                        .or_default()
                        .record(measure, *value, unit);
                }
                Event::Health { sensor, health } => {
                    let entry = feed.sensors.entry(sensor.clone()).or_default();
                    entry.problem = match health {
                        Health::Ok => None,
                        Health::NotReported => Some("missing"),
                        Health::Warning(problem) | Health::Fault(problem) => match problem.code {
                            ProblemCode::Offline => {
                                entry.readings.clear();
                                Some("offline")
                            }
                            ProblemCode::Silent => Some("stale"),
                            _ => Some("fault"),
                        },
                    };
                }
                Event::Found { .. } | Event::Skipped { .. } => {}
            }
        }
    }

    pub fn forget(&self, sensor: &str) {
        self.feed.lock().unwrap().sensors.remove(sensor);
    }

    pub fn revoke(&self) {
        let mut feed = self.feed.lock().unwrap();
        feed.revoked = true;
        feed.cache.grants.clear();
        self.remove_cache();
    }

    fn remove_cache(&self) {
        if let Err(error) = fs::remove_file(&self.path)
            && error.kind() != io::ErrorKind::NotFound
        {
            eprintln!("Could not remove panel grants: {error}");
        }
    }

    fn replace(&self, grants: Vec<Grant>) {
        let mut feed = self.feed.lock().unwrap();
        if feed.revoked {
            return;
        }
        let saved = now_seconds();
        feed.expires = Instant::now() + LEASE;
        if feed.cache.grants == grants
            && saved
                .checked_sub(feed.cache.saved)
                .is_some_and(|age| age < 3600)
        {
            return;
        }
        feed.cache.grants = grants;
        feed.cache.saved = saved;
        if feed.cache.grants.is_empty() {
            self.remove_cache();
            return;
        }
        let next = self.path.with_extension("json.next");
        let body =
            serde_json::to_string(&feed.cache).expect("grant fields are strings and integers");
        if let Err(error) = crate::write_private(&next, &body)
            .and_then(|()| fs::rename(&next, &self.path).map_err(|e| e.to_string()))
        {
            feed.cache.saved = 0;
            self.remove_cache();
            eprintln!("Could not save the panel grant cache: {error}");
        }
    }

    fn refresh(&self, endpoint: &str, bearer: &str, body: Value) {
        let agent = ureq::AgentBuilder::new()
            .redirects(0)
            .timeout(Duration::from_secs(10))
            .build();
        loop {
            match agent
                .post(endpoint)
                .set("Authorization", bearer)
                .send_json(&body)
            {
                Ok(response) if response.status() == 200 => {
                    let access = serde_json::from_reader::<_, Access>(
                        response.into_reader().take(2 * 1024 * 1024),
                    );
                    match access {
                        Ok(access)
                            if access.grants.len() <= 40 && access.grants.iter().all(valid) =>
                        {
                            self.replace(access.grants)
                        }
                        _ => self.replace(vec![]),
                    }
                }
                Err(ureq::Error::Status(401 | 403, _)) => {
                    self.revoke();
                    return;
                }
                _ => {}
            }
            thread::sleep(REFRESH);
        }
    }

    fn serve(&self, stream: TcpStream, config: Arc<ServerConfig>) -> io::Result<()> {
        stream.set_read_timeout(Some(Duration::from_secs(3)))?;
        stream.set_write_timeout(Some(Duration::from_secs(3)))?;
        let connection = ServerConnection::new(config).map_err(io::Error::other)?;
        let mut tls = StreamOwned::new(connection, stream);
        let mut bytes = [0; 4096];
        let mut count = 0;
        while count < bytes.len() {
            let read = tls.read(&mut bytes[count..])?;
            if read == 0 {
                return Ok(());
            }
            count += read;
            if bytes[..count]
                .windows(4)
                .any(|window| window == b"\r\n\r\n")
            {
                break;
            }
        }
        let mut headers = [httparse::EMPTY_HEADER; 32];
        let mut request = httparse::Request::new(&mut headers);
        if !matches!(
            request.parse(&bytes[..count]),
            Ok(httparse::Status::Complete(_))
        ) {
            return respond(&mut tls, "400 Bad Request", "{}");
        }
        if request.method != Some("GET") || request.path != Some("/v1/panel") {
            return respond(&mut tls, "404 Not Found", "{}");
        }
        let Some(token) = request
            .headers
            .iter()
            .find(|header| header.name.eq_ignore_ascii_case("authorization"))
            .and_then(|header| std::str::from_utf8(header.value).ok())
            .and_then(|auth| auth.strip_prefix("Bearer "))
            .filter(|token| lower_hex(token, 64))
        else {
            return respond(&mut tls, "401 Unauthorized", "{}");
        };
        let hash = format!("{:x}", Sha256::digest(token.as_bytes()));
        let answer = self.feed.lock().unwrap().read(&hash);
        match answer {
            Some(value) => respond(&mut tls, "200 OK", &value.to_string()),
            None => respond(&mut tls, "401 Unauthorized", "{}"),
        }
    }
}

fn respond(stream: &mut impl Write, status: &str, body: &str) -> io::Result<()> {
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )?;
    stream.flush()
}
