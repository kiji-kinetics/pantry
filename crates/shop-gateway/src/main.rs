//! The Pantry shop gateway (Plan 85): a small program on a computer in the shop.
//!
//! It enrolls once with a one-time code, then dials out and holds one socket to
//! the Platform. The shop opens no port, and the Platform never calls it. Only
//! Plan 24's operations cross the socket: health, samples, a pause and its
//! answer, and named cobot tasks. The protocol has no shell, no file transfer
//! and no raw motion command. `packages/control-api/src/device-gateway.ts` owns
//! the protocol.
//!
//! `--simulate` reads devices from a file, so that the whole path runs before
//! any hardware. Plan 90 adds a LAN payment terminal (`terminal`) and a receipt
//! printer with its cash drawer (`printer`). Plan 24 adds the cobot task
//! adapter (`cobot`) for the cobot and oven controllers. The sensor adapter
//! (`sensors`) reports the readings and the health of fridge probes, door
//! contacts and room sensors, LoRaWAN or Wi-Fi, through the `iot-sensors`
//! library.
//!
//! The sensors are read on every tick, also while the gateway has no
//! connection: `backlog` keeps what they did, with its time, until Pantry has
//! it.
//!
//! `relay` runs the same session as `run` with standard input and output in
//! place of the socket, so that a journey can carry the messages.

mod backlog;
mod cobot;
mod journal;
mod printer;
mod sensors;
mod terminal;

use std::fs;
use std::io::{BufRead, ErrorKind, Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
use std::thread;
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{Value, json};
use tungstenite::client::IntoClientRequest;
use tungstenite::handshake::client::Request;
use tungstenite::http::header::{AUTHORIZATION, HeaderValue};
use tungstenite::protocol::frame::coding::CloseCode;
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Message, WebSocket};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const HEARTBEAT: Duration = Duration::from_secs(30);
const SAMPLE_EVERY: Duration = Duration::from_secs(60);
/// The session reads the Platform and the device adapters this often.
const READ_TICK: Duration = Duration::from_millis(100);
const LONGEST_RETRY: Duration = Duration::from_secs(60);
/// A dial with no answer for this long has failed.
const LONGEST_DIAL: Duration = Duration::from_secs(60);
/// A message that the network does not take for this long ends the connection.
const LONGEST_WRITE: Duration = Duration::from_secs(20);
/// The socket close code that says this gateway's access has ended.
const REVOKED_CODE: u16 = 4403;

/// Devices for a run with no hardware. Each entry holds the protocol's own shape.
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Simulation {
    #[serde(default)]
    devices: Vec<Value>,
    #[serde(default)]
    health: Vec<Value>,
    #[serde(default)]
    samples: Vec<Value>,
    /// Health reports to send, each after this many seconds on the connection.
    #[serde(default)]
    events: Vec<ScheduledHealth>,
    /// Seconds between heartbeats and between samples, for a short journey.
    heartbeat_seconds: Option<u64>,
    sample_seconds: Option<u64>,
    /// A JPEG file that a simulated camera sends when Pantry asks for a snapshot.
    snapshot_file: Option<PathBuf>,
    /// Simulated LAN payment terminal outcomes (Plan 90 Phase 4A).
    #[serde(default)]
    terminal_outcomes: Vec<terminal::SimulatedTerminalRule>,
    /// Simulated receipt printers (Plan 90 Phase 5).
    #[serde(default)]
    printers: Vec<printer::SimulatedPrinter>,
    /// Cobot and oven controllers, in the shape of `cobots.json` (Plan 24).
    #[serde(default)]
    cobots: Vec<cobot::ControllerAddress>,
}

/// The device adapters of this computer.
struct Adapters {
    terminals: terminal::TerminalJournal,
    printers: printer::Printers,
    cobots: cobot::Cobots,
    sensors: sensors::Sensors,
}

impl Adapters {
    fn load(folder: &Path, simulation: &Simulation) -> Result<Self, String> {
        Ok(Self {
            terminals: terminal::TerminalJournal::load(folder)?,
            printers: printer::Printers::load(folder, simulation.printers.clone())?,
            cobots: cobot::Cobots::load(folder, simulation.cobots.clone())?,
            sensors: sensors::Sensors::load(folder)?,
        })
    }
}

