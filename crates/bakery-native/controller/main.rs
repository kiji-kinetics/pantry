//! The cobot controller simulator (Plan 24 S2). It answers on localhost like
//! the controllers of two FAIRINO FR10 arms and one deck oven: one TCP port
//! for each device and one control port. Each move gets its time, its pickup
//! and its outcome from a MuJoCo run of the FR10 oven cell. See README.md.
//!
//! The simulator has no physical dispatch authority. It is the stand-in for
//! real controllers behind the shop gateway's `cobot` adapter.
#![deny(unsafe_code)]

mod live_physics;
mod owner;
mod physics;
mod port;
mod receipt;
mod sim;

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::thread::{self, JoinHandle};
use std::time::Duration;

use anyhow::{Context, Result, ensure};
use bakery_native::assets::{Assets, Cell};
use clap::Parser;
use serde_json::json;

use crate::owner::{Owner, Reply, SimHandle, SystemClock};
use crate::physics::Physics;
use crate::sim::{DEVICES, Sim};

#[derive(Parser)]
#[command(
    about = "Simulated cobot and oven controllers on localhost; no physical dispatch authority"
)]
struct Args {
    /// The repository root, which holds the verified model assets.
    #[arg(long, default_value = ".")]
    root: PathBuf,
    /// The first port: cobot-1 on PORT, cobot-2 on PORT+1, oven-1 on PORT+2
    /// and the control port on PORT+3. With 0, the system picks four free
    /// ports, and the ready line names them.
    #[arg(long, default_value_t = 47110)]
    port: u16,
    /// Device seconds for each wall second.
    #[arg(long, default_value_t = 1.0)]
    time_scale: f64,
    /// A folder for `controller-state.json`, the `state` answer after each
    /// change. Tasks do not survive a restart.
    #[arg(long)]
    state_dir: Option<PathBuf>,
    /// Optional JSONL file where each terminal task appends its SHA-256
    /// chained Plan 24 governed receipt. Defaults to
    /// `<state_dir>/governed-receipts.jsonl` when `--state-dir` is set.
    #[arg(long)]
    receipt_log: Option<PathBuf>,
    /// The FR10 oven cell fixture (`separate` or `spanner-oven`).
    #[arg(long, value_enum, default_value_t = Cell::Separate)]
    cell: Cell,
}

const CONNECTIONS_COUNT_MAX: usize = 32;
const LINE_BYTES_MAX: usize = 65_536;

const _: () = assert!(CONNECTIONS_COUNT_MAX > 0);
const _: () = assert!(LINE_BYTES_MAX > 0);

fn main() -> Result<()> {
    let args = Args::parse();
    ensure!(
        args.time_scale > 0. && args.time_scale <= 1000.,
        "--time-scale is above 0 and at most 1000"
    );
    ensure!(
        args.port <= u16::MAX - 3,
        "--port leaves no room for four ports"
    );
    ensure!(
        matches!(args.cell, Cell::Separate | Cell::SpannerOven),
        "--cell must be separate or spanner-oven"
    );
    let assets = Assets::load(&args.root).context("Load the model assets from --root")?;
    let physics = Physics::run(&assets, args.cell)?;
    let state_file = match &args.state_dir {
        Some(dir) => {
            std::fs::create_dir_all(dir)?;
            Some(dir.join("controller-state.json"))
        }
        None => None,
    };
    let receipt_log = args.receipt_log.clone().or_else(|| {
        args.state_dir
            .as_ref()
            .map(|dir| dir.join("governed-receipts.jsonl"))
    });
    let summary: Vec<_> = physics
        .all()
        .iter()
        .map(|timeline| {
            json!({
                "case": timeline.case,
                "digest": timeline.digest,
                "seconds": timeline.seconds,
                "end": timeline.end,
            })
        })
        .collect();
    let sim = Sim::new(physics, args.time_scale, state_file, receipt_log);
    let door_actuation = json!(sim.door_actuation());
    let coupled_two_arm = json!(sim.coupled_two_arm());
    let (handle, owner) = Owner::new(sim, SystemClock::start());
    let mut ports = serde_json::Map::new();
    let port = |offset: usize| match args.port {
        0 => 0,
        first => first + offset as u16,
    };
    for (index, key) in DEVICES.iter().enumerate() {
        let listener = bind(port(index))?;
        ports.insert((*key).into(), json!(listener.local_addr()?.port()));
        let handle = handle.clone();
        thread::spawn(move || serve_device(listener, index, handle));
    }
    let control = bind(port(DEVICES.len()))?;
    ports.insert("control".into(), json!(control.local_addr()?.port()));
    thread::spawn(move || serve_control(control, handle));
    println!(
        "{}",
        json!({
            "event": "ready",
            "ports": ports,
            "timeScale": args.time_scale,
            "physics": summary,
            "doorActuation": door_actuation,
            "coupledTwoArm": coupled_two_arm,
        })
    );
    std::io::stdout().flush()?;
    owner.run();
    Ok(())
}

