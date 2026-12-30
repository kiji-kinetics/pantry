use std::sync::mpsc::{Receiver, RecvTimeoutError, SyncSender, sync_channel};
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::sim::{DEVICES, Sim, Subscriber};

const TICK_PAUSE_MS: u64 = 20;
const QUEUE_COMMANDS_MAX: usize = 64;
const REPLY_VALUES_MAX: usize = 1;

const _: () = assert!(TICK_PAUSE_MS > 0);
const _: () = assert!(QUEUE_COMMANDS_MAX > 0);

pub trait Clock {
    fn now(&mut self) -> Duration;

    fn receive<T>(&mut self, queue: &Receiver<T>, wait: Duration) -> Result<T, RecvTimeoutError>;
}

pub struct SystemClock {
    started: Instant,
}

impl SystemClock {
    pub fn start() -> Self {
        Self {
            started: Instant::now(),
        }
    }
}

impl Clock for SystemClock {
    fn now(&mut self) -> Duration {
        self.started.elapsed()
    }

    fn receive<T>(&mut self, queue: &Receiver<T>, wait: Duration) -> Result<T, RecvTimeoutError> {
        queue.recv_timeout(wait)
    }
}

enum Command {
    Subscribe {
        device: usize,
        connection: u64,
        subscriber: Subscriber,
    },
    Unsubscribe {
        device: usize,
        connection: u64,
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

#[derive(Debug)]
pub struct OwnerGone;

pub struct Reply {
    answer: Receiver<Value>,
}

impl Reply {
    pub fn wait(self) -> Result<Value, OwnerGone> {
        self.answer.recv().map_err(|_| OwnerGone)
    }
}

#[derive(Clone)]
pub struct SimHandle {
    commands: SyncSender<Command>,
}

impl SimHandle {
    pub fn subscribe(
        &self,
        device: usize,
        connection: u64,
        subscriber: Subscriber,
    ) -> Result<(), OwnerGone> {
        assert!(device < DEVICES.len(), "no device {device}");
        self.send(Command::Subscribe {
            device,
            connection,
            subscriber,
        })
    }

    pub fn unsubscribe(&self, device: usize, connection: u64) -> Result<(), OwnerGone> {
        assert!(device < DEVICES.len(), "no device {device}");
        self.send(Command::Unsubscribe { device, connection })
    }

    pub fn device_op(&self, device: usize, line: String) -> Result<(), OwnerGone> {
        assert!(device < DEVICES.len(), "no device {device}");
        assert!(!line.trim().is_empty(), "a device line has text");
        self.send(Command::DeviceOp { device, line })
    }

    pub fn control(&self, line: String) -> Result<Reply, OwnerGone> {
        assert!(!line.trim().is_empty(), "a control line has text");
        let (reply, answer) = sync_channel(REPLY_VALUES_MAX);
        self.send(Command::Control { line, reply })?;
        Ok(Reply { answer })
    }

    fn send(&self, command: Command) -> Result<(), OwnerGone> {
        self.commands.send(command).map_err(|_| OwnerGone)
    }
}

pub struct Owner<C> {
    sim: Sim,
    clock: C,
    commands: Receiver<Command>,
}

impl<C: Clock> Owner<C> {
    pub fn new(sim: Sim, clock: C) -> (SimHandle, Self) {
        let (sender, commands) = sync_channel(QUEUE_COMMANDS_MAX);
        let owner = Self {
            sim,
            clock,
            commands,
        };
        (SimHandle { commands: sender }, owner)
    }

    pub fn run(mut self) {
        let pause = Duration::from_millis(TICK_PAUSE_MS);
        let mut last = self.clock.now();
        let mut due = last + pause;
        loop {
            let wait = due.saturating_sub(self.clock.now());
            assert!(wait <= pause, "a wait is at most one tick pause");
            match self.clock.receive(&self.commands, wait) {
                Ok(command) => self.apply(command),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            let now = self.clock.now();
            assert!(now >= last, "the clock does not go back");
            if now >= due {
                self.sim.tick((now - last).as_secs_f64());
                last = now;
                due = self.clock.now() + pause;
            }
        }
    }

    fn apply(&mut self, command: Command) {
        match command {
            Command::Subscribe {
                device,
                connection,
                subscriber,
            } => self.sim.subscribe(device, connection, subscriber),
            Command::Unsubscribe { device, connection } => self.sim.unsubscribe(device, connection),
            Command::DeviceOp { device, line } => self.sim.device_op(device, &line),
            Command::Control { line, reply } => {
                let _ = reply.send(self.sim.control(&line));
            }
        }
    }
}