/// What a gateway does after a task message.
enum TaskReply {
    Send(Vec<Value>),
    /// The simulation drops the socket after the journal holds the outcome.
    Drop,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ScheduledHealth {
    after_seconds: u64,
    reports: Vec<Value>,
}

enum RunEnd {
    /// The Platform ended this gateway's access. It must not connect again.
    Revoked,
    Dropped(String),
    /// The relay's input says the Platform side connected again.
    Reconnected,
    /// The relay's input ended.
    InputClosed,
}

/// What the session hears from the Platform side.
enum Heard {
    /// One message.
    Message(String),
    /// Everything that was sent before this mark got there.
    Reached(u64),
    /// A quiet tick.
    Nothing,
}

/// Where the session reads the Platform's messages and sends its own.
trait Platform {
    fn send(&mut self, message: &Value) -> Result<(), String>;
    /// Asks the Platform side to say when it has everything sent before this
    /// mark. The answer is `Heard::Reached`.
    fn ask(&mut self, mark: u64) -> Result<(), String>;
    fn receive(&mut self) -> Result<Heard, RunEnd>;
    /// The Platform's address and this gateway's credential, for an upload.
    fn uploads(&self) -> Option<(&str, &str)>;
}

type WebSocketStream = WebSocket<MaybeTlsStream<TcpStream>>;

/// The real socket to the Platform.
struct Socket<'a> {
    socket: WebSocketStream,
    url: &'a str,
    credential: &'a str,
    /// The answers to `ask` stop when the network is gone. The computer's own
    /// socket stays open for many minutes then.
    silence: Duration,
    last_heard: Instant,
    /// The Platform side answered one time, so a silence means something.
    answers: bool,
}

impl Platform for Socket<'_> {
    fn send(&mut self, message: &Value) -> Result<(), String> {
        self.socket
            .send(Message::text(message.to_string()))
            .map_err(|error| error.to_string())
    }

    /// A WebSocket ping. Cloudflare answers it without a call of Pantry's
    /// code, and does not bill it.
    fn ask(&mut self, mark: u64) -> Result<(), String> {
        self.socket
            .send(Message::Ping(mark.to_be_bytes().to_vec().into()))
            .map_err(|error| error.to_string())
    }

    fn receive(&mut self) -> Result<Heard, RunEnd> {
        let heard = match self.socket.read() {
            Ok(Message::Text(text)) => Heard::Message(text.as_str().to_string()),
            Ok(Message::Pong(mark)) => {
                self.answers = true;
                <[u8; 8]>::try_from(mark.as_ref()).map_or(Heard::Nothing, |mark| {
                    Heard::Reached(u64::from_be_bytes(mark))
                })
            }
            Ok(Message::Close(frame)) => {
                let code = frame.as_ref().map(|close| close.code);
                if code == Some(CloseCode::from(REVOKED_CODE)) {
                    return Err(RunEnd::Revoked);
                }
                return Err(RunEnd::Dropped(format!("closed with {code:?}")));
            }
            Ok(_) => Heard::Nothing,
            Err(tungstenite::Error::Io(error))
                if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) =>
            {
                if self.answers && self.last_heard.elapsed() >= self.silence {
                    return Err(RunEnd::Dropped("Kiji Pantry stopped answering".into()));
                }
                return Ok(Heard::Nothing);
            }
            Err(error) => return Err(RunEnd::Dropped(error.to_string())),
        };
        self.last_heard = Instant::now();
        Ok(heard)
    }

    fn uploads(&self) -> Option<(&str, &str)> {
        Some((self.url, self.credential))
    }
}

/// Standard input and output in place of the socket: each input line is one
/// Platform message, or a local `{"relay":"connected"}` or
/// `{"relay":"disconnected"}`. Each output line is one gateway message.
struct Relay {
    lines: Receiver<String>,
    connected: bool,
    /// What went to standard output is there.
    reached: Option<u64>,
}

impl Relay {
    fn local(line: &str) -> Option<String> {
        serde_json::from_str::<Value>(line)
            .ok()?
            .get("relay")?
            .as_str()
            .map(str::to_string)
    }