fn bind(port: u16) -> Result<TcpListener> {
    TcpListener::bind(("127.0.0.1", port)).with_context(|| format!("Bind 127.0.0.1:{port}"))
}

fn prepare(stream: &TcpStream) -> std::io::Result<()> {
    stream.set_nodelay(true)?;
    stream.set_write_timeout(Some(Duration::from_secs(1)))
}

fn read_line(reader: &mut impl BufRead) -> Option<String> {
    let mut bytes = Vec::new();
    let read_bytes_max = LINE_BYTES_MAX as u64 + 1;
    reader
        .by_ref()
        .take(read_bytes_max)
        .read_until(b'\n', &mut bytes)
        .ok()?;
    if bytes.is_empty() {
        return None;
    }
    if bytes.last() == Some(&b'\n') {
        bytes.pop();
        if bytes.last() == Some(&b'\r') {
            bytes.pop();
        }
    }
    if bytes.len() > LINE_BYTES_MAX {
        return None;
    }
    String::from_utf8(bytes).ok()
}

#[derive(Default)]
struct Connections {
    readers: Vec<JoinHandle<()>>,
}

impl Connections {
    fn has_room(&mut self) -> bool {
        self.readers.retain(|reader| !reader.is_finished());
        self.readers.len() < CONNECTIONS_COUNT_MAX
    }

    fn add(&mut self, reader: JoinHandle<()>) {
        assert!(self.readers.len() < CONNECTIONS_COUNT_MAX, "a port is full");
        self.readers.push(reader);
    }
}

/// Each connection of a device port gets every event of the device.
fn serve_device(listener: TcpListener, index: usize, sim: SimHandle) {
    let mut connections = Connections::default();
    let mut connection_next: u64 = 0;
    for stream in listener.incoming() {
        let Ok(stream) = stream else { continue };
        if !connections.has_room() {
            continue;
        }
        let Ok(writer) = prepare(&stream).and_then(|()| stream.try_clone()) else {
            continue;
        };
        let connection = connection_next;
        connection_next += 1;
        if sim.subscribe(index, connection, Box::new(writer)).is_err() {
            return;
        }
        let sim = sim.clone();
        connections.add(thread::spawn(move || {
            let mut reader = BufReader::new(stream);
            while let Some(line) = read_line(&mut reader) {
                if !line.trim().is_empty() && sim.device_op(index, line).is_err() {
                    return;
                }
            }
            let _ = sim.unsubscribe(index, connection);
        }));
    }
}

/// One JSON line in, one line out.
fn serve_control(listener: TcpListener, sim: SimHandle) {
    let mut connections = Connections::default();
    for stream in listener.incoming() {
        let Ok(mut stream) = stream else { continue };
        if !connections.has_room() {
            continue;
        }
        let sim = sim.clone();
        connections.add(thread::spawn(move || {
            let Ok(reader) = prepare(&stream).and_then(|()| stream.try_clone()) else {
                return;
            };
            let mut reader = BufReader::new(reader);
            while let Some(line) = read_line(&mut reader) {
                if line.trim().is_empty() {
                    continue;
                }
                let Ok(answer) = sim.control(line).and_then(Reply::wait) else {
                    break;
                };
                if writeln!(stream, "{answer}").is_err() {
                    break;
                }
            }
        }));
    }
}
