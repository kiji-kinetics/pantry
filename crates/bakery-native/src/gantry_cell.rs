//! Persistent ceiling gantry baking cell for the production host. An inverted
//! FAIRINO FR10 travels along an overhead X-rail (Option A1 direct ceiling or
//! Option A2 rear-wall C-frame) to transfer 1–4 baking trays between the prep
//! table cradle, Maruzen MBCO-4ME convection oven Rails #1–#4, and Cooling
//! Speed Rack Slots #5–#8 with real 500 Hz MuJoCo 4.0.0 freejoint tray physics.
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};

use crate::{
    artifact::{ContactObservation, ExecutionIdentity, digest},
    assets::Assets,
    gantry_control::{
        CLAMP_OPEN_M, Failure, Fault, GantrySetup, Measurements, Mode, Mount, Plan,
        SETTLE_MARGIN_S, StationReceipt, build_plan, sample_plan, verify_oven_rail,
        verify_rack_slot,
    },
    host::{CheckpointRef, Executing},
    native::{GantryControl, GantryEngine, GantryMeasurement, MAX_TRAYS},
    robot::Robot,
    station_reply::{
        self, DenseAdvance, DenseIdentity, DenseSegment, Digested, Event, IdleRecording,
        StationHost, StationWorld, finish_dense_advance, reference,
    },
};

const TIMESTEP: f64 = 0.002;
const FIXTURE_ID: &str = "persistent-gantry-bake/1";
const RECORDING_KIND: &str = "gantry-physics-recording";

const PLAN_FULL: &[&str] = &["prep-pick", "oven-load", "bake", "oven-unload", "rack-place"];
const PLAN_LOAD: &[&str] = &["prep-pick", "oven-load", "bake-start"];
const PLAN_UNLOAD: &[&str] = &["oven-unload", "rack-place"];