    /// Waits for `{"relay":"connected"}`, and watches the sensors. The
    /// Platform's messages in between are lost, as they are on a dropped
    /// socket.
    fn wait_for_connect(&mut self, adapters: &mut Adapters) -> bool {
        loop {
            adapters.sensors.watch();
            match self.lines.recv_timeout(READ_TICK) {
                Ok(line) if Relay::local(&line).as_deref() == Some("connected") => {
                    self.connected = true;
                    return true;
                }
                Ok(_) | Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return false,
            }
        }
    }
}

impl Platform for Relay {
    fn send(&mut self, message: &Value) -> Result<(), String> {
        let mut out = std::io::stdout().lock();
        writeln!(out, "{message}")
            .and_then(|()| out.flush())
            .map_err(|error| error.to_string())
    }

    fn ask(&mut self, mark: u64) -> Result<(), String> {
        self.reached = Some(mark);
        Ok(())
    }

    fn receive(&mut self) -> Result<Heard, RunEnd> {
        if let Some(mark) = self.reached.take() {
            return Ok(Heard::Reached(mark));
        }
        match self.lines.recv_timeout(READ_TICK) {
            Ok(line) => match Relay::local(&line).as_deref() {
                Some("connected") => Err(RunEnd::Reconnected),
                Some("disconnected") => {
                    self.connected = false;
                    Err(RunEnd::Dropped("relay disconnected".into()))
                }
                _ => Ok(Heard::Message(line)),
            },
            Err(RecvTimeoutError::Timeout) => Ok(Heard::Nothing),
            Err(RecvTimeoutError::Disconnected) => Err(RunEnd::InputClosed),
        }
    }

    fn uploads(&self) -> Option<(&str, &str)> {
        None
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.first().map(String::as_str) {
        Some("enroll") => enroll(&args[1..]),
        Some("run") => run(&args[1..]),
        Some("relay") => relay(&args[1..]),
        Some("answer") => answer_once(&args[1..]),
        Some("version") => {
            println!("{VERSION}");
            Ok(())
        }
        _ => Err(
            "usage: shop-gateway enroll --url U --organisation O --gateway G --code C | run [--simulate FILE] | relay [--simulate FILE] | answer [--simulate FILE] | version"
                .to_string(),
        ),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}

fn option(args: &[String], name: &str) -> Option<String> {
    args.iter()
        .position(|arg| arg == name)
        .and_then(|index| args.get(index + 1))
        .cloned()
}

fn required(args: &[String], name: &str) -> Result<String, String> {
    option(args, name).ok_or_else(|| format!("{name} is required"))
}

/// A text field of a message.
fn str_field<'a>(value: &'a Value, name: &str) -> Result<&'a str, String> {
    value
        .get(name)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("missing {name}"))
}

fn home() -> Result<PathBuf, String> {
    if let Ok(path) = std::env::var("PANTRY_GATEWAY_HOME") {
        return Ok(PathBuf::from(path));
    }
    std::env::var("HOME")
        .map(|home| Path::new(&home).join(".pantry-gateway"))
        .map_err(|_| "HOME is not set".to_string())
}

fn write_private(path: &Path, contents: &str) -> Result<(), String> {
    use std::os::unix::fs::OpenOptionsExt;
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(path)
        .map_err(|error| format!("{}: {error}", path.display()))?;
    file.write_all(contents.as_bytes())
        .map_err(|error| format!("{}: {error}", path.display()))
}

/// The code works one time. The credential stays in a file only this user reads.
fn enroll(args: &[String]) -> Result<(), String> {
    let url = required(args, "--url")?;
    let organisation = required(args, "--organisation")?;
    let gateway = required(args, "--gateway")?;
    let code = required(args, "--code")?;
    let folder = home()?;
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let response = ureq::post(&format!(
        "{}/v1/device-gateways/enroll",
        url.trim_end_matches('/')
    ))
    .send_json(json!({
        "organisationId": organisation,
        "gatewayId": gateway,
        "code": code,
    }))
    .map_err(|error| match error {
        ureq::Error::Status(401, _) => {
            "Kiji Pantry refused this code. It works one time and ends in 15 minutes.".to_string()
        }
        other => format!("The enrollment failed: {other}"),
    })?;
    let body: Value = response.into_json().map_err(|error| error.to_string())?;
    let credential = body
        .get("credential")
        .and_then(Value::as_str)
        .ok_or("The answer holds no credential.")?;
    write_private(&folder.join("credential"), credential)?;
    write_private(&folder.join("url"), url.trim_end_matches('/'))?;
    println!("This gateway is enrolled.");
    Ok(())
}

