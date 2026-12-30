//! What the shop's sensors did that Pantry does not have yet, in a bounded
//! memory.
//!
//! The session reads the sensors on every tick, also while the gateway has no
//! connection. Each reading and each change of health waits here with its
//! time, until the Platform side says that it got it. A connection that ends
//! gives back what was on its way, so an outage loses neither the minutes of a
//! limit nor the start of a problem.
//!
//! The time is the steady clock of this computer, and a message says how long
//! ago a thing happened (`agoMs`). A computer with a wrong date, such as a
//! small board with no clock battery, still reports the right moment.

use std::collections::{BTreeMap, VecDeque};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use iot_sensors::Health;
use serde_json::{Value, json};

/// The protocol takes at most this many samples in one message.
const SAMPLES_PER_MESSAGE: usize = 256;
/// The protocol takes at most this many health reports in one message.
const REPORTS_PER_MESSAGE: usize = 64;
/// One sensor's changes of health that wait, at most. It must fit in one
/// message: Pantry reads the changes of a sensor together.
const MOST_CHANGES: usize = 32;
/// The updates that wait, at most: about a day of 14 sensors that send every
/// minute.
const MOST_UPDATES: usize = 20_000;
/// A younger report is about now, and says no age.
const NOW: Duration = Duration::from_secs(1);

/// One change of a sensor's health.
struct Change {
    at: Instant,
    health: Health,
    /// The mark that it went out under, on this connection.
    sent: Option<u64>,
}

/// One measure of an update.
pub struct Reading {
    pub measure: String,
    pub value: f64,
    pub unit: &'static str,
}

/// The readings that one sensor sent together.
struct Update {
    sensor: String,
    at: Instant,
    /// The minute of the date clock. Pantry keeps one value for each minute.
    minute: u64,
    readings: Vec<Reading>,
    sent: Option<u64>,
}

#[derive(Default)]
pub struct Backlog {
    /// Each sensor's changes, the oldest first. The last is its health now.
    changes: BTreeMap<String, Vec<Change>>,
    updates: VecDeque<Update>,
    /// What goes out now goes out under this mark.
    mark: u64,
}

fn with_age(mut report: Value, at: Instant, now: Instant) -> Value {
    let age = now.duration_since(at);
    if age >= NOW {
        report["agoMs"] = json!(age.as_millis() as u64);
    }
    report
}

pub fn health_report(sensor: &str, health: &Health) -> Value {
    let (state, problem) = match health {
        Health::NotReported => ("not_reported", None),
        Health::Ok => ("ok", None),
        Health::Warning(problem) => ("warning", Some(problem)),
        Health::Fault(problem) => ("fault", Some(problem)),
    };
    json!({
        "sourceKey": sensor,
        "health": state,
        "faultCode": problem.map(|problem| problem.code.as_str()),
        "faultText": problem.map(|problem| &problem.text),
    })
}

fn sample(sensor: &str, reading: &Reading) -> Value {
    json!({
        "sourceKey": sensor,
        "name": reading.measure,
        "value": reading.value,
        "unit": reading.unit,
    })
}

impl Backlog {
    pub fn changed(&mut self, sensor: String, health: Health, at: Instant) {
        let changes = self.changes.entry(sensor).or_default();
        changes.push(Change {
            at,
            health,
            sent: None,
        });
        // A sensor that keeps losing its Wi-Fi must not push out a fault: the
        // oldest warning leaves first, and what then repeats is one state.
        while changes.len() > MOST_CHANGES {
            let oldest = changes[..MOST_CHANGES]
                .iter()
                .position(|change| matches!(change.health, Health::Warning(_)))
                .unwrap_or(0);
            changes.remove(oldest);
            changes.dedup_by(|later, earlier| later.health == earlier.health);
        }
    }

