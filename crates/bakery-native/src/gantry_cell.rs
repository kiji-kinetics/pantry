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
    checkpoint::{self, Kind},
    gantry_control::{
        CLAMP_OPEN_M, DoorActuation, Failure, Fault, GantrySetup, Measurements, Mode, Mount,
        PhaseTask, Plan, PlanSample, SETTLE_MARGIN_S, StationReceipt, TransitKind, build_plan,
        sample_plan, verify_oven_rail, verify_rack_slot,
    },
    host::{CheckpointRef, Executing},
    native::{GantryControl, GantryEngine, GantryEngineSnapshot, GantryMeasurement, MAX_TRAYS},
    robot::Robot,
    station_reply::{
        self, DenseAdvance, DenseIdentity, DenseSegment, Digested, Event, IdleRecording,
        StationHost, StationWorld, StepFault, finish_dense_advance, reference,
    },
};

const TIMESTEP: f64 = 0.002;
const FIXTURE_ID: &str = "persistent-gantry-bake/1";
const RECORDING_KIND: &str = "gantry-physics-recording";

const PLAN_FULL: &[&str] = &[
    "prep-pick",
    "oven-load",
    "bake",
    "oven-unload",
    "rack-place",
];
const PLAN_LOAD: &[&str] = &["prep-pick", "oven-load", "bake-start"];
const PLAN_UNLOAD: &[&str] = &["oven-unload", "rack-place"];