fn read_simulation(args: &[String]) -> Result<Simulation, String> {
    match option(args, "--simulate") {
        Some(path) => {
            let text = fs::read_to_string(&path).map_err(|error| format!("{path}: {error}"))?;
            serde_json::from_str(&text).map_err(|error| format!("{path}: {error}"))
        }
        None => Ok(Simulation::default()),
    }
}

/// Answers one task message from standard input, with the same journals as
/// `run`, and writes each answer on one line. A journey drives the real
/// adapters with it, and a person can check a printer without a socket.
fn answer_once(args: &[String]) -> Result<(), String> {
    let folder = home()?;
    let simulation = read_simulation(args)?;
    let mut adapters = Adapters::load(&folder, &simulation)?;
    let mut text = String::new();
    std::io::stdin()
        .read_to_string(&mut text)
        .map_err(|error| error.to_string())?;
    let message: Value = serde_json::from_str(&text).map_err(|error| error.to_string())?;
    match answer_task(&message, &simulation, &mut adapters) {
        Some(Ok(TaskReply::Send(answers))) => {
            for answer in answers {
                println!("{answer}");
            }
            Ok(())
        }
        Some(Ok(TaskReply::Drop)) => Ok(()),
        Some(Err(error)) => Err(error),
        None => Err("This message is not a device task.".to_string()),
    }
}

/// The answer to a task for a payment terminal, a receipt printer, a cobot or
/// the oven. None for a message of another kind.
fn answer_task(
    message: &Value,
    simulation: &Simulation,
    adapters: &mut Adapters,
) -> Option<Result<TaskReply, String>> {
    if let Some(reply) = adapters.cobots.handle(message) {
        return Some(reply.map(TaskReply::Send));
    }
    let reply = match message.get("type").and_then(Value::as_str)? {
        "terminal_collect" => adapters
            .terminals
            .handle_collect(message, &simulation.terminal_outcomes)
            .map(|action| match action {
                terminal::TerminalAction::SendResult(result) => TaskReply::Send(vec![result]),
                terminal::TerminalAction::SimulateSocketDrop => TaskReply::Drop,
            }),
        "terminal_cancel" => adapters
            .terminals
            .handle_cancel(message)
            .map(|result| TaskReply::Send(vec![result])),
        "terminal_inquire" => adapters
            .terminals
            .handle_inquire(message)
            .map(|result| TaskReply::Send(vec![result])),
        "receipt_print" | "cash_drawer_kick" => {
            adapters.printers.handle(message).map(TaskReply::Send)
        }
        _ => return None,
    };
    Some(reply)
}

/// Runs `work` in its own thread and watches the sensors until it ends. None
/// when it takes longer than `longest`: its result is dropped then.
fn watch_during<T: Send + 'static>(
    adapters: &mut Adapters,
    longest: Duration,
    work: impl FnOnce() -> T + Send + 'static,
) -> Option<T> {
    let (sender, result) = channel();
    thread::spawn(move || {
        let _ = sender.send(work());
    });
    let started = Instant::now();
    while started.elapsed() < longest {
        adapters.sensors.watch();
        if let Ok(value) = result.recv_timeout(READ_TICK) {
            return Some(value);
        }
    }
    None
}

/// Waits, and watches the sensors.
fn watch_for(adapters: &mut Adapters, wait: Duration) {
    let started = Instant::now();
    while started.elapsed() < wait {
        adapters.sensors.watch();
        thread::sleep(READ_TICK);
    }
}

/// The folder, the simulation and the adapters of a long session.
fn start(args: &[String]) -> Result<(PathBuf, Simulation, Adapters), String> {
    let folder = home()?;
    let simulation = read_simulation(args)?;
    let mut adapters = Adapters::load(&folder, &simulation)?;
    adapters.cobots.wait_for_devices();
    Ok((folder, simulation, adapters))
}

