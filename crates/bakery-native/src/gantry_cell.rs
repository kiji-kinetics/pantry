//! Persistent ceiling gantry baking cell for the production host. An inverted
//! FAIRINO FR10 travels along an overhead X-rail (Option A1 direct ceiling or
//! Option A2 rear-wall C-frame) to transfer baking trays between the prep table
//! cradle, Maruzen MBCO-4ME convection oven Rail #2, and Cooling Speed Rack
//! Slot #7 with real 500 Hz MuJoCo 4.0.0 freejoint tray physics.
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

use crate::{
    artifact::{ContactObservation, ExecutionIdentity, digest},
    assets::Assets,
    gantry_control::{
        CLAMP_OPEN_M, Failure, Fault, GantrySetup, Measurements, Mode, Mount, Plan,
        SETTLE_MARGIN_S, StationReceipt, build_plan, sample_plan, verify_station,
    },
    host::{CheckpointRef, Executing},
    native::{GantryControl, GantryEngine, GantryMeasurement},
    robot::Robot,
    station_reply::{
        self, DenseAdvance, DenseIdentity, DenseSegment, Digested, Event, IdleRecording,
        finish_dense_advance, no_carrier, reference,
    },
};

const TIMESTEP: f64 = 0.002;
const FIXTURE_ID: &str = "persistent-gantry-bake/1";
const RECORDING_KIND: &str = "gantry-physics-recording";