fn default_tray_count() -> u8 {
    1
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct GantryStation {
    pub mount: Mount,
    pub mode: Mode,
    pub fault: Fault,
    #[serde(default = "default_tray_count")]
    pub tray_count: u8,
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
                && (1..=MAX_TRAYS as u8).contains(&self.station.tray_count)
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
    trays: [[f64; 7]; MAX_TRAYS],
    tray_count: u8,
    active_tray_index: usize,
    tray_tilt_deg: f64,
    tray_speed_m_s: f64,
    oven_rail2_touch_n: f64,
    oven_rail_touch_n: [f64; MAX_TRAYS],
    rack_slot7_contacts: usize,
    rack_slot_contacts: [usize; MAX_TRAYS],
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
    active_tray: usize,
    #[serde(default)]
    staged_trays: [bool; MAX_TRAYS],
    max_tray_tilt_deg: f64,
    unexpected_arm_contacts: usize,
    oven_receipt: Option<StationReceipt>,
    rack_receipt: Option<StationReceipt>,
    #[serde(default)]
    oven_receipts: Vec<StationReceipt>,
    #[serde(default)]
    rack_receipts: Vec<StationReceipt>,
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

pub struct World {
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
        let plan = build_plan(
            &mut engine,
            &setup,
            definition.station.mode,
            definition.station.tray_count,
        )?;
        let obstacle = if definition.station.fault == Fault::BlockedRack {
            plan.obstacle_target_pos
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
            plan.start_tray_positions,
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
        let plan = build_plan(
            &mut engine,
            &setup,
            saved.definition.station.mode,
            saved.definition.station.tray_count,
        )?;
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

    fn active_tray(&self) -> usize {
        self.running.as_ref().map_or(0, |r| r.active_tray)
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
            trays: m.trays,
            tray_count: self.definition.station.tray_count,
            active_tray_index: m.active_tray,
            tray_tilt_deg: m.tray_tilt_deg,
            tray_speed_m_s: m.tray_speed_m_s,
            oven_rail2_touch_n: m.oven_rail2_touch_n,
            oven_rail_touch_n: m.oven_rail_touch_n,
            rack_slot7_contacts: m.rack_slot7_contacts,
            rack_slot_contacts: m.rack_slot_contacts,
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
        Ok(self.engine.measure(self.active_tray()))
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
        let active_tray = ps.active_tray;
        let stage_prep_tray = ps.stage_prep_tray;
        let ctrl = ps.control;

        // Stage the next raw tray onto the empty prep cradle once the robot
        // begins its return glide from the oven.
        if let Some(next_idx) = stage_prep_tray {
            let needs_stage = self
                .running
                .as_ref()
                .is_some_and(|r| next_idx < MAX_TRAYS && !r.staged_trays[next_idx]);
            if needs_stage {
                self.engine.stage_tray(next_idx, self.setup.prep_tray_pos);
                if let Some(r) = &mut self.running {
                    r.staged_trays[next_idx] = true;
                }
            }
        }

        // Pre-step safety interlock: never drive a tray into a closed oven door.
        let pre_m = self.engine.measure(active_tray);
        if require_door_open && pre_m.door_rad.to_degrees() < 85.0 {
            let step = elapsed_before + 1;
            self.steps += 1;
            if let Some(r) = &mut self.running {
                r.elapsed = step;
                r.active_tray = active_tray;
                r.last_label = label_owned;
            }
            return Ok((pre_m, Some(Ended::Failed(Failure::OvenDoorClosed))));
        }

        self.engine.step_with_control(ctrl)?;
        self.steps += 1;
        let step = elapsed_before + 1;
        let m = self.engine.measure(active_tray);

        let r = self.running.as_mut().unwrap();
        r.elapsed = step;
        r.active_tray = active_tray;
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
        let should_be_carrying = ctrl.carrying
            || (fault == Fault::LostGrip
                && is_transit_to_oven
                && active_tray == 0
                && phase_elapsed_s >= 0.7);
        let dropped_in_transit = is_transit_to_oven && m.tray_pose[2] < 1.25;
        if should_be_carrying
            && (m.tray_tilt_deg > 25.0 || m.tray_pose[2] < 0.80 || dropped_in_transit)
        {
            return Ok((m, Some(Ended::Failed(Failure::TrayDropped))));
        }

        // Verify settled receipts for every loaded oven rail once baking begins
        // (or at the end of a load-oven cycle).
        let elapsed_after_s = step as f64 * TIMESTEP;
        let finished_plan = elapsed_after_s >= self.plan.total_s + SETTLE_MARGIN_S;

        if r.oven_receipts.is_empty()
            && matches!(mode, Mode::LoadOven | Mode::FullBakeCycle)
            && (label_owned.starts_with("Oven: Baking")
                || (mode == Mode::LoadOven && finished_plan))
        {
            let mut all_passed = true;
            for &a in &self.plan.assignments {
                let rec = verify_oven_rail(a, self.setup.oven_rail_pos(a.oven_rail), &m);
                if !rec.passed {
                    all_passed = false;
                }
                r.oven_receipts.push(rec);
            }
            r.oven_receipt = r
                .oven_receipts
                .iter()
                .find(|rec| rec.station == "oven_rail2")
                .or_else(|| r.oven_receipts.first())
                .cloned();
            if !all_passed {
                return Ok((m, Some(Ended::Failed(Failure::OvenReceiptFailed))));
            }
        }

        if finished_plan {
            if matches!(mode, Mode::UnloadToRack | Mode::FullBakeCycle) {
                let mut all_passed = true;
                for &a in &self.plan.assignments {
                    let rec = verify_rack_slot(a, self.setup.cooling_slot_pos(a.rack_slot), &m);
                    if !rec.passed {
                        all_passed = false;
                    }
                    r.rack_receipts.push(rec);
                }
                r.rack_receipt = r
                    .rack_receipts
                    .iter()
                    .find(|rec| rec.station == "cooling_rack_slot7")
                    .or_else(|| r.rack_receipts.first())
                    .cloned();
                if !all_passed {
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
        let initial_m = self.engine.measure(self.active_tray());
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
                        oven_receipts: r.oven_receipts.clone(),
                        rack_receipts: r.rack_receipts.clone(),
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

pub type Cells = StationHost<World>;

impl StationWorld for World {
    type Definition = Definition;
    type Task = Task;
    type Segment = Digested<Segment>;
    type Recording = Recording;
    type Outcome = Outcome;
    type Sample = Sample;

    const LABEL: &'static str = "gantry";

    fn create(assets: &Assets, cell: &str, definition: Definition) -> Result<Self> {
        ensure!(
            definition.cell_id == cell,
            "Gantry cell identity differs from open command"
        );
        World::create(assets, definition)
    }

    fn restore(
        assets: &Assets,
        cell: &str,
        content: &str,
        expected: &str,
        sequence: usize,
    ) -> Result<Self> {
        ensure!(
            digest(content.as_bytes()) == expected,
            "Gantry checkpoint digest differs"
        );
        let saved: Saved = serde_json::from_str(content)?;
        ensure!(
            saved.definition.cell_id == cell,
            "Gantry checkpoint belongs to another cell"
        );
        World::restore(assets, saved, expected.to_owned(), sequence)
    }

    fn seal_checkpoint(&self) -> Result<(String, CheckpointRef)> {
        self.seal()
    }

    fn set_predecessor(&mut self, digest: String) {
        self.predecessor = digest;
    }

    fn executing(&self) -> Option<Executing> {
        self.running.as_ref().map(|r| Executing {
            attempt_id: r.attempt_id.clone(),
            step: r.elapsed,
            sequence: r.sequence,
        })
    }

    fn start(
        &mut self,
        _assets: &Assets,
        attempt_id: &str,
        task: Task,
    ) -> Result<&'static [&'static str]> {
        let Task::GantryBake = task;
        ensure!(self.running.is_none(), "Gantry cell is already executing");
        ensure!(
            self.status == Status::Prepared,
            "Gantry cell already finished its bake cycle"
        );
        let mut staged_trays = [false; MAX_TRAYS];
        staged_trays[0] = true;
        self.running = Some(RunningState {
            attempt_id: attempt_id.to_owned(),
            sequence: 0,
            elapsed: 0,
            last_label: String::new(),
            active_tray: 0,
            staged_trays,
            max_tray_tilt_deg: 0.0,
            unexpected_arm_contacts: 0,
            oven_receipt: None,
            rack_receipt: None,
            oven_receipts: Vec::new(),
            rack_receipts: Vec::new(),
        });
        Ok(match self.definition.station.mode {
            Mode::FullBakeCycle => PLAN_FULL,
            Mode::LoadOven => PLAN_LOAD,
            Mode::UnloadToRack => PLAN_UNLOAD,
        })
    }

    fn advance(&mut self, _assets: &Assets, steps: usize) -> Result<Reply> {
        World::advance(self, steps)
    }

    fn observe(&self) -> Result<(String, Sample, Option<crate::appliance_run::Sample>)> {
        let m = self.engine.measure(self.active_tray());
        let step = self.running.as_ref().map_or(self.steps, |r| r.elapsed);
        Ok((
            self.definition.model_hash.clone(),
            self.sample(step, &m),
            None,
        ))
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
            .expect("open gantry");
        cells
            .handle(
                assets,
                Command::Start {
                    cell: "gantry-cell".into(),
                    attempt_id: attempt_id.into(),
                    task: Task::GantryBake,
                },
            )
            .expect("start gantry");
        cells
    }

    fn run_to_terminal(station: GantryStation) -> Outcome {
        let assets = repo_assets();
        let mut cells = open_and_start(&assets, "run-test", "att-1", station);
        for _ in 0..8_000 {
            let reply = cells
                .handle(
                    &assets,
                    Command::Advance {
                        cell: "gantry-cell".into(),
                        steps: 32,
                    },
                )
                .expect("advance gantry");
            if let Reply::Advanced {
                ref segment,
                outcome: Some(out),
                ..
            } = reply
            {
                let json = serde_json::to_string(segment).expect("serialize segment");
                assert!(json.is_ascii(), "gantry recording segment must be ASCII");
                return out;
            }
            if let Reply::Advanced { ref segment, .. } = reply {
                let json = serde_json::to_string(segment).expect("serialize segment");
                assert!(json.is_ascii(), "gantry recording segment must be ASCII");
            }
        }
        panic!("gantry operation did not reach terminal state");
    }

    #[test]
    fn full_bake_cycle_nominal_passes_both_receipts() {
        let out = run_to_terminal(GantryStation {
            mount: Mount::OptionA1,
            mode: Mode::FullBakeCycle,
            fault: Fault::None,
            tray_count: 1,
        });
        match out {
            Outcome::Completed { measurements } => {
                assert_eq!(measurements.unexpected_arm_contacts, 0);
                let oven = measurements.oven_receipt.expect("oven receipt");
                assert!(oven.passed, "oven receipt failed: {oven:?}");
                let rack = measurements.rack_receipt.expect("rack receipt");
                assert!(rack.passed, "rack receipt failed: {rack:?}");
                assert_eq!(measurements.oven_receipts.len(), 1);
                assert_eq!(measurements.rack_receipts.len(), 1);
            }
            Outcome::Failed { reason, .. } => panic!("expected completion, got {reason:?}"),
        }
    }

    #[test]
    fn four_tray_unload_passes_all_four_rack_receipts() {
        let out = run_to_terminal(GantryStation {
            mount: Mount::OptionA1,
            mode: Mode::UnloadToRack,
            fault: Fault::None,
            tray_count: 4,
        });
        match out {
            Outcome::Completed { measurements } => {
                assert_eq!(measurements.unexpected_arm_contacts, 0);
                assert_eq!(measurements.rack_receipts.len(), 4);
                for rec in &measurements.rack_receipts {
                    assert!(rec.passed, "rack receipt failed: {rec:?}");
                }
            }
            Outcome::Failed { reason, .. } => panic!("4-tray unload failed: {reason:?}"),
        }
    }

    #[test]
    fn full_four_tray_shift_passes_all_eight_receipts() {
        let out = run_to_terminal(GantryStation {
            mount: Mount::OptionA1,
            mode: Mode::FullBakeCycle,
            fault: Fault::None,
            tray_count: 4,
        });
        match out {
            Outcome::Completed { measurements } => {
                assert_eq!(measurements.unexpected_arm_contacts, 0);
                assert_eq!(measurements.oven_receipts.len(), 4);
                assert_eq!(measurements.rack_receipts.len(), 4);
                for rec in &measurements.oven_receipts {
                    assert!(rec.passed, "oven receipt failed: {rec:?}");
                }
                for rec in &measurements.rack_receipts {
                    assert!(rec.passed, "rack receipt failed: {rec:?}");
                }
            }
            Outcome::Failed { reason, .. } => panic!("4-tray shift failed: {reason:?}"),
        }
    }

    #[test]
    fn closed_door_fault_triggers_interlock() {
        let out = run_to_terminal(GantryStation {
            mount: Mount::OptionA1,
            mode: Mode::LoadOven,
            fault: Fault::ClosedDoor,
            tray_count: 1,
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
            tray_count: 1,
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
            tray_count: 1,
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
                tray_count: 1,
            },
        );
        for _ in 0..80 {
            cells
                .handle(
                    &assets,
                    Command::Advance {
                        cell: "gantry-cell".into(),
                        steps: 32,
                    },
                )
                .expect("advance before export");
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
            .expect("export gantry")
        else {
            panic!("expected exported reply");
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
            .expect("restore gantry");
        for _ in 0..2_000 {
            let reply = restored
                .handle(
                    &assets,
                    Command::Advance {
                        cell: "gantry-cell".into(),
                        steps: 32,
                    },
                )
                .expect("advance restored gantry");
            if let Reply::Advanced {
                outcome: Some(out), ..
            } = reply
            {
                assert!(
                    matches!(out, Outcome::Completed { .. }),
                    "expected restored completion"
                );
                return;
            }
        }
        panic!("restored gantry cell did not finish");
    }
}