fn run(args: &[String]) -> Result<(), String> {
    let (folder, simulation, mut adapters) = start(args)?;
    let credential = fs::read_to_string(folder.join("credential"))
        .map_err(|_| "This gateway is not enrolled. Run the install command.".to_string())?;
    let url = fs::read_to_string(folder.join("url")).map_err(|error| error.to_string())?;
    let mut wait = Duration::from_secs(1);
    loop {
        let started = Instant::now();
        match connect_and_serve(url.trim(), credential.trim(), &simulation, &mut adapters) {
            RunEnd::Revoked => {
                println!("Kiji Pantry ended this gateway's access. It will not connect again.");
                return Ok(());
            }
            RunEnd::Dropped(reason) => eprintln!("The connection ended: {reason}"),
            RunEnd::Reconnected | RunEnd::InputClosed => {}
        }
        // A connection that lasted resets the wait. A failing one backs off.
        if started.elapsed() > LONGEST_RETRY {
            wait = Duration::from_secs(1);
        }
        watch_for(&mut adapters, wait);
        wait = (wait * 2).min(LONGEST_RETRY);
    }
}

/// The session of `run` on standard input and output. It starts connected.
fn relay(args: &[String]) -> Result<(), String> {
    let (_, simulation, mut adapters) = start(args)?;
    let (sender, lines) = channel();
    thread::spawn(move || {
        for line in std::io::stdin().lock().lines() {
            let Ok(line) = line else { break };
            if !line.trim().is_empty() && sender.send(line).is_err() {
                break;
            }
        }
    });
    let mut relay = Relay {
        lines,
        connected: true,
        reached: None,
    };
    loop {
        match serve(&mut relay, &simulation, &mut adapters) {
            RunEnd::Revoked | RunEnd::InputClosed => return Ok(()),
            RunEnd::Reconnected => {}
            RunEnd::Dropped(reason) => {
                eprintln!("The relay connection ended: {reason}");
                if !relay.connected && !relay.wait_for_connect(&mut adapters) {
                    return Ok(());
                }
            }
        }
    }
}

fn socket_url(url: &str) -> String {
    let base = url
        .replacen("https://", "wss://", 1)
        .replacen("http://", "ws://", 1);
    format!("{base}/v1/device-gateways/socket")
}

fn dial(request: Request) -> Result<WebSocketStream, RunEnd> {
    match tungstenite::connect(request) {
        Ok((socket, _)) => Ok(socket),
        Err(tungstenite::Error::Http(response)) if response.status() == 401 => Err(RunEnd::Revoked),
        Err(error) => Err(RunEnd::Dropped(error.to_string())),
    }
}

fn connect_and_serve(
    url: &str,
    credential: &str,
    simulation: &Simulation,
    adapters: &mut Adapters,
) -> RunEnd {
    let mut request = match socket_url(url).into_client_request() {
        Ok(request) => request,
        Err(error) => return RunEnd::Dropped(error.to_string()),
    };
    let value = match HeaderValue::from_str(&format!("Bearer {credential}")) {
        Ok(value) => value,
        Err(error) => return RunEnd::Dropped(error.to_string()),
    };
    request.headers_mut().insert(AUTHORIZATION, value);
    let socket = match watch_during(adapters, LONGEST_DIAL, || dial(request)) {
        Some(Ok(socket)) => socket,
        Some(Err(end)) => return end,
        None => return RunEnd::Dropped("Kiji Pantry did not answer".to_string()),
    };
    if let Err(error) = set_timeouts(&socket) {
        return RunEnd::Dropped(error);
    }
    println!("Connected to Kiji Pantry.");
    let mut platform = Socket {
        socket,
        url,
        credential,
        silence: heartbeat_of(simulation) * 5 / 2,
        last_heard: Instant::now(),
        answers: false,
    };
    serve(&mut platform, simulation, adapters)
}

/// A read returns after a tick, and a write that the network does not take
/// ends the connection.
fn set_timeouts(socket: &WebSocketStream) -> Result<(), String> {
    let stream: &TcpStream = match socket.get_ref() {
        MaybeTlsStream::Plain(stream) => stream,
        MaybeTlsStream::Rustls(stream) => stream.get_ref(),
        _ => return Err("This TLS stream is not supported.".to_string()),
    };
    stream
        .set_read_timeout(Some(READ_TICK))
        .and_then(|()| stream.set_write_timeout(Some(LONGEST_WRITE)))
        .map_err(|error| error.to_string())
}

fn heartbeat_of(simulation: &Simulation) -> Duration {
    simulation
        .heartbeat_seconds
        .map_or(HEARTBEAT, Duration::from_secs)
}

