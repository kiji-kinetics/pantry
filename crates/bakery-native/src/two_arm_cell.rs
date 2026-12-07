//! Persistent coupled two-arm FAIRINO FR10 + shared Maruzen MBCO-4ME bake cell
//! (Plan 24). Two 6-DOF FR10 arms and two independent 400 × 300 mm baking trays
//! operate in one shared MuJoCo 4.0.0 collision space with pipelined oven-mouth
//! interlocking (`overlapped`), sequential baseline (`sequential`), and
//! interlock-off negative safety control (`conflict`).
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};

use crate::artifact::ExecutionIdentity;
use crate::assets::{Assets, Geometry};
use crate::checkpoint::Kind;
use crate::native::transfer::{SPANNER_CLOSED_JAW_M, SPANNER_OPEN_JAW_M};
use crate::native::{TwoArmControl, TwoArmEngine, TwoArmMeasurement};
use crate::robot::Robot;
use crate::station_reply::{
    self, DenseActive, DenseReply, DenseStationCore, DenseStationSpec, DenseStepResult,
    DualGlbDefinition, Event, ExecutionFailure, MeasuredOutcome, MeasuredReport, StationStatus,
    quintic_point, round_n,
};

const TIMESTEP: f64 = 0.002;
const SAMPLE_STRIDE: usize = 25;
const FIXTURE_ID: &str = "persistent-two-arm-bake/1";
const RECORDING_KIND: &str = "two-arm-physics-recording";
const SPANNER_GRASP_OFFSET: [f64; 3] = [0.0, -0.005, 0.011];
const MAX_OPERATION_STEPS: usize = 30_000;
const CONFLICT_HALT_CONTACTS: usize = 30;