    pub fn read(&mut self, sensor: String, mut readings: Vec<Reading>, at: Instant) {
        let minute = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.as_secs() / 60);
        let last = self
            .updates
            .iter()
            .rposition(|update| update.sensor == sensor && update.sent.is_none());
        // The newer value of a minute is the one that Pantry keeps.
        if let Some(index) = last
            && self.updates[index].minute == minute
            && let Some(older) = self.updates.remove(index)
        {
            let older = older.readings.into_iter().filter(|old| {
                !readings
                    .iter()
                    .any(|reading| reading.measure == old.measure)
            });
            let kept: Vec<Reading> = older.collect();
            readings.extend(kept);
        }
        self.updates.push_back(Update {
            sensor,
            at,
            minute,
            readings,
            sent: None,
        });
        while self.updates.len() > MOST_UPDATES {
            self.updates.pop_front();
        }
    }

    /// True while a change of this sensor's health has not gone out.
    pub fn holds_change(&self, sensor: &str) -> bool {
        self.changes
            .get(sensor)
            .is_some_and(|changes| changes.iter().any(|change| change.sent.is_none()))
    }

    /// The messages that go out now: one with samples, and those with the
    /// changes of health. `late` says that Pantry takes the age of a report.
    /// A Pantry that does not gets each sensor's state now, and the last value
    /// of each measure.
    pub fn messages(&mut self, late: bool) -> Vec<Value> {
        let samples = if late {
            self.next_samples()
        } else {
            self.last_samples()
        };
        let mut messages: Vec<Value> = samples
            .chunks(SAMPLES_PER_MESSAGE)
            .map(|chunk| json!({ "type": "samples", "samples": chunk }))
            .collect();
        messages.extend(
            self.next_reports(late)
                .into_iter()
                .map(|reports| json!({ "type": "health", "reports": reports })),
        );
        messages
    }

    /// The oldest updates that wait, with their ages, up to one message. The
    /// rest waits for the next tick.
    fn next_samples(&mut self) -> Vec<Value> {
        let now = Instant::now();
        let mark = self.mark;
        let mut samples = Vec::new();
        for update in self
            .updates
            .iter_mut()
            .filter(|update| update.sent.is_none())
        {
            if samples.len() + update.readings.len() > SAMPLES_PER_MESSAGE {
                break;
            }
            update.sent = Some(mark);
            samples.extend(
                update
                    .readings
                    .iter()
                    .map(|reading| with_age(sample(&update.sensor, reading), update.at, now)),
            );
        }
        samples
    }

    /// The last value of each measure that waits.
    fn last_samples(&mut self) -> Vec<Value> {
        let mark = self.mark;
        let mut samples: Vec<Value> = Vec::new();
        for update in self
            .updates
            .iter_mut()
            .filter(|update| update.sent.is_none())
        {
            update.sent = Some(mark);
            for reading in &update.readings {
                let entry = sample(&update.sensor, reading);
                match samples.iter_mut().find(|known| {
                    known["sourceKey"] == entry["sourceKey"] && known["name"] == entry["name"]
                }) {
                    Some(known) => *known = entry,
                    None => samples.push(entry),
                }
            }
        }
        samples
    }

    /// The reports of each health message. The changes of one sensor stay
    /// together, so that Pantry sees which problem still stands.
    fn next_reports(&mut self, late: bool) -> Vec<Vec<Value>> {
        let now = Instant::now();
        let mark = self.mark;
        let mut messages: Vec<Vec<Value>> = Vec::new();
        for (sensor, changes) in &mut self.changes {
            let mut reports: Vec<Value> = changes
                .iter_mut()
                .filter(|change| change.sent.is_none())
                .map(|change| {
                    change.sent = Some(mark);
                    let report = health_report(sensor, &change.health);
                    if late {
                        with_age(report, change.at, now)
                    } else {
                        report
                    }
                })
                .collect();
            if !late {
                reports.drain(..reports.len().saturating_sub(1));
            }
            match messages.last_mut() {
                _ if reports.is_empty() => {}
                Some(last) if last.len() + reports.len() <= REPORTS_PER_MESSAGE => {
                    last.extend(reports);
                }
                _ => messages.push(reports),
            }
        }
        messages
    }

    /// Ends the current mark: everything that went out up to now is under it
    /// or under an earlier one.
    pub fn next_mark(&mut self) -> u64 {
        let mark = self.mark;
        self.mark += 1;
        mark
    }

    /// The Platform side got everything up to this mark.
    pub fn reached(&mut self, mark: u64) {
        let waits = |sent: Option<u64>| sent.is_none_or(|sent| sent > mark);
        self.updates.retain(|update| waits(update.sent));
        self.changes.retain(|_, changes| {
            changes.retain(|change| waits(change.sent));
            !changes.is_empty()
        });
    }

    /// A connection starts: what the last one did not confirm goes out again.
    pub fn restart(&mut self) {
        for update in &mut self.updates {
            update.sent = None;
        }
        for change in self.changes.values_mut().flatten() {
            change.sent = None;
        }
    }

    pub fn forget(&mut self, sensor: &str) {
        self.updates.retain(|update| update.sensor != sensor);
        self.changes.remove(sensor);
    }
}