/// The hello: the simulated devices and each device that an adapter found,
/// with the health now of each sensor that has no change to tell.
fn hello(simulation: &Simulation, adapters: &mut Adapters) -> Value {
    let mut devices = simulation.devices.clone();
    let found = adapters
        .printers
        .found_devices()
        .into_iter()
        .chain(adapters.cobots.found_devices())
        .chain(adapters.sensors.found_devices());
    for device in found {
        if !devices
            .iter()
            .any(|known| known["sourceKey"] == device["sourceKey"])
        {
            devices.push(device);
        }
    }
    let mut health = simulation.health.clone();
    health.extend(adapters.sensors.health_reports());
    json!({
        "type": "hello",
        "serviceVersion": VERSION,
        "devices": devices,
        "health": health,
    })
}

/// One connection's session: the same for the socket and for the relay.
fn serve(platform: &mut dyn Platform, simulation: &Simulation, adapters: &mut Adapters) -> RunEnd {
    let heartbeat = heartbeat_of(simulation);
    let sample_every = simulation
        .sample_seconds
        .map_or(SAMPLE_EVERY, Duration::from_secs);
    adapters.sensors.backlog().restart();
    if let Err(error) = platform.send(&hello(simulation, adapters)) {
        return RunEnd::Dropped(error);
    }
    let connected = Instant::now();
    // The first ask goes out at once, so that a silence counts from the start.
    let mut last_heartbeat: Option<Instant> = None;
    let mut last_sample: Option<Instant> = None;
    let mut sent_events = vec![false; simulation.events.len()];
    // The Platform records a hello first, so a report waits for its welcome:
    // each report for the first one, and the sensors' reports for the hello
    // that names a sensor that the broker found.
    let mut hellos = 1u32;
    let mut welcomes = 0u32;
    let mut sensors_after = 1u32;
    // The welcome says if this Pantry takes the age of a report.
    let mut late_reports = false;
    loop {
        adapters.sensors.watch();
        let welcomed = welcomes > 0;
        if last_heartbeat.is_none_or(|at| at.elapsed() >= heartbeat) {
            let beat = match last_heartbeat {
                Some(_) => platform.send(&json!({ "type": "heartbeat" })),
                None => Ok(()),
            };
            let mark = adapters.sensors.backlog().next_mark();
            if let Err(error) = beat.and_then(|()| platform.ask(mark)) {
                return RunEnd::Dropped(error);
            }
            last_heartbeat = Some(Instant::now());
        }
        if welcomed
            && !simulation.samples.is_empty()
            && last_sample.is_none_or(|at| at.elapsed() >= sample_every)
        {
            let message = json!({ "type": "samples", "samples": simulation.samples });
            if let Err(error) = platform.send(&message) {
                return RunEnd::Dropped(error);
            }
            last_sample = Some(Instant::now());
        }
        for (index, event) in simulation.events.iter().enumerate() {
            if welcomed
                && !sent_events[index]
                && connected.elapsed() >= Duration::from_secs(event.after_seconds)
            {
                let message = json!({ "type": "health", "reports": event.reports });
                if let Err(error) = platform.send(&message) {
                    return RunEnd::Dropped(error);
                }
                sent_events[index] = true;
            }
        }
        if welcomed {
            let mut messages = adapters.cobots.tick();
            // A controller that reported a new device changes the hello, and
            // so does a sensor that the broker found.
            let found = adapters.sensors.found_new();
            if adapters.cobots.take_devices_changed() || found {
                messages.insert(0, hello(simulation, adapters));
                hellos += 1;
                if found {
                    sensors_after = hellos;
                }
            }
            for message in &messages {
                if let Err(error) = platform.send(message) {
                    return RunEnd::Dropped(error);
                }
            }
        }
        if welcomes >= sensors_after {
            let reports = adapters.sensors.backlog().messages(late_reports);
            for message in &reports {
                if let Err(error) = platform.send(message) {
                    return RunEnd::Dropped(error);
                }
            }
            if !reports.is_empty() {
                let mark = adapters.sensors.backlog().next_mark();
                if let Err(error) = platform.ask(mark) {
                    return RunEnd::Dropped(error);
                }
            }
        }
        match platform.receive() {
            Ok(Heard::Message(text)) => match answer(platform, &text, simulation, adapters) {
                Ok(Some(welcome)) => {
                    welcomes += 1;
                    late_reports = welcome.late_reports;
                    if welcomes == 1 {
                        // Pantry may have missed reports while it was away.
                        adapters.cobots.reopen();
                    }
                }
                Ok(None) => {}
                Err(error) => return RunEnd::Dropped(error),
            },
            Ok(Heard::Reached(mark)) => adapters.sensors.backlog().reached(mark),
            Ok(Heard::Nothing) => {}
            Err(end) => return end,
        }
    }
}

