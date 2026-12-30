//! One thread owns the simulator. The connection threads hold a `SimHandle`
//! and send commands on a bounded queue, so no thread waits for a lock.
//!
//! - Order: the owner runs the commands in the order of the queue, one at a
//!   time, and ticks between two commands.
//! - A full queue holds the sender. Its connection reads no more lines until
//!   there is room.
//! - The owner ends when every handle is dropped. When the owner is gone, each
//!   call returns `OwnerGone`; no call waits forever.
use std::net::TcpStream;
use std::sync::mpsc::{Receiver, RecvTimeoutError, SyncSender, sync_channel};
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::sim::Sim;

/// The pause between two ticks of the devices.
const TICK: Duration = Duration::from_millis(20);
/// The commands that can wait for the owner.
const QUEUE: usize = 64;

enum Command {
    Subscribe {
        device: usize,
        stream: TcpStream,
    },
    DeviceOp {
        device: usize,
        line: String,
    },
    Control {
        line: String,
        reply: SyncSender<Value>,
    },
}

/// The simulator ended, so it takes no command and gives no answer.
#[derive(Debug)]
pub struct OwnerGone;

#[derive(Clone)]
pub struct SimHandle {
    commands: SyncSender<Command>,
}

impl SimHandle {
    /// Sends every later event of the device to this connection.
    pub fn subscribe(&self, device: usize, stream: TcpStream) -> Result<(), OwnerGone> {
        self.send(Command::Subscribe { device, stream })
    }

    /// One line from the gateway. The device answers with events.
    pub fn device_op(&self, device: usize, line: String) -> Result<(), OwnerGone> {
        self.send(Command::DeviceOp { device, line })
    }

    /// One line on the control port, and its answer.
    pub fn control(&self, line: String) -> Result<Value, OwnerGone> {
        let (reply, answer) = sync_channel(1);
        self.send(Command::Control { line, reply })?;
        // An owner that ends drops the queue and each reply sender in it.
        answer.recv().map_err(|_| OwnerGone)
    }

    fn send(&self, command: Command) -> Result<(), OwnerGone> {
        self.commands.send(command).map_err(|_| OwnerGone)
    }
}

/// The simulator and its queue, before `run` starts.
pub struct Owner {
    sim: Sim,
    commands: Receiver<Command>,
}

impl Owner {
    pub fn new(sim: Sim) -> (SimHandle, Self) {
        let (commands, queue) = sync_channel(QUEUE);
        let owner = Self {
            sim,
            commands: queue,
        };
        (SimHandle { commands }, owner)
    }

    /// Runs the commands and advances the devices until the last handle is
    /// dropped. A tick that is due runs after at most one more command, so a
    /// busy connection does not stop the clocks.
    pub fn run(mut self) {
        let mut last = Instant::now();
        let mut due = last + TICK;
        loop {
            let wait = due.saturating_duration_since(Instant::now());
            match self.commands.recv_timeout(wait) {
                Ok(command) => self.apply(command),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            let now = Instant::now();
            if now >= due {
                self.sim.tick(now.duration_since(last).as_secs_f64());
                last = now;
                due = Instant::now() + TICK;
            }
        }
    }

    fn apply(&mut self, command: Command) {
        match command {
            Command::Subscribe { device, stream } => self.sim.subscribe(device, stream),
            Command::DeviceOp { device, line } => self.sim.device_op(device, &line),
            Command::Control { line, reply } => {
                // The connection can end before its answer.
                let _ = reply.send(self.sim.control(&line));
            }
        }
    }
}