fn default_tray_count() -> u8 {
    1
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct StationInput {
    pub mount: Mount,
    pub(crate) mode: Mode,
    pub(crate) fault: Fault,
    #[serde(default = "default_tray_count")]
    pub tray_count: u8,
    #[serde(default)]
    pub payload_mass_g: Option<u16>,
    #[serde(default)]
    pub door_actuation: DoorActuation,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(try_from = "StationInput", rename_all = "camelCase")]
pub struct GantryStation {
    pub mount: Mount,
    mode: Mode,
    fault: Fault,
    #[serde(default = "default_tray_count")]
    pub tray_count: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payload_mass_g: Option<u16>,
    #[serde(default, skip_serializing_if = "is_default_door_actuation")]
    pub door_actuation: DoorActuation,
}

impl TryFrom<StationInput> for GantryStation {
    type Error = &'static str;

    fn try_from(input: StationInput) -> Result<Self, Self::Error> {
        if input.mode == Mode::LoadOven && input.fault == Fault::BlockedRack {
            return Err("A load-only operation never visits the cooling rack");
        }
        Ok(Self {
            mount: input.mount,
            mode: input.mode,
            fault: input.fault,
            tray_count: input.tray_count,
            payload_mass_g: input.payload_mass_g,
            door_actuation: input.door_actuation,
        })
    }
}

fn is_default_door_actuation(d: &DoorActuation) -> bool {
    *d == DoorActuation::Motorized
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
            robot: Robot::fairino_fr10(),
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
                && self.robot.is_fairino_fr10()
                && (1..=MAX_TRAYS as u8).contains(&self.station.tray_count)
                && self
                    .station
                    .payload_mass_g
                    .is_none_or(|g| (200..=2500).contains(&g))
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
    wrist_force_n: [f64; 3],
    wrist_torque_nm: [f64; 3],
    peak_torque_ratio: f64,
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
        measurements: Box<Measurements>,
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

impl HoldTarget {
    /// Holds the rail, the arm, the door and the damper where they are, with
    /// the clamp open and the fan stopped.
    fn at(m: &GantryMeasurement) -> Self {
        Self {
            rail_x: m.rail_x,
            joints: m.joints,
            clamp_m: CLAMP_OPEN_M,
            door_rad: m.door_rad,
            fan_rad_s: 0.0,
            damper_rad: m.damper_rad,
        }
    }
}

/// A running bake. `phase` is the index of the plan phase of the last step
/// (none before the first step); the plan at `elapsed` gives it, and a restore
/// refuses a checkpoint where the two differ.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct RunningState {
    attempt_id: String,
    sequence: usize,
    elapsed: usize,
    phase: Option<usize>,
    active_tray: usize,
    staged_trays: [bool; MAX_TRAYS],
    max_tray_tilt_deg: f64,
    pub(crate) unexpected_arm_contacts: usize,
    pub(crate) oven_receipts: Vec<StationReceipt>,
    pub(crate) rack_receipts: Vec<StationReceipt>,
}

/// The receipt that a report names for a station: the one at `station`, or
/// the first.
fn named_receipt(receipts: &[StationReceipt], station: &str) -> Option<StationReceipt> {
    receipts
        .iter()
        .find(|receipt| receipt.station == station)
        .or_else(|| receipts.first())
        .cloned()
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
    #[serde(default)]
    filtered_q_cmd: Option<[f64; 6]>,
    #[serde(default)]
    admittance_offset_m: [f64; 3],
    running: Option<RunningState>,
}

pub(crate) enum Ended {
    Completed,
    Failed(Failure),
}

impl RunningState {
    pub(crate) fn new(attempt_id: &str) -> Self {
        let mut staged_trays = [false; MAX_TRAYS];
        staged_trays[0] = true;
        Self {
            attempt_id: attempt_id.to_owned(),
            sequence: 0,
            elapsed: 0,
            phase: None,
            active_tray: 0,
            staged_trays,
            max_tray_tilt_deg: 0.0,
            unexpected_arm_contacts: 0,
            oven_receipts: Vec::new(),
            rack_receipts: Vec::new(),
        }
    }

    /// Both hosts apply the same interlocks and grade every physics step.
    /// Offline trials may disturb the command, but never the expected plan.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn step(
        &mut self,
        engine: &mut GantryEngine,
        setup: &GantrySetup,
        plan: &Plan,
        mode: Mode,
        ps: &PlanSample<'_>,
        command: GantryControl,
        compliant: bool,
    ) -> Result<(GantryMeasurement, Option<Ended>)> {
        self.elapsed += 1;
        let step = self.elapsed;
        self.phase = Some(ps.phase);
        self.active_tray = ps.active_tray;
        if let Some(next) = ps.stage_prep_tray {
            if !self.staged_trays[next] {
                engine.stage_tray(next, setup.prep_tray_pos);
                self.staged_trays[next] = true;
            }
        }
        if ps.require_door_open {
            let before = engine.measure(ps.active_tray);
            if before.door_rad.to_degrees() < 85.0 {
                return Ok((before, Some(Ended::Failed(Failure::OvenDoorClosed))));
            }
        }
        engine.step_with_control_mode(command, compliant)?;
        let m = engine.measure(ps.active_tray);
        let in_carrying_transit = ps.transit != TransitKind::None;
        if m.tray_tilt_deg > self.max_tray_tilt_deg {
            self.max_tray_tilt_deg = m.tray_tilt_deg;
        }
        self.unexpected_arm_contacts = self.unexpected_arm_contacts.max(m.unexpected_arm_contacts);

        // Live physics fault checks.
        if m.obstacle_contacts > 0 {
            return Ok((m, Some(Ended::Failed(Failure::RackSlotBlocked))));
        }
        if m.unexpected_arm_contacts > 0 {
            return Ok((m, Some(Ended::Failed(Failure::UnexpectedArmContact))));
        }
        let should_be_carrying = ps.control.carrying || in_carrying_transit;
        let dropped_in_transit =
            in_carrying_transit && (m.tray_pose[2] < 1.25 || m.clamp_m > 0.026);
        if should_be_carrying
            && (m.tray_tilt_deg > 25.0 || m.tray_pose[2] < 0.80 || dropped_in_transit)
        {
            return Ok((m, Some(Ended::Failed(Failure::TrayDropped))));
        }

        // Verify settled receipts for every loaded oven rail once baking begins
        // (or at the end of a load-oven cycle).
        let elapsed_after_s = step as f64 * TIMESTEP;
        let finished_plan = elapsed_after_s >= plan.total_s + SETTLE_MARGIN_S;

        if self.oven_receipts.is_empty()
            && matches!(mode, Mode::LoadOven | Mode::FullBakeCycle)
            && (ps.task == PhaseTask::BakeCycle || (mode == Mode::LoadOven && finished_plan))
        {
            let mut all_passed = true;
            for &a in &plan.assignments {
                let rec = verify_oven_rail(a, setup.oven_rail_pos(a.oven_rail), &m);
                if !rec.passed {
                    all_passed = false;
                }
                self.oven_receipts.push(rec);
            }
            if !all_passed {
                return Ok((m, Some(Ended::Failed(Failure::OvenReceiptFailed))));
            }
        }

        if finished_plan {
            if matches!(mode, Mode::UnloadToRack | Mode::FullBakeCycle) {
                let mut all_passed = true;
                for &a in &plan.assignments {
                    let rec = verify_rack_slot(a, setup.cooling_slot_pos(a.rack_slot), &m);
                    if !rec.passed {
                        all_passed = false;
                    }
                    self.rack_receipts.push(rec);
                }
                if !all_passed {
                    return Ok((m, Some(Ended::Failed(Failure::RackReceiptFailed))));
                }
            }
            return Ok((m, Some(Ended::Completed)));
        }

        Ok((m, None))
    }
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
        let payload_kg = definition
            .station
            .payload_mass_g
            .map_or(crate::native::TRAY_MASS_KG, |g| f64::from(g) / 1000.0);
        engine.configure_station(definition.station.mount == Mount::OptionA2, payload_kg);
        engine.restore(&setup.initial_state)?;
        let plan = build_plan(
            &mut engine,
            &setup,
            definition.station.mode,
            definition.station.tray_count,
            definition.station.door_actuation,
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
        let payload_kg = saved
            .definition
            .station
            .payload_mass_g
            .map_or(crate::native::TRAY_MASS_KG, |g| f64::from(g) / 1000.0);
        engine.configure_station(
            saved.definition.station.mount == Mount::OptionA2,
            payload_kg,
        );
        engine.restore(&setup.initial_state)?;
        let plan = build_plan(
            &mut engine,
            &setup,
            saved.definition.station.mode,
            saved.definition.station.tray_count,
            saved.definition.station.door_actuation,
        )?;
        engine.restore_snapshot(&GantryEngineSnapshot {
            integration_state: saved.integration_state,
            filtered_q_cmd: saved.filtered_q_cmd,
            admittance_offset_m: saved.admittance_offset_m,
        })?;
        // An operation's checkpoint holds its next segment number, and a
        // restore names the same number (Refactor 18, step 12; F39). Its
        // fields agree: a running bake is prepared, its phase is the plan
        // phase of its last step, its trays are of the station, and it holds
        // no rack receipt, which only the end of the plan writes (step 13, F8).
        let running = saved.running;
        match &running {
            Some(r) => {
                ensure!(
                    r.sequence == sequence,
                    "The segment number differs from the checkpoint"
                );
                let trays = usize::from(saved.definition.station.tray_count);
                let phase = r.elapsed.checked_sub(1).map(|step| {
                    sample_plan(
                        &plan,
                        step as f64 * TIMESTEP,
                        saved.definition.station.fault,
                    )
                    .phase
                });
                ensure!(
                    saved.status == Status::Prepared
                        && r.phase == phase
                        && r.elapsed <= saved.steps
                        && r.active_tray < trays
                        && r.staged_trays[0]
                        && r.staged_trays[trays..].iter().all(|staged| !staged)
                        && r.rack_receipts.is_empty(),
                    "The gantry checkpoint fields disagree"
                );
            }
            None => ensure!(sequence == 0, "An idle gantry checkpoint has no segment"),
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
        let snapshot = self.engine.snapshot();
        let saved = Saved {
            schema_version: 1,
            definition: self.definition.clone(),
            steps: self.steps,
            status: self.status,
            hold: self.hold.clone(),
            integration_state: snapshot.integration_state,
            filtered_q_cmd: snapshot.filtered_q_cmd,
            admittance_offset_m: snapshot.admittance_offset_m,
            running: self.running.clone(),
        };
        let content = checkpoint::write(Kind::GantryCellCheckpoint, &saved)?;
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
                    task: ps.task.label().to_owned(),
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
            wrist_force_n: m.wrist_force_n,
            wrist_torque_nm: m.wrist_torque_nm,
            peak_torque_ratio: m.peak_torque_ratio,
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
            handle_rad: 0.0,
            fan_rad_s: self.hold.fan_rad_s,
            damper_rad: self.hold.damper_rad,
            carrying: false,
            compliant: false,
        };
        self.engine.step_with_control(ctrl)?;
        self.steps += 1;
        Ok(self.engine.measure(self.active_tray()))
    }

    fn operation_step(
        &mut self,
        events: &mut Vec<Event>,
    ) -> Result<(GantryMeasurement, Option<Ended>)> {
        let running = self
            .running
            .as_mut()
            .context("No gantry bake operation is running")?;
        let station = self.definition.station;
        let ps = sample_plan(&self.plan, running.elapsed as f64 * TIMESTEP, station.fault);
        let changed = running.phase != Some(ps.phase);
        let result = running.step(
            &mut self.engine,
            &self.setup,
            &self.plan,
            station.mode,
            &ps,
            ps.control,
            true,
        )?;
        self.steps += 1;
        if changed {
            events.push(Event::Phase {
                step: running.elapsed,
                label: ps.label.to_owned(),
            });
        }
        Ok(result)
    }

    /// Advances the cell. A failed advance puts back the full physics and
    /// controller state before it, so that the cell stays at its last
    /// checkpoint (Refactor 18, step 13; F8).
    fn advance(&mut self, allowance: usize, fault: Option<usize>) -> Result<Reply> {
        ensure!((1..=32).contains(&allowance), "Use 1–32 gantry steps");
        self.transaction(|world| world.advance_steps(allowance, fault))
    }

    fn transaction(&mut self, execute: impl FnOnce(&mut Self) -> Result<Reply>) -> Result<Reply> {
        let snapshot = self.engine.snapshot();
        let steps = self.steps;
        let status = self.status;
        let hold = self.hold.clone();
        let running = self.running.clone();
        let predecessor = self.predecessor.clone();
        match execute(self) {
            Ok(reply) => Ok(reply),
            Err(error) => {
                self.engine.restore_snapshot(&snapshot)?;
                self.steps = steps;
                self.status = status;
                self.hold = hold;
                self.running = running;
                self.predecessor = predecessor;
                Err(error)
            }
        }
    }

    fn advance_steps(&mut self, allowance: usize, fault: Option<usize>) -> Result<Reply> {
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
            let m = if attempt.is_some() && fault == Some(index) {
                // The step that the controller could not complete: the cell
                // holds where it is instead, and the bake ends.
                self.hold = HoldTarget::at(&self.engine.measure(self.active_tray()));
                let held = self.idle_step()?;
                if let Some(r) = &mut self.running {
                    r.elapsed += 1;
                }
                ended = Some(Ended::Failed(Failure::ExecutionError));
                held
            } else if attempt.is_some() {
                let (measured, done) = self
                    .operation_step(&mut events)
                    .map_err(StepFault::at(index))?;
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
                    measurements: Box::new(Measurements {
                        elapsed_s: r.elapsed as f64 * TIMESTEP,
                        max_tray_tilt_deg: r.max_tray_tilt_deg,
                        unexpected_arm_contacts: r.unexpected_arm_contacts,
                        oven_receipt: named_receipt(&r.oven_receipts, "oven_rail2"),
                        rack_receipt: named_receipt(&r.rack_receipts, "cooling_rack_slot7"),
                        oven_receipts: r.oven_receipts.clone(),
                        rack_receipts: r.rack_receipts.clone(),
                    }),
                })
            }
            Some(Ended::Failed(reason)) => {
                events.push(Event::Failure { step: end });
                let disposition = reason.derive_disposition(
                    self.definition.station.mode,
                    self.active_tray(),
                    &last_m,
                    &self.plan.assignments,
                );
                Some(Outcome::Failed {
                    reason: *reason,
                    disposition,
                })
            }
        };

        if let (Some(last_sample), Some(out)) = (samples.last_mut(), &outcome) {
            last_sample.report = Some(Report {
                outcome: out.clone(),
            });
        }

        if let Some(result) = &ended {
            self.hold = HoldTarget::at(&last_m);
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
            content.len() <= 16 * 1024 * 1024 && digest(content.as_bytes()) == expected,
            "Gantry checkpoint digest differs"
        );
        let saved: Saved = checkpoint::read(Kind::GantryCellCheckpoint, content.as_bytes())?;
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

    fn start(&mut self, _assets: &Assets, attempt_id: &str, task: Task) -> Result<Vec<String>> {
        let Task::GantryBake = task;
        ensure!(self.running.is_none(), "Gantry cell is already executing");
        ensure!(
            self.status == Status::Prepared,
            "Gantry cell already finished its bake cycle"
        );
        self.running = Some(RunningState::new(attempt_id));
        let labels = match self.definition.station.mode {
            Mode::FullBakeCycle => PLAN_FULL,
            Mode::LoadOven => PLAN_LOAD,
            Mode::UnloadToRack => PLAN_UNLOAD,
        };
        Ok(labels.iter().map(|label| (*label).to_owned()).collect())
    }

    fn advance(&mut self, _assets: &Assets, steps: usize, fault: Option<usize>) -> Result<Reply> {
        World::advance(self, steps, fault)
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

// Offline recovery journey. Abort a partially executed batch, then return the
// retried segment for comparison against the uninterrupted host.
#[cfg(not(target_os = "emscripten"))]
pub fn verify_rollback(assets: &Assets, content: &[u8]) -> Result<Reply> {
    let saved: Saved = checkpoint::read(Kind::GantryCellCheckpoint, content)?;
    let sequence = saved
        .running
        .as_ref()
        .context("Expected a running gantry")?
        .sequence;
    let mut world = World::restore(assets, saved, digest(content), sequence)?;
    let mut executed = 0;
    let aborted = world.transaction(|trial| {
        for _ in 0..13 {
            let (_, ended) = trial.operation_step(&mut Vec::new())?;
            ensure!(ended.is_none(), "Gantry ended before the interruption");
            executed += 1;
        }
        anyhow::bail!("Interrupted gantry batch")
    });
    ensure!(
        executed == 13 && aborted.is_err(),
        "Failed to interrupt the batch"
    );
    ensure!(
        world.seal()?.0.as_bytes() == content,
        "Rollback changed the checkpoint"
    );
    world.advance(32, None)
}