const PLAN_FULL: &[&str] = &["prep-pick", "oven-load", "bake", "oven-unload", "rack-place"];
const PLAN_LOAD: &[&str] = &["prep-pick", "oven-load", "bake-start"];
const PLAN_UNLOAD: &[&str] = &["oven-unload", "rack-place"];

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct GantryStation {
    pub mount: Mount,
    pub mode: Mode,
    pub fault: Fault,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Definition {
    pub schema_version: u32,
    pub fixture: String,
    pub run_id: String,
    pub cell_id: String,
    pub robot: Robot,
    pub station: GantryStation,
    pub timestep: f64,
    pub model_hash: String,
    pub visual_glb_sha256: String,
    pub execution: ExecutionIdentity,
}

impl Definition {
    pub fn new(
        assets: &Assets,
        run_id: String,
        cell_id: String,
        station: GantryStation,
    ) -> Result<Self> {
        let (_, setup_path, model_hash) = assets.gantry()?;
        let setup: GantrySetup = crate::artifact::read_json(&setup_path)?;
        let definition = Self {
            schema_version: 1,
            fixture: FIXTURE_ID.to_owned(),
            run_id,
            cell_id,
            robot: Robot::FairinoFr10,
            station,
            timestep: TIMESTEP,
            model_hash,
            visual_glb_sha256: setup.visual_glb_sha256,
            execution: ExecutionIdentity::current(),
        };
        definition.validate(assets)?;
        Ok(definition)
    }

    fn validate(&self, assets: &Assets) -> Result<()> {
        ensure!(
            self.schema_version == 1
                && self.fixture == FIXTURE_ID
                && self.robot == Robot::FairinoFr10
                && !self.run_id.is_empty()
                && !self.cell_id.is_empty()
                && (self.timestep - TIMESTEP).abs() < 1e-12,
            "Unsupported ceiling gantry cell definition"
        );
        let (_, _, expected_hash) = assets.gantry()?;
        ensure!(
            self.model_hash == expected_hash,
            "Ceiling gantry model differs from this build"
        );
        ensure!(
            self.execution == ExecutionIdentity::current(),
            "Ceiling gantry definition belongs to another build"
        );
        Ok(())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlSample {
    phase: String,
    task: String,
    elapsed_s: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    outcome: Outcome,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    step: usize,
    rail_x: f64,
    joints: [f64; 6],
    clamp_m: f64,
    door_rad: f64,
    fan_rad: f64,
    damper_rad: f64,
    tray: [f64; 7],
    tray_tilt_deg: f64,
    tray_speed_m_s: f64,
    oven_rail2_touch_n: f64,
    rack_slot7_contacts: usize,
    unexpected_arm_contacts: usize,
    control: ControlSample,
    #[serde(skip_serializing_if = "Option::is_none")]
    report: Option<Report>,
}

#[derive(Clone, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum Outcome {
    Completed {
        measurements: Measurements,
    },
    Failed {
        reason: Failure,
        disposition: &'static str,
    },
}

pub type Recording = IdleRecording<Sample>;
pub type Segment = DenseSegment<Sample>;
pub type Reply = station_reply::Reply<Digested<Segment>, Recording, Outcome, Sample>;
pub type Opening = station_reply::Opening<Definition>;

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Task {
    GantryBake,
}

pub type Command = station_reply::Command<Definition, Task>;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Status {
    Prepared,
    Completed,
    Held,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct HoldTarget {
    rail_x: f64,
    joints: [f64; 6],
    clamp_m: f64,
    door_rad: f64,
    fan_rad_s: f64,
    damper_rad: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct RunningState {
    attempt_id: String,
    sequence: usize,
    elapsed: usize,
    last_label: String,
    max_tray_tilt_deg: f64,
    unexpected_arm_contacts: usize,
    oven_receipt: Option<StationReceipt>,
    rack_receipt: Option<StationReceipt>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Saved {
    schema_version: u32,
    definition: Definition,
    steps: usize,
    status: Status,
    hold: HoldTarget,
    integration_state: Vec<f64>,
    running: Option<RunningState>,
}

enum Ended {
    Completed,
    Failed(Failure),
}

struct World {
    definition: Definition,
    setup: GantrySetup,
    engine: GantryEngine,
    plan: Plan,
    steps: usize,
    status: Status,
    hold: HoldTarget,
    running: Option<RunningState>,
    predecessor: String,
}

fn open_engine(assets: &Assets) -> Result<(GantryEngine, GantrySetup)> {
    let (model_path, setup_path, _) = assets.gantry()?;
    let engine = GantryEngine::load(&model_path)?;
    ensure!(
        (engine.timestep() - TIMESTEP).abs() < 1e-12,
        "The ceiling gantry model requires a 2 ms timestep"
    );
    let setup: GantrySetup = crate::artifact::read_json(&setup_path)?;
    Ok((engine, setup))
}

impl World {
    fn create(assets: &Assets, definition: Definition) -> Result<Self> {
        definition.validate(assets)?;
        let (mut engine, setup) = open_engine(assets)?;
        engine.restore(&setup.initial_state)?;
        let plan = build_plan(&mut engine, &setup, definition.station.mode)?;
        let obstacle = if definition.station.fault == Fault::BlockedRack {
            setup.obstacle_blocked_pos
        } else {
            setup.obstacle_parked_pos
        };
        engine.set_obstacle_pos(obstacle);
        let start_door = if definition.station.fault == Fault::ClosedDoor {
            0.0
        } else {
            plan.start_door_deg.to_radians()
        };
        engine.stage_start(
            plan.start_rail_x,
            plan.start_q,
            plan.start_clamp_m,
            start_door,
            plan.start_tray_pos,
        );
        let hold = HoldTarget {
            rail_x: plan.start_rail_x,
            joints: plan.start_q,
            clamp_m: plan.start_clamp_m,
            door_rad: start_door,
            fan_rad_s: 0.0,
            damper_rad: 0.0,
        };
        Ok(Self {
            definition,
            setup,
            engine,
            plan,
            steps: 0,
            status: Status::Prepared,
            hold,
            running: None,
            predecessor: String::new(),
        })
    }

    fn restore(assets: &Assets, saved: Saved, digest_hex: String, sequence: usize) -> Result<Self> {
        saved.definition.validate(assets)?;
        ensure!(saved.schema_version == 1, "Unsupported gantry checkpoint");
        let (mut engine, setup) = open_engine(assets)?;
        engine.restore(&setup.initial_state)?;
        let plan = build_plan(&mut engine, &setup, saved.definition.station.mode)?;
        engine.restore(&saved.integration_state)?;
        let mut running = saved.running;
        if let Some(r) = &mut running {
            r.sequence = sequence;
        }
        Ok(Self {
            definition: saved.definition,
            setup,
            engine,
            plan,
            steps: saved.steps,
            status: saved.status,
            hold: saved.hold,
            running,
            predecessor: digest_hex,
        })
    }

    fn seal(&self) -> Result<(String, CheckpointRef)> {
        let saved = Saved {
            schema_version: 1,
            definition: self.definition.clone(),
            steps: self.steps,
            status: self.status,
            hold: self.hold.clone(),
            integration_state: self.engine.state(),
            running: self.running.clone(),
        };
        let content = serde_json::to_string(&saved)?;
        let checkpoint = reference(&content, self.steps);
        Ok((content, checkpoint))
    }

    fn sample(&self, step: usize, m: &GantryMeasurement) -> Sample {
        let control = match &self.running {
            Some(r) => {
                let elapsed_s = r.elapsed as f64 * TIMESTEP;
                let ps = sample_plan(&self.plan, elapsed_s, self.definition.station.fault);
                ControlSample {
                    phase: ps.label.to_owned(),
                    task: ps.task_name.to_owned(),
                    elapsed_s: Some(elapsed_s),
                }
            }
            None => ControlSample {
                phase: match self.status {
                    Status::Prepared => "prepared",
                    Status::Completed => "completed",
                    Status::Held => "held",
                }
                .to_owned(),
                task: "idle".to_owned(),
                elapsed_s: None,
            },
        };
        Sample {
            step,
            rail_x: m.rail_x,
            joints: m.joints,
            clamp_m: m.clamp_m,
            door_rad: m.door_rad,
            fan_rad: m.fan_rad,
            damper_rad: m.damper_rad,
            tray: m.tray_pose,
            tray_tilt_deg: m.tray_tilt_deg,
            tray_speed_m_s: m.tray_speed_m_s,
            oven_rail2_touch_n: m.oven_rail2_touch_n,
            rack_slot7_contacts: m.rack_slot7_contacts,
            unexpected_arm_contacts: m.unexpected_arm_contacts,
            control,
            report: None,
        }
    }

    fn idle_step(&mut self) -> Result<GantryMeasurement> {
        let ctrl = GantryControl {
            rail_x: self.hold.rail_x,
            rail_v: 0.0,
            q_target: self.hold.joints,
            qd_target: [0.0; 6],
            clamp_m: self.hold.clamp_m,
            door_rad: self.hold.door_rad,
            fan_rad_s: self.hold.fan_rad_s,
            damper_rad: self.hold.damper_rad,
            carrying: false,
        };
        self.engine.step_with_control(ctrl)?;
        self.steps += 1;
        Ok(self.engine.measure())
    }

    fn operation_step(&mut self, events: &mut Vec<Event>) -> Result<(GantryMeasurement, Option<Ended>)> {
        let fault = self.definition.station.fault;
        let mode = self.definition.station.mode;
        let (elapsed_before, prev_label) = {
            let r = self
                .running
                .as_ref()
                .context("No gantry bake operation is running")?;
            (r.elapsed, r.last_label.clone())
        };
        let elapsed_s = elapsed_before as f64 * TIMESTEP;
        let ps = sample_plan(&self.plan, elapsed_s, fault);
        let label_owned = ps.label.to_owned();
        let require_door_open = ps.require_door_open;
        let is_transit_to_oven = ps.is_transit_to_oven;
        let phase_elapsed_s = ps.phase_elapsed_s;
        let ctrl = ps.control;

        // Pre-step safety interlock: never drive the tray into a closed oven door.
        let pre_m = self.engine.measure();
        if require_door_open && pre_m.door_rad.to_degrees() < 85.0 {
            let step = elapsed_before + 1;
            self.steps += 1;
            if let Some(r) = &mut self.running {
                r.elapsed = step;
                r.last_label = label_owned;
            }
            return Ok((pre_m, Some(Ended::Failed(Failure::OvenDoorClosed))));
        }

        self.engine.step_with_control(ctrl)?;
        self.steps += 1;
        let step = elapsed_before + 1;
        let m = self.engine.measure();

        let r = self.running.as_mut().unwrap();
        r.elapsed = step;
        if label_owned != prev_label {
            events.push(Event::Phase {
                step,
                label: label_owned.clone(),
            });
            r.last_label = label_owned.clone();
        }
        if m.tray_tilt_deg > r.max_tray_tilt_deg {
            r.max_tray_tilt_deg = m.tray_tilt_deg;
        }
        r.unexpected_arm_contacts = r.unexpected_arm_contacts.max(m.unexpected_arm_contacts);

        // Live physics fault checks.
        if m.obstacle_contacts > 0 {
            return Ok((m, Some(Ended::Failed(Failure::RackSlotBlocked))));
        }
        if m.unexpected_arm_contacts > 0 {
            return Ok((m, Some(Ended::Failed(Failure::UnexpectedArmContact))));
        }
        let should_be_carrying =
            ctrl.carrying || (fault == Fault::LostGrip && is_transit_to_oven && phase_elapsed_s >= 0.7);
        let dropped_in_transit = is_transit_to_oven && m.tray_pose[2] < 1.25;
        if should_be_carrying
            && (m.tray_tilt_deg > 25.0 || m.tray_pose[2] < 0.80 || dropped_in_transit)
        {
            return Ok((m, Some(Ended::Failed(Failure::TrayDropped))));
        }

        // Verify oven receipt once baking begins (or at end of load-oven).
        let elapsed_after_s = step as f64 * TIMESTEP;
        let finished_plan = elapsed_after_s >= self.plan.total_s + SETTLE_MARGIN_S;

        if r.oven_receipt.is_none()
            && matches!(mode, Mode::LoadOven | Mode::FullBakeCycle)
            && (label_owned.starts_with("Oven: Baking")
                || (mode == Mode::LoadOven && finished_plan))
        {
            let rec = verify_station("oven_rail2", self.setup.oven_rail2_pos, &m, true, false);
            let passed = rec.passed;
            r.oven_receipt = Some(rec);
            if !passed {
                return Ok((m, Some(Ended::Failed(Failure::OvenReceiptFailed))));
            }
        }

        if finished_plan {
            if matches!(mode, Mode::UnloadToRack | Mode::FullBakeCycle) {
                let rec = verify_station(
                    "cooling_rack_slot7",
                    self.setup.cooling_slot7_pos,
                    &m,
                    false,
                    true,
                );
                let passed = rec.passed;
                r.rack_receipt = Some(rec);
                if !passed {
                    return Ok((m, Some(Ended::Failed(Failure::RackReceiptFailed))));
                }
            }
            return Ok((m, Some(Ended::Completed)));
        }

        Ok((m, None))
    }

    fn advance(&mut self, allowance: usize) -> Result<Reply> {
        ensure!((1..=32).contains(&allowance), "Use 1–32 gantry steps");
        let before = self.predecessor.clone();
        let (attempt, sequence, start) = match &self.running {
            None => (None, 0, self.steps),
            Some(r) => (Some(r.attempt_id.clone()), r.sequence, r.elapsed),
        };
        let initial_m = self.engine.measure();
        let mut samples = vec![self.sample(start, &initial_m)];
        let mut contacts = Vec::new();
        let mut events = Vec::new();
        let mut ended = None;
        let mut last_m = initial_m;

        for index in 0..allowance {
            let step = start + index + 1;
            let m = if attempt.is_some() {
                let (measured, done) = self.operation_step(&mut events)?;
                ended = done;
                measured
            } else {
                self.idle_step()?
            };
            samples.push(self.sample(step, &m));
            contacts.push(ContactObservation {
                step,
                pairs: self.engine.contacts()?,
            });
            last_m = m;
            if ended.is_some() {
                break;
            }
        }

        let end = start + samples.len() - 1;
        let outcome = match &ended {
            None => None,
            Some(Ended::Completed) => {
                let r = self.running.as_ref().unwrap();
                Some(Outcome::Completed {
                    measurements: Measurements {
                        elapsed_s: r.elapsed as f64 * TIMESTEP,
                        max_tray_tilt_deg: r.max_tray_tilt_deg,
                        unexpected_arm_contacts: r.unexpected_arm_contacts,
                        oven_receipt: r.oven_receipt.clone(),
                        rack_receipt: r.rack_receipt.clone(),
                    },
                })
            }
            Some(Ended::Failed(reason)) => {
                events.push(Event::Failure { step: end });
                Some(Outcome::Failed {
                    reason: *reason,
                    disposition: reason.disposition(),
                })
            }
        };

        if let (Some(last_sample), Some(out)) = (samples.last_mut(), &outcome) {
            last_sample.report = Some(Report {
                outcome: out.clone(),
            });
        }

        if let Some(result) = &ended {
            self.hold = HoldTarget {
                rail_x: last_m.rail_x,
                joints: last_m.joints,
                clamp_m: CLAMP_OPEN_M,
                door_rad: last_m.door_rad,
                fan_rad_s: 0.0,
                damper_rad: last_m.damper_rad,
            };
            self.status = match result {
                Ended::Completed => Status::Completed,
                Ended::Failed(_) => Status::Held,
            };
            self.running = None;
        } else if let Some(r) = &mut self.running {
            r.sequence += 1;
        }

        let (_, checkpoint) = self.seal()?;
        self.predecessor = checkpoint.digest.clone();
        finish_dense_advance(DenseAdvance {
            identity: DenseIdentity {
                kind: RECORDING_KIND,
                cell_id: &self.definition.cell_id,
                run_id: &self.definition.run_id,
                model_hash: &self.definition.model_hash,
                predecessor: before,
            },
            attempt,
            sequence,
            start_step: start,
            end_step: end,
            terminal: ended.is_some(),
            samples,
            contacts,
            events,
            checkpoint,
            outcome,
        })
    }
}

#[derive(Default)]
pub struct Cells {
    worlds: BTreeMap<String, World>,
}

impl Cells {
    pub fn handle(&mut self, assets: &Assets, command: Command) -> Result<Reply> {
        match command {
            Command::Open { cell, opening } => {
                ensure!(!self.worlds.contains_key(&cell), "Gantry cell is already open");
                let mut world = match opening {
                    Opening::Create { definition } => {
                        ensure!(
                            definition.cell_id == cell,
                            "Gantry cell identity differs from open command"
                        );
                        World::create(assets, definition)?
                    }
                    Opening::Restore {
                        content,
                        digest: expected,
                        sequence,
                    } => {
                        ensure!(
                            digest(content.as_bytes()) == expected,
                            "Gantry checkpoint digest differs"
                        );
                        let saved: Saved = serde_json::from_str(&content)?;
                        ensure!(
                            saved.definition.cell_id == cell,
                            "Gantry checkpoint belongs to another cell"
                        );
                        World::restore(assets, saved, expected, sequence)?
                    }
                };
                let (_, checkpoint) = world.seal()?;
                world.predecessor = checkpoint.digest.clone();
                let operation = world.running.as_ref().map(|r| Executing {
                    attempt_id: r.attempt_id.clone(),
                    step: r.elapsed,
                    sequence: r.sequence,
                });
                self.worlds.insert(cell, world);
                Ok(Reply::Opened {
                    checkpoint,
                    slot: no_carrier(),
                    operation,
                })
            }
            Command::Start {
                cell,
                attempt_id,
                task: Task::GantryBake,
            } => {
                let world = self
                    .worlds
                    .get_mut(&cell)
                    .context("Gantry cell is not open")?;
                ensure!(world.running.is_none(), "Gantry cell is already executing");
                ensure!(
                    world.status == Status::Prepared,
                    "Gantry cell already finished its bake cycle"
                );
                world.running = Some(RunningState {
                    attempt_id: attempt_id.clone(),
                    sequence: 0,
                    elapsed: 0,
                    last_label: String::new(),
                    max_tray_tilt_deg: 0.0,
                    unexpected_arm_contacts: 0,
                    oven_receipt: None,
                    rack_receipt: None,
                });
                let plan = match world.definition.station.mode {
                    Mode::FullBakeCycle => PLAN_FULL,
                    Mode::LoadOven => PLAN_LOAD,
                    Mode::UnloadToRack => PLAN_UNLOAD,
                };
                Ok(Reply::Started { attempt_id, plan })
            }
            Command::Advance { cell, steps } => {
                let world = self
                    .worlds
                    .get_mut(&cell)
                    .context("Gantry cell is not open")?;
                world.advance(steps)
            }
            Command::Export { cell } => {
                let world = self.worlds.get(&cell).context("Gantry cell is not open")?;
                let (content, checkpoint) = world.seal()?;
                let sequence = world.running.as_ref().map_or(0, |r| r.sequence);
                Ok(Reply::Exported {
                    content,
                    checkpoint,
                    sequence,
                })
            }
            Command::Observe { cell } => {
                let world = self.worlds.get(&cell).context("Gantry cell is not open")?;
                let m = world.engine.measure();
                let step = world.running.as_ref().map_or(world.steps, |r| r.elapsed);
                Ok(Reply::Observed {
                    model_hash: world.definition.model_hash.clone(),
                    sample: world.sample(step, &m),
                    grinder_sample: None,
                })
            }
            Command::Dispose { cell } => {
                self.worlds
                    .remove(&cell)
                    .context("Gantry cell is not open")?;
                Ok(Reply::Disposed)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn repo_assets() -> Assets {
        Assets::load(Path::new("../..")).expect("load repo assets")
    }

    fn open_and_start(assets: &Assets, run_id: &str, attempt_id: &str, station: GantryStation) -> Cells {
        let def = Definition::new(assets, run_id.into(), "gantry-cell".into(), station)
            .expect("define gantry");
        let mut cells = Cells::default();
        cells
            .handle(
                assets,
                Command::Open {
                    cell: "gantry-cell".into(),
                    opening: Opening::Create { definition: def },
                },
            )
            .expect("open");
        cells
            .handle(
                assets,
                Command::Start {
                    cell: "gantry-cell".into(),
                    attempt_id: attempt_id.into(),
                    task: Task::GantryBake,
                },
            )
            .expect("start");
        cells
    }

    fn run_to_terminal(station: GantryStation) -> Outcome {
        let assets = repo_assets();
        let mut cells = open_and_start(&assets, "run-test", "att-1", station);
        for _ in 0..1000 {
            let reply = cells
                .handle(
                    &assets,
                    Command::Advance {
                        cell: "gantry-cell".into(),
                        steps: 32,
                    },
                )
                .expect("advance");
            if let Reply::Advanced {
                outcome: Some(out), ..
            } = reply
            {
                return out;
            }
        }
        panic!("gantry cycle did not finish within 32000 steps");
    }

    #[test]
    fn full_bake_cycle_nominal_passes_both_receipts() {
        let out = run_to_terminal(GantryStation {
            mount: Mount::OptionA1,
            mode: Mode::FullBakeCycle,
            fault: Fault::None,
        });
        match out {
            Outcome::Completed { measurements } => {
                assert_eq!(measurements.unexpected_arm_contacts, 0);
                let oven = measurements.oven_receipt.expect("oven receipt");
                assert!(oven.passed, "oven receipt failed: {oven:?}");
                let rack = measurements.rack_receipt.expect("rack receipt");
                assert!(rack.passed, "rack receipt failed: {rack:?}");
            }
            Outcome::Failed { reason, .. } => panic!("expected completion, got {reason:?}"),
        }
    }

    #[test]
    fn closed_door_fault_triggers_interlock() {
        let out = run_to_terminal(GantryStation {
            mount: Mount::OptionA1,
            mode: Mode::LoadOven,
            fault: Fault::ClosedDoor,
        });
        assert!(matches!(
            out,
            Outcome::Failed {
                reason: Failure::OvenDoorClosed,
                ..
            }
        ));
    }

    #[test]
    fn blocked_rack_fault_detects_collision() {
        let out = run_to_terminal(GantryStation {
            mount: Mount::OptionA2,
            mode: Mode::UnloadToRack,
            fault: Fault::BlockedRack,
        });
        assert!(matches!(
            out,
            Outcome::Failed {
                reason: Failure::RackSlotBlocked,
                ..
            }
        ));
    }

    #[test]
    fn lost_grip_fault_detects_tray_drop() {
        let out = run_to_terminal(GantryStation {
            mount: Mount::OptionA1,
            mode: Mode::LoadOven,
            fault: Fault::LostGrip,
        });
        assert!(matches!(
            out,
            Outcome::Failed {
                reason: Failure::TrayDropped,
                ..
            }
        ));
    }

    #[test]
    fn checkpoint_export_and_restore_completes_load_oven() {
        let assets = repo_assets();
        let mut cells = open_and_start(
            &assets,
            "run-cp",
            "att-cp",
            GantryStation {
                mount: Mount::OptionA1,
                mode: Mode::LoadOven,
                fault: Fault::None,
            },
        );
        for _ in 0..100 {
            cells
                .handle(
                    &assets,
                    Command::Advance {
                        cell: "gantry-cell".into(),
                        steps: 32,
                    },
                )
                .expect("advance");
        }
        let Reply::Exported {
            content,
            checkpoint,
            sequence,
        } = cells
            .handle(
                &assets,
                Command::Export {
                    cell: "gantry-cell".into(),
                },
            )
            .expect("export")
        else {
            panic!("expected Exported");
        };
        let mut restored = Cells::default();
        restored
            .handle(
                &assets,
                Command::Open {
                    cell: "gantry-cell".into(),
                    opening: Opening::Restore {
                        content,
                        digest: checkpoint.digest,
                        sequence,
                    },
                },
            )
            .expect("restore");
        for _ in 0..600 {
            let reply = restored
                .handle(
                    &assets,
                    Command::Advance {
                        cell: "gantry-cell".into(),
                        steps: 32,
                    },
                )
                .expect("advance restored");
            if let Reply::Advanced {
                outcome: Some(out), ..
            } = reply
            {
                assert!(matches!(out, Outcome::Completed { .. }));
                return;
            }
        }
        panic!("restored gantry cell did not complete");
    }
}