/// What the Platform's welcome says.
struct Welcome {
    /// Pantry takes `agoMs` in a health report and in a sample. A Pantry that
    /// does not know the field closes the socket on it.
    late_reports: bool,
}

/// A pause stops work at the adapter. A simulated device only answers. Returns
/// the welcome when this message is one.
fn answer(
    platform: &mut dyn Platform,
    text: &str,
    simulation: &Simulation,
    adapters: &mut Adapters,
) -> Result<Option<Welcome>, String> {
    let message: Value = serde_json::from_str(text).map_err(|error| error.to_string())?;
    match answer_task(&message, simulation, adapters) {
        Some(Ok(TaskReply::Send(answers))) => {
            for answer in &answers {
                platform.send(answer)?;
            }
            return Ok(None);
        }
        Some(Ok(TaskReply::Drop)) => return Err("simulated mid-flight socket drop".to_string()),
        // The connection ends, so the Platform marks the task's result unknown.
        Some(Err(error)) => return Err(format!("A device task failed: {error}")),
        None => {}
    }
    match message.get("type").and_then(Value::as_str) {
        Some("welcome") => Ok(Some(Welcome {
            late_reports: message["lateReports"] == true,
        })),
        Some("pause" | "resume" | "stop") => {
            let request = message.get("requestId").cloned().unwrap_or(Value::Null);
            eprintln!("Kiji Pantry sent {text}");
            platform.send(&json!({ "type": "ack", "requestId": request, "outcome": "done" }))?;
            Ok(None)
        }
        Some("snapshot") => {
            let request = message
                .get("requestId")
                .and_then(Value::as_str)
                .unwrap_or("");
            let outcome = match send_snapshot(request, simulation, platform.uploads()) {
                Ok(()) => "done",
                Err(error) => {
                    eprintln!("The snapshot failed: {error}");
                    "refused"
                }
            };
            platform.send(&json!({ "type": "ack", "requestId": request, "outcome": outcome }))?;
            Ok(None)
        }
        Some("refused") => {
            eprintln!("Kiji Pantry refused a report: {text}");
            Ok(None)
        }
        // Pantry asks for the sensors' limits after its welcome. A Pantry
        // that does not know this message never asks, so it never gets one.
        Some("sensor_limits_read") => {
            if let Some(report) = adapters.sensors.limits_now() {
                platform.send(&report)?;
            }
            Ok(None)
        }
        Some("sensor_limits_set") => {
            match adapters.sensors.set_limits(&message) {
                Ok(report) => platform.send(&report)?,
                Err(error) => eprintln!("Kiji Pantry sent limits that cannot hold: {error}"),
            }
            Ok(None)
        }
        // A person removed a device on the Devices page.
        Some("sensor_forget") => {
            adapters.sensors.forget(&message);
            Ok(None)
        }
        _ => Ok(None),
    }
}

/// Sends one still image. The gateway keeps no copy and no video.
fn send_snapshot(
    request: &str,
    simulation: &Simulation,
    uploads: Option<(&str, &str)>,
) -> Result<(), String> {
    let path = simulation
        .snapshot_file
        .as_ref()
        .ok_or("This gateway has no camera adapter.")?;
    let (url, credential) = uploads.ok_or("A relay session uploads no image.")?;
    let bytes = fs::read(path).map_err(|error| format!("{}: {error}", path.display()))?;
    let snapshot = request.split(':').next().unwrap_or("");
    ureq::post(&format!("{url}/v1/device-gateways/snapshots/{snapshot}"))
        .set("authorization", &format!("Bearer {credential}"))
        .set("content-type", "image/jpeg")
        .send_bytes(&bytes)
        .map_err(|error| error.to_string())?;
    Ok(())
}
