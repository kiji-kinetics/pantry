use std::collections::{BTreeMap, VecDeque};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use iot_sensors::Health;
use serde_json::{Value, json};

const SAMPLES_PER_MESSAGE: usize = 256;
const REPORTS_PER_MESSAGE: usize = 64;
const MOST_CHANGES: usize = 32;
const MOST_UPDATES: usize = 20_000;
const NOW: Duration = Duration::from_secs(1);

struct Change {
    at: Instant,
    health: Health,
    sent: Option<u64>,
}

pub struct Reading {
    pub measure: String,
    pub value: f64,
    pub unit: &'static str,
}

struct Update {
    sensor: String,
    at: Instant,
    minute: u64,
    readings: Vec<Reading>,
    sent: Option<u64>,
}

#[derive(Default)]
pub struct Backlog {
    changes: BTreeMap<String, Vec<Change>>,
    updates: VecDeque<Update>,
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

    pub fn holds_change(&self, sensor: &str) -> bool {
        self.changes
            .get(sensor)
            .is_some_and(|changes| changes.iter().any(|change| change.sent.is_none()))
    }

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

    pub fn next_mark(&mut self) -> u64 {
        let mark = self.mark;
        self.mark += 1;
        mark
    }

    pub fn reached(&mut self, mark: u64) {
        let waits = |sent: Option<u64>| sent.is_none_or(|sent| sent > mark);
        self.updates.retain(|update| waits(update.sent));
        self.changes.retain(|_, changes| {
            changes.retain(|change| waits(change.sent));
            !changes.is_empty()
        });
    }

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