const SPEC: DenseStationSpec = DenseStationSpec::new(
    "two-arm",
    "Two-arm",
    RECORDING_KIND,
    Kind::TwoArmCellCheckpoint,
    SAMPLE_STRIDE,
    &[
        "unload-oven",
        "interlock-swap",
        "load-fresh-tray",
        "settle-rack",
    ],
);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum TwoArmMode {
    Overlapped,
    Sequential,
    Conflict,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct TwoArmStation {
    pub mode: TwoArmMode,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct TwoArmSetup {
    pub initial_state: Vec<f64>,
    pub cobot1_init: [f64; 6],
    pub cobot2_init: [f64; 6],
    pub cobot1_base: [f64; 7],
    pub cobot2_base: [f64; 7],
    pub cobot1_base_pos: [f64; 3],
    pub cobot2_base_pos: [f64; 3],
    pub oven_pose: [f64; 7],
    pub door_angle_rad: f64,
    pub fresh_tray_pos: [f64; 3],
    pub baked_tray_rail2_pos: [f64; 3],
    pub cooling_rack_pos: [f64; 3],
    pub robot_glb_sha256: String,
    pub oven_glb_sha256: String,
    pub geometry: Vec<Geometry>,
}

pub type Definition = DualGlbDefinition<TwoArmStation>;

pub fn define(
    assets: &Assets,
    run_id: String,
    cell_id: String,
    station: TwoArmStation,
) -> Result<Definition> {
    let (_, setup_path, model_hash) = assets.two_arm()?;
    let setup: TwoArmSetup = crate::artifact::read_json(&setup_path)?;
    let definition = Definition {
        schema_version: 1,
        fixture: FIXTURE_ID.to_owned(),
        run_id,
        cell_id,
        robot: Robot::fairino_fr10(),
        station,
        timestep: TIMESTEP,
        model_hash,
        robot_glb_sha256: setup.robot_glb_sha256,
        oven_glb_sha256: setup.oven_glb_sha256,
        execution: ExecutionIdentity::current(),
    };
    validate_definition(&definition, assets)?;
    Ok(definition)
}

fn validate_definition(def: &Definition, assets: &Assets) -> Result<()> {
    ensure!(
        def.robot.is_fairino_fr10(),
        "Coupled two-arm cell uses the FR10"
    );
    let (_, _, expected_hash) = assets.two_arm()?;
    def.check(FIXTURE_ID, &expected_hash, "Coupled two-arm")
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayReceipt {
    pub pos_err_mm: f64,
    pub tilt_deg: f64,
    pub final_xyz: [f64; 3],
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Measurements {
    pub mode: TwoArmMode,
    pub cycle_seconds: f64,
    pub c1_interlock_wait_s: f64,
    pub c2_cleared_mouth_s: Option<f64>,
    pub min_arm_to_arm_mm: f64,
    pub min_cobot1_to_door_mm: f64,
    pub min_cobot2_to_door_mm: f64,
    pub min_tray_to_tray_mm: f64,
    pub arm_to_arm_contacts: usize,
    pub tray_to_tray_contacts: usize,
    pub door_contacts: usize,
    pub max_inter_arm_contact_n: f64,
    pub tray_baked_at_rack: TrayReceipt,
    pub tray_fresh_at_rail2: TrayReceipt,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Failure {
    InterArmCollision,
    DoorCollision,
    PlacementError,
    /// A controller could not complete a step.
    ExecutionError,
}

impl ExecutionFailure for Failure {
    fn execution_error() -> Self {
        Self::ExecutionError
    }
}

pub type Outcome = MeasuredOutcome<Measurements, Failure>;
pub type Report = MeasuredReport<Measurements, Failure>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlSample {
    pub cobot1_phase: String,
    pub cobot2_phase: String,
    pub elapsed_s: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    pub step: usize,
    pub cobot1_joints: [f64; 6],
    pub cobot2_joints: [f64; 6],
    pub cobot1_clamp_m: f64,
    pub cobot2_clamp_m: f64,
    pub cobot1_tool: [f64; 7],
    pub cobot1_jaw: [f64; 7],
    pub cobot2_tool: [f64; 7],
    pub cobot2_jaw: [f64; 7],
    pub tray_fresh: [f64; 7],
    pub tray_baked: [f64; 7],
    pub mouth_free: bool,
    pub c1_interlock_wait_s: f64,
    pub c2_cleared_mouth_s: Option<f64>,
    pub min_arm_to_arm_mm: f64,
    pub min_cobot1_to_door_mm: f64,
    pub min_cobot2_to_door_mm: f64,
    pub min_tray_to_tray_mm: f64,
    pub arm_to_arm_contacts: usize,
    pub tray_to_tray_contacts: usize,
    pub door_contacts: usize,
    pub max_inter_arm_contact_n: f64,
    pub control: ControlSample,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub report: Option<Report>,
}

pub type Reply = DenseReply<Sample, Outcome>;

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Task {
    TwoArmSwap,
}

pub type Command = station_reply::Command<Definition, Task>;

#[derive(Clone, Debug)]
struct PhaseLeg {
    label: &'static str,
    target_xyz: [f64; 3],
    duration_s: f64,
    closed: bool,
    carrying: bool,
    wait_for_mouth: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct RunnerState {
    leg_idx: usize,
    step_in_leg: usize,
    q_cmd: [f64; 6],
    p_start: [f64; 3],
    jaw_start: f64,
    jaw_cmd: f64,
    carrying: bool,
    done: bool,
    waiting_steps: usize,
}

impl RunnerState {
    fn new(q_cmd: [f64; 6], p_start: [f64; 3]) -> Self {
        Self {
            leg_idx: 0,
            step_in_leg: 0,
            q_cmd,
            p_start,
            jaw_start: SPANNER_OPEN_JAW_M,
            jaw_cmd: SPANNER_OPEN_JAW_M,
            carrying: false,
            done: false,
            waiting_steps: 0,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Running {
    c1: RunnerState,
    c2: RunnerState,
    c1_prev_phase: Option<usize>,
    c2_prev_phase: Option<usize>,
    mouth_free: bool,
    c2_cleared_mouth_s: Option<f64>,
    min_arm_to_arm_mm: f64,
    min_cobot1_to_door_mm: f64,
    min_cobot2_to_door_mm: f64,
    min_tray_to_tray_mm: f64,
    arm_to_arm_contacts: usize,
    tray_to_tray_contacts: usize,
    door_contacts: usize,
    max_inter_arm_contact_n: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct HoldTarget {
    q1: [f64; 6],
    q2: [f64; 6],
    jaw1: f64,
    jaw2: f64,
}

/// Holds both arms where they are.
fn hold_at(m: &TwoArmMeasurement) -> HoldTarget {
    HoldTarget {
        q1: m.cobot1_joints,
        q2: m.cobot2_joints,
        jaw1: m.cobot1_clamp_m,
        jaw2: m.cobot2_clamp_m,
    }
}

fn add3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

fn leg(
    label: &'static str,
    target_xyz: [f64; 3],
    duration_s: f64,
    closed: bool,
    carrying: bool,
) -> PhaseLeg {
    PhaseLeg {
        label,
        target_xyz,
        duration_s,
        closed,
        carrying,
        wait_for_mouth: false,
    }
}

fn build_legs(setup: &TwoArmSetup, mode: TwoArmMode) -> (Vec<PhaseLeg>, Vec<PhaseLeg>) {
    let fresh_src = setup.fresh_tray_pos;
    let rail2_dest = setup.baked_tray_rail2_pos;
    let rack_dest = setup.cooling_rack_pos;

    let fresh_grasp = add3(fresh_src, [0.0, 0.0, 0.011]);
    let rail2_grip = add3(rail2_dest, SPANNER_GRASP_OFFSET);
    let rack_grip = add3(rack_dest, SPANNER_GRASP_OFFSET);
    let slide_z = (rail2_dest[2] + 0.042).max(fresh_src[2] + 0.30);

    let c1_standby = [fresh_src[0], fresh_src[1], fresh_src[2] + 0.24];
    let c2_standby = [rack_dest[0], rack_dest[1], slide_z];
    let c1_stage = [0.34, -0.56, slide_z];

    let c2_mouth_enter = [rail2_grip[0], rail2_grip[1] - 0.48, rail2_grip[2] + 0.049];
    let c2_enter = [rail2_grip[0], rail2_grip[1], rail2_grip[2] + 0.049];
    let c2_lift = [rail2_grip[0], rail2_grip[1], slide_z];
    let c2_extract = [rail2_grip[0], -0.82, slide_z];
    let c2_clear = [-0.96, -1.16, slide_z];
    let c2_over_rack = [rack_grip[0], rack_grip[1], slide_z];
    let c2_place = add3(rack_grip, [0.0, 0.0, 0.004]);
    let c2_clear_rear = add3(c2_place, [0.0, 0.004, 0.0]);
    let c2_retract = add3(c2_clear_rear, [0.0, 0.0, 0.16]);

    let c2_legs = vec![
        leg("c2_settle", c2_standby, 0.4, false, false),
        leg("c2_to_clear", c2_clear, 2.0, false, false),
        leg("c2_to_mouth", c2_mouth_enter, 2.0, false, false),
        leg("c2_enter_oven", c2_enter, 2.2, false, false),
        leg("c2_seat", rail2_grip, 1.5, false, false),
        leg("c2_grasp", rail2_grip, 0.8, true, false),
        leg("c2_hold", rail2_grip, 0.4, true, false),
        leg("c2_lift", c2_lift, 1.2, true, true),
        leg("c2_extract", c2_extract, 2.4, true, true),
        leg("c2_clear_mouth", c2_clear, 2.2, true, true),
        leg("c2_over_rack", c2_over_rack, 2.2, true, true),
        leg("c2_place", c2_place, 2.0, true, true),
        leg("c2_release", c2_place, 0.8, false, false),
        leg("c2_clear_rear", c2_clear_rear, 0.6, false, false),
        leg("c2_retract", c2_retract, 1.5, false, false),
        leg("c2_settled", c2_retract, 1.2, false, false),
    ];

    let c1_approach = add3(fresh_src, [0.0, 0.0, 0.16]);
    let c1_lifted = [fresh_grasp[0], fresh_grasp[1], slide_z];
    let c1_mouth = [rail2_grip[0], rail2_grip[1] - 0.48, slide_z];
    let c1_insert = [rail2_grip[0], rail2_grip[1], slide_z];
    let c1_place = add3(rail2_grip, [0.0, 0.0, 0.004]);
    let c1_clear_rear = add3(c1_place, [0.0, 0.004, 0.0]);
    let c1_lift_clear = add3(c1_clear_rear, [0.0, 0.0, 0.049]);
    let c1_mouth_out = [rail2_grip[0], rail2_grip[1] - 0.48, c1_lift_clear[2]];

    let mut c1_legs = vec![
        leg("c1_settle", c1_standby, 0.4, false, false),
        leg("c1_approach", c1_approach, 1.2, false, false),
        leg("c1_seat", fresh_grasp, 2.0, false, false),
        leg("c1_grasp", fresh_grasp, 0.8, true, false),
        leg("c1_hold", fresh_grasp, 0.4, true, false),
        leg("c1_lift", c1_lifted, 2.0, true, true),
        leg("c1_stage", c1_stage, 2.0, true, true),
        leg("c1_align_oven", c1_mouth, 2.4, true, true),
        leg("c1_insert_oven", c1_insert, 2.6, true, true),
        leg("c1_place", c1_place, 1.5, true, true),
        leg("c1_release", c1_place, 0.8, false, false),
        leg("c1_clear_rear", c1_clear_rear, 0.6, false, false),
        leg("c1_lift_clear", c1_lift_clear, 1.2, false, false),
        leg("c1_out", c1_mouth_out, 2.2, false, false),
        leg("c1_return_stage", c1_stage, 2.0, false, false),
        leg("c1_settled", c1_stage, 1.2, false, false),
    ];
    c1_legs[0].wait_for_mouth = mode == TwoArmMode::Sequential;
    c1_legs[7].wait_for_mouth = mode == TwoArmMode::Overlapped;
    (c1_legs, c2_legs)
}

fn step_runner(
    engine: &mut TwoArmEngine,
    arm_index: usize,
    runner: &mut RunnerState,
    legs: &[PhaseLeg],
    mouth_free: bool,
) -> Result<([f64; 6], f64, bool)> {
    if runner.done {
        return Ok((runner.q_cmd, runner.jaw_cmd, false));
    }
    let current = &legs[runner.leg_idx];
    if current.wait_for_mouth && !mouth_free && runner.step_in_leg == 0 {
        runner.waiting_steps += 1;
        return Ok((runner.q_cmd, runner.jaw_cmd, runner.carrying));
    }
    let total_steps = ((current.duration_s / TIMESTEP).round() as usize).max(1);
    let (target_p, blend) = quintic_point(
        runner.p_start,
        current.target_xyz,
        runner.step_in_leg,
        total_steps,
    );
    let target_jaw = if current.closed {
        SPANNER_CLOSED_JAW_M
    } else {
        SPANNER_OPEN_JAW_M
    };
    runner.jaw_cmd = runner.jaw_start + blend * (target_jaw - runner.jaw_start);
    runner.q_cmd = engine.solve_ik_arm(arm_index, target_p, runner.q_cmd)?;
    runner.carrying = current.carrying;
    runner.step_in_leg += 1;
    if runner.step_in_leg >= total_steps {
        runner.p_start = current.target_xyz;
        runner.jaw_start = target_jaw;
        runner.leg_idx += 1;
        runner.step_in_leg = 0;
        if runner.leg_idx >= legs.len() {
            runner.done = true;
        }
    }
    Ok((runner.q_cmd, runner.jaw_cmd, runner.carrying))
}

fn tray_receipt(pose: &[f64; 7], target: [f64; 3]) -> TrayReceipt {
    let err = ((pose[0] - target[0]).powi(2)
        + (pose[1] - target[1]).powi(2)
        + (pose[2] - target[2]).powi(2))
    .sqrt()
        * 1000.0;
    let up_z = (1.0 - 2.0 * (pose[4] * pose[4] + pose[5] * pose[5])).clamp(-1.0, 1.0);
    TrayReceipt {
        pos_err_mm: round_n(err, 100.0),
        tilt_deg: round_n(up_z.acos().to_degrees(), 100.0),
        final_xyz: [
            round_n(pose[0], 10000.0),
            round_n(pose[1], 10000.0),
            round_n(pose[2], 10000.0),
        ],
    }
}

pub struct TwoArmCore {
    definition: Definition,
    setup: TwoArmSetup,
    c1_legs: Vec<PhaseLeg>,
    c2_legs: Vec<PhaseLeg>,
}

impl TwoArmCore {
    fn open_engine(
        assets: &Assets,
        definition: &Definition,
    ) -> Result<(TwoArmEngine, TwoArmSetup)> {
        validate_definition(definition, assets)?;
        let (model_path, setup_path, _) = assets.two_arm()?;
        let setup: TwoArmSetup = crate::artifact::read_json(&setup_path)?;
        let engine = TwoArmEngine::load(&model_path)?;
        ensure!(
            (engine.core.timestep() - TIMESTEP).abs() < 1e-12,
            "Coupled two-arm model requires a 2 ms timestep"
        );
        Ok((engine, setup))
    }

    fn sample_from(
        &self,
        active: Option<&DenseActive<Running>>,
        status: StationStatus,
        step: usize,
        m: &TwoArmMeasurement,
        report: Option<Report>,
    ) -> Sample {
        let (
            c1_phase,
            c2_phase,
            elapsed_s,
            mouth_free,
            wait_s,
            cleared_s,
            min_arm,
            min_c1_door,
            min_c2_door,
            min_tray,
            arm_c,
            tray_c,
            door_c,
            max_n,
        ) = match active {
            Some(a) => {
                let r = &a.state;
                (
                    if r.c1.done {
                        "done"
                    } else {
                        self.c1_legs[r.c1.leg_idx].label
                    },
                    if r.c2.done {
                        "done"
                    } else {
                        self.c2_legs[r.c2.leg_idx].label
                    },
                    Some(a.elapsed as f64 * TIMESTEP),
                    r.mouth_free,
                    round_n(r.c1.waiting_steps as f64 * TIMESTEP, 100.0),
                    r.c2_cleared_mouth_s.map(|v| round_n(v, 100.0)),
                    round_n(r.min_arm_to_arm_mm, 10.0),
                    round_n(r.min_cobot1_to_door_mm, 10.0),
                    round_n(r.min_cobot2_to_door_mm, 10.0),
                    round_n(r.min_tray_to_tray_mm, 10.0),
                    r.arm_to_arm_contacts,
                    r.tray_to_tray_contacts,
                    r.door_contacts,
                    round_n(r.max_inter_arm_contact_n, 10.0),
                )
            }
            None => (
                status.label(),
                status.label(),
                None,
                self.definition.station.mode == TwoArmMode::Conflict,
                0.0,
                None,
                500.0,
                500.0,
                500.0,
                500.0,
                0,
                0,
                0,
                0.0,
            ),
        };
        Sample {
            step,
            cobot1_joints: m.cobot1_joints,
            cobot2_joints: m.cobot2_joints,
            cobot1_clamp_m: m.cobot1_clamp_m,
            cobot2_clamp_m: m.cobot2_clamp_m,
            cobot1_tool: m.cobot1_tool,
            cobot1_jaw: m.cobot1_jaw,
            cobot2_tool: m.cobot2_tool,
            cobot2_jaw: m.cobot2_jaw,
            tray_fresh: m.tray_fresh,
            tray_baked: m.tray_baked,
            mouth_free,
            c1_interlock_wait_s: wait_s,
            c2_cleared_mouth_s: cleared_s,
            min_arm_to_arm_mm: min_arm,
            min_cobot1_to_door_mm: min_c1_door,
            min_cobot2_to_door_mm: min_c2_door,
            min_tray_to_tray_mm: min_tray,
            arm_to_arm_contacts: arm_c,
            tray_to_tray_contacts: tray_c,
            door_contacts: door_c,
            max_inter_arm_contact_n: max_n,
            control: ControlSample {
                cobot1_phase: c1_phase.to_owned(),
                cobot2_phase: c2_phase.to_owned(),
                elapsed_s,
            },
            report,
        }
    }

    fn build_measurements(
        &self,
        active: &DenseActive<Running>,
        m: &TwoArmMeasurement,
    ) -> Box<Measurements> {
        let r = &active.state;
        Box::new(Measurements {
            mode: self.definition.station.mode,
            cycle_seconds: round_n(active.elapsed as f64 * TIMESTEP, 100.0),
            c1_interlock_wait_s: round_n(r.c1.waiting_steps as f64 * TIMESTEP, 100.0),
            c2_cleared_mouth_s: r.c2_cleared_mouth_s.map(|v| round_n(v, 100.0)),
            min_arm_to_arm_mm: round_n(r.min_arm_to_arm_mm, 10.0),
            min_cobot1_to_door_mm: round_n(r.min_cobot1_to_door_mm, 10.0),
            min_cobot2_to_door_mm: round_n(r.min_cobot2_to_door_mm, 10.0),
            min_tray_to_tray_mm: round_n(r.min_tray_to_tray_mm, 10.0),
            arm_to_arm_contacts: r.arm_to_arm_contacts,
            tray_to_tray_contacts: r.tray_to_tray_contacts,
            door_contacts: r.door_contacts,
            max_inter_arm_contact_n: round_n(r.max_inter_arm_contact_n, 10.0),
            tray_baked_at_rack: tray_receipt(&m.tray_baked, self.setup.cooling_rack_pos),
            tray_fresh_at_rail2: tray_receipt(&m.tray_fresh, self.setup.baked_tray_rail2_pos),
        })
    }
}

impl DenseStationCore for TwoArmCore {
    type Station = TwoArmStation;
    type Task = Task;
    type Hold = HoldTarget;
    type Running = Running;
    type Outcome = Outcome;
    type Sample = Sample;
    type Engine = TwoArmEngine;

    const SPEC: DenseStationSpec = SPEC;

    fn open(
        assets: &Assets,
        definition: &Definition,
        restored_state: Option<&[f64]>,
    ) -> Result<(Self, TwoArmEngine, HoldTarget)> {
        let (mut engine, setup) = Self::open_engine(assets, definition)?;
        let state = restored_state.unwrap_or(&setup.initial_state);
        engine.core.restore(state, "two-arm ")?;
        let (c1_legs, c2_legs) = build_legs(&setup, definition.station.mode);
        let hold = HoldTarget {
            q1: setup.cobot1_init,
            q2: setup.cobot2_init,
            jaw1: SPANNER_OPEN_JAW_M,
            jaw2: SPANNER_OPEN_JAW_M,
        };
        Ok((
            Self {
                definition: definition.clone(),
                setup,
                c1_legs,
                c2_legs,
            },
            engine,
            hold,
        ))
    }

    fn begin_attempt(&mut self, engine: &mut TwoArmEngine, _task: Task) -> Result<Running> {
        engine.core.restore(&self.setup.initial_state, "two-arm ")?;
        let q1 = self.setup.cobot1_init;
        let q2 = self.setup.cobot2_init;
        let p1 = engine.fk_arm(0, q1);
        let p2 = engine.fk_arm(1, q2);
        Ok(Running {
            c1: RunnerState::new(q1, p1),
            c2: RunnerState::new(q2, p2),
            c1_prev_phase: None,
            c2_prev_phase: None,
            mouth_free: self.definition.station.mode == TwoArmMode::Conflict,
            c2_cleared_mouth_s: None,
            min_arm_to_arm_mm: 500.0,
            min_cobot1_to_door_mm: 500.0,
            min_cobot2_to_door_mm: 500.0,
            min_tray_to_tray_mm: 500.0,
            arm_to_arm_contacts: 0,
            tray_to_tray_contacts: 0,
            door_contacts: 0,
            max_inter_arm_contact_n: 0.0,
        })
    }

    fn step_active(
        &mut self,
        engine: &mut TwoArmEngine,
        active: &mut DenseActive<Running>,
        hold: &mut HoldTarget,
        next_step: usize,
        events: &mut Vec<Event>,
    ) -> DenseStepResult<Sample, Outcome> {
        let mode = self.definition.station.mode;
        let pre_m = engine.measure();
        let r = &mut active.state;

        let mouth_free = match mode {
            TwoArmMode::Overlapped => {
                if r.c2_cleared_mouth_s.is_none()
                    && r.c2.leg_idx >= 10
                    && pre_m.cobot2_grasp_xyz[0] < -0.82
                    && pre_m.cobot2_grasp_xyz[1] < -1.05
                {
                    r.c2_cleared_mouth_s = Some(active.elapsed as f64 * TIMESTEP);
                }
                r.c2_cleared_mouth_s.is_some()
            }
            TwoArmMode::Sequential => r.c2.done,
            TwoArmMode::Conflict => true,
        };
        r.mouth_free = mouth_free;

        let (q1_cmd, jaw1_m, carry1) =
            step_runner(engine, 0, &mut r.c1, &self.c1_legs, mouth_free)?;
        let (q2_cmd, jaw2_m, carry2) = step_runner(engine, 1, &mut r.c2, &self.c2_legs, true)?;

        let audit = engine.step_with_control(
            TwoArmControl {
                q1_cmd,
                jaw1_m,
                carry1,
                q2_cmd,
                jaw2_m,
                carry2,
            },
            active.elapsed % 10 == 0,
        )?;
        active.elapsed += 1;
        let m = engine.measure();

        r.arm_to_arm_contacts += audit.arm_to_arm_contacts;
        r.tray_to_tray_contacts += audit.tray_to_tray_contacts;
        r.door_contacts += audit.door_contacts;
        r.max_inter_arm_contact_n = r.max_inter_arm_contact_n.max(audit.max_inter_arm_contact_n);
        if let Some(d) = audit.min_arm_to_arm_mm {
            r.min_arm_to_arm_mm = r.min_arm_to_arm_mm.min(d);
        }
        if let Some(d) = audit.min_cobot1_to_door_mm {
            r.min_cobot1_to_door_mm = r.min_cobot1_to_door_mm.min(d);
        }
        if let Some(d) = audit.min_cobot2_to_door_mm {
            r.min_cobot2_to_door_mm = r.min_cobot2_to_door_mm.min(d);
        }
        if let Some(d) = audit.min_tray_to_tray_mm {
            r.min_tray_to_tray_mm = r.min_tray_to_tray_mm.min(d);
        }

        if !r.c1.done && r.c1_prev_phase != Some(r.c1.leg_idx) {
            events.push(Event::Phase {
                step: active.elapsed,
                label: self.c1_legs[r.c1.leg_idx].label.to_owned(),
            });
            r.c1_prev_phase = Some(r.c1.leg_idx);
        }
        if !r.c2.done && r.c2_prev_phase != Some(r.c2.leg_idx) {
            events.push(Event::Phase {
                step: active.elapsed,
                label: self.c2_legs[r.c2.leg_idx].label.to_owned(),
            });
            r.c2_prev_phase = Some(r.c2.leg_idx);
        }

        let terminal_outcome = if mode == TwoArmMode::Conflict
            && r.arm_to_arm_contacts + r.tray_to_tray_contacts >= CONFLICT_HALT_CONTACTS
        {
            Some((
                Outcome::Failed {
                    reason: Failure::InterArmCollision,
                    disposition: "gripped",
                },
                self.build_measurements(active, &m),
            ))
        } else if (r.c1.done && r.c2.done) || active.elapsed >= MAX_OPERATION_STEPS {
            let meas = self.build_measurements(active, &m);
            let out = if meas.arm_to_arm_contacts + meas.tray_to_tray_contacts > 0 {
                Outcome::Failed {
                    reason: Failure::InterArmCollision,
                    disposition: "gripped",
                }
            } else if meas.door_contacts > 0 {
                Outcome::Failed {
                    reason: Failure::DoorCollision,
                    disposition: "gripped",
                }
            } else if meas.tray_baked_at_rack.pos_err_mm >= 15.0
                || meas.tray_fresh_at_rail2.pos_err_mm >= 15.0
            {
                Outcome::Failed {
                    reason: Failure::PlacementError,
                    disposition: "gripped",
                }
            } else {
                Outcome::Completed {
                    measurements: meas.clone(),
                }
            };
            Some((out, meas))
        } else {
            None
        };

        let (outcome, report) =
            station_reply::end_measured(terminal_outcome, next_step, events, hold, hold_at(&m));
        let sample = self.sample_from(Some(active), StationStatus::Prepared, next_step, &m, report);
        let pairs = Some(engine.contact_pairs()?);
        Ok((sample, outcome, pairs))
    }

    fn step_hold(&mut self, engine: &mut TwoArmEngine, hold: &HoldTarget) -> Result<()> {
        engine.step_with_control(
            TwoArmControl {
                q1_cmd: hold.q1,
                jaw1_m: hold.jaw1,
                carry1: false,
                q2_cmd: hold.q2,
                jaw2_m: hold.jaw2,
                carry2: false,
            },
            false,
        )?;
        Ok(())
    }

    fn hold_here(&self, engine: &TwoArmEngine) -> HoldTarget {
        hold_at(&engine.measure())
    }

    fn ended_sample(
        &self,
        engine: &TwoArmEngine,
        active: &DenseActive<Running>,
        step: usize,
        outcome: Outcome,
    ) -> Sample {
        let m = engine.measure();
        let report = Report {
            outcome,
            measurements: self.build_measurements(active, &m),
        };
        self.sample_from(
            Some(active),
            StationStatus::Prepared,
            step,
            &m,
            Some(report),
        )
    }

    fn observe_sample(
        &self,
        engine: &TwoArmEngine,
        active: Option<&DenseActive<Running>>,
        status: StationStatus,
        step: usize,
    ) -> Sample {
        self.sample_from(active, status, step, &engine.measure(), None)
    }
}
