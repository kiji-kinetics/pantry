//! Persistent multi-body loose-tin payload limits cell (Plan 42B M3).
//!
//! Runs the production MBCO-4ME spanner-oven table-to-oven trajectory across
//! FR10, UR5e, and FANUC CRX-10iA/L while carrying 8 independent free-joint
//! pastry tins (`financier` boxes or `tall-mould` cylinders, 125 g each = 1.0 kg)
//! at configurable deck friction `mu` and speed scale (`1.0x–4.0x`) to measure
//! real sliding, perimeter-rim impact, and tipping limits in 500 Hz MuJoCo 4.0.0.
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};

use crate::artifact::ExecutionIdentity;
use crate::assets::{Assets, Setup};
use crate::checkpoint::Kind;
use crate::native::transfer::{SPANNER_CLOSED_JAW_M, SPANNER_OPEN_JAW_M};
use crate::native::{LooseTinControl, LooseTinEngine, LooseTinMeasurement, TIN_COUNT, TinRegime};
use crate::robot::Robot;
use crate::station_reply::{
    self, DenseActive, DenseReply, DenseStationCore, DenseStationSpec, DenseStepResult,
    DualGlbDefinition, Event, ExecutionFailure, MeasuredOutcome, MeasuredReport, StationStatus,
    quintic_point, round_n,
};

const TIMESTEP: f64 = 0.002;
const SAMPLE_STRIDE: usize = 25;
const SETTLE_STEPS: usize = 100;
const FIXTURE_ID: &str = "persistent-loose-tin/1";
const RECORDING_KIND: &str = "loose-tin-physics-recording";
const SPANNER_GRASP_OFFSET: [f64; 3] = [0.0, -0.005, 0.011];

const SPEC: DenseStationSpec = DenseStationSpec::new(
    "loose-tin",
    "Loose-tin",
    RECORDING_KIND,
    Kind::LooseTinCellCheckpoint,
    SAMPLE_STRIDE,
    &[
        "settle-tins",
        "grasp-tray",
        "carry-to-oven",
        "place-and-audit",
    ],
);

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct LooseTinStation {
    pub regime: TinRegime,
    pub tin_friction: f64,
    pub speed_scale: f64,
}

pub type Definition = DualGlbDefinition<LooseTinStation>;

pub fn define(
    assets: &Assets,
    run_id: String,
    cell_id: String,
    robot: Robot,
    station: LooseTinStation,
) -> Result<Definition> {
    let (_, setup_path, model_hash) = assets.loose_tin(
        &robot,
        station.regime,
        station.tin_friction,
        station.speed_scale,
    )?;
    let setup: Setup = crate::artifact::read_json(&setup_path)?;
    let oven_glb_sha256 = match setup.fixture {
        crate::assets::Fixture::MaruzenOven { glb_sha256, .. }
        | crate::assets::Fixture::OvenAndRack { glb_sha256, .. } => glb_sha256,
        crate::assets::Fixture::Rack => anyhow::bail!("Spanner setup missing oven visual"),
    };
    let robot_glb_sha256 = assets.robot_glb_sha256(&robot)?.to_owned();
    let definition = Definition {
        schema_version: 1,
        fixture: FIXTURE_ID.to_owned(),
        run_id,
        cell_id,
        robot,
        station,
        timestep: TIMESTEP,
        model_hash,
        robot_glb_sha256,
        oven_glb_sha256,
        execution: ExecutionIdentity::current(),
    };
    validate_definition(&definition, assets)?;
    Ok(definition)
}

fn validate_definition(def: &Definition, assets: &Assets) -> Result<()> {
    ensure!(
        def.station.tin_friction.is_finite()
            && (0.10..=0.60).contains(&def.station.tin_friction)
            && def.station.speed_scale.is_finite()
            && (1.0..=4.0).contains(&def.station.speed_scale),
        "Unsupported loose-tin friction or speed range"
    );
    let (_, _, expected_hash) = assets.loose_tin(
        &def.robot,
        def.station.regime,
        def.station.tin_friction,
        def.station.speed_scale,
    )?;
    def.check(FIXTURE_ID, &expected_hash, "Loose-tin")
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Measurements {
    pub robot: Robot,
    pub regime: TinRegime,
    pub tin_friction: f64,
    pub speed_scale: f64,
    pub tray_placed_err_mm: f64,
    pub max_tray_accel_mps2: f64,
    pub max_tray_tilt_deg: f64,
    pub max_tin_slip_mm: f64,
    pub final_max_slip_mm: f64,
    pub max_tin_tilt_deg: f64,
    pub rim_impact_steps: usize,
    pub tipped_count: usize,
    pub ejected_count: usize,
    pub safe_carry: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Failure {
    TinSlipOrTip,
    TrayMisplaced,
    /// The controller could not complete a step.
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
    pub phase: String,
    pub elapsed_s: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    pub step: usize,
    pub joints: [f64; 6],
    pub clamp_m: f64,
    pub tool: [f64; 7],
    pub jaw: [f64; 7],
    pub tray: [f64; 7],
    pub tins: [[f64; 7]; TIN_COUNT],
    pub max_tin_slip_mm: f64,
    pub final_max_slip_mm: f64,
    pub max_tin_tilt_deg: f64,
    pub max_tray_tilt_deg: f64,
    pub max_tray_accel_mps2: f64,
    pub rim_impact_steps: usize,
    pub tipped_count: usize,
    pub ejected_count: usize,
    pub tray_placed_err_mm: f64,
    pub safe_carry: bool,
    pub control: ControlSample,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub report: Option<Report>,
}

pub type Reply = DenseReply<Sample, Outcome>;

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Task {
    LooseTinCarry,
}

pub type Command = station_reply::Command<Definition, Task>;

#[derive(Clone, Debug)]
struct PhaseLeg {
    label: &'static str,
    target_xyz: [f64; 3],
    duration_s: f64,
    closed: bool,
    carrying: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Running {
    settle_done: bool,
    leg_idx: usize,
    step_in_leg: usize,
    prev_phase: Option<usize>,
    q_cmd: [f64; 6],
    p_start: [f64; 3],
    jaw_start: f64,
    jaw_cmd: f64,
    tin_local_0: [[f64; 3]; TIN_COUNT],
    vel_ring: Vec<[f64; 2]>,
    max_slip_mm: f64,
    last_step_slip_mm: f64,
    max_tin_tilt_deg: f64,
    max_tray_tilt_deg: f64,
    max_tray_accel_mps2: f64,
    rim_impact_steps: usize,
    tipped_count: usize,
    ejected_count: usize,
    tray_err_mm: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct HoldTarget {
    q: [f64; 6],
    jaw: f64,
}

/// Holds the arm where it is.
fn hold_at(m: &LooseTinMeasurement) -> HoldTarget {
    HoldTarget {
        q: m.joints,
        jaw: m.clamp_m,
    }
}

fn tin_leg(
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
    }
}

fn build_spanner_load_legs(
    initial: [f64; 3],
    source_site: [f64; 3],
    dest_site: [f64; 3],
    speed_scale: f64,
) -> Vec<PhaseLeg> {
    let source_grasp = [source_site[0], source_site[1], source_site[2] + 0.011];
    let dest_grip = [
        dest_site[0] + SPANNER_GRASP_OFFSET[0],
        dest_site[1] + SPANNER_GRASP_OFFSET[1],
        dest_site[2] + SPANNER_GRASP_OFFSET[2],
    ];
    let slide_z = (dest_site[2] + 0.042).max(source_site[2] + 0.30);
    let mouth_out = [dest_grip[0], dest_grip[1] - 0.48, dest_grip[2] + 0.049];
    let seated = [dest_grip[0], dest_grip[1], dest_grip[2] + 0.004];
    let clear_rear = [seated[0], seated[1] + 0.004, seated[2]];
    let lift_clear = [clear_rear[0], clear_rear[1], dest_grip[2] + 0.049];

    let s = speed_scale.max(1.0);
    let scaled = |d: f64| (d / s).max(0.15);
    let pinch = |d: f64| (d / s.sqrt()).max(0.5);

    vec![
        tin_leg("settle", initial, 0.4, false, false),
        tin_leg(
            "approach",
            [source_site[0], source_site[1], source_site[2] + 0.16],
            scaled(2.5),
            false,
            false,
        ),
        tin_leg("seat", source_grasp, scaled(2.5), false, false),
        tin_leg("grasp", source_grasp, pinch(1.0), true, false),
        tin_leg("hold_grasp", source_grasp, pinch(0.5), true, false),
        tin_leg(
            "lift",
            [source_grasp[0], source_grasp[1], slide_z],
            scaled(2.5),
            true,
            true,
        ),
        tin_leg("transfer", [0.04, -0.48, slide_z], scaled(2.5), true, true),
        tin_leg(
            "align_oven",
            [dest_grip[0], dest_grip[1] - 0.48, slide_z],
            scaled(2.5),
            true,
            true,
        ),
        tin_leg(
            "insert_oven",
            [dest_grip[0], dest_grip[1], slide_z],
            scaled(3.0),
            true,
            true,
        ),
        tin_leg("place", seated, scaled(1.5), true, true),
        tin_leg("release", seated, pinch(1.0), false, false),
        tin_leg("clear_rear", clear_rear, scaled(0.8), false, false),
        tin_leg("lift_clear", lift_clear, scaled(1.2), false, false),
        tin_leg("clear_oven_front", mouth_out, scaled(2.5), false, false),
        tin_leg("settled", mouth_out, 0.6, false, false),
    ]
}

pub struct LooseTinCore {
    definition: Definition,
    legs: Vec<PhaseLeg>,
}

impl LooseTinCore {
    fn open_engine(
        assets: &Assets,
        definition: &Definition,
    ) -> Result<(LooseTinEngine, Vec<PhaseLeg>)> {
        validate_definition(definition, assets)?;
        let (xml_path, setup_path, _) = assets.loose_tin(
            &definition.robot,
            definition.station.regime,
            definition.station.tin_friction,
            definition.station.speed_scale,
        )?;
        let setup: Setup = crate::artifact::read_json(&setup_path)?;
        let robot_spec = assets.robot_spec(&definition.robot)?;
        let mut engine = LooseTinEngine::load(
            &xml_path,
            &setup,
            robot_spec,
            definition.station.regime,
            definition.station.tin_friction,
        )?;
        ensure!(
            (engine.core.timestep() - TIMESTEP).abs() < 1e-12,
            "Loose-tin model requires a 2 ms timestep"
        );
        let initial_p = engine.fk(engine.home_q());
        let legs = build_spanner_load_legs(
            initial_p,
            engine.source_pos(),
            engine.oven_pos(),
            definition.station.speed_scale,
        );
        Ok((engine, legs))
    }

    fn measurements_from(&self, r: &Running) -> Box<Measurements> {
        let safe_carry = r.tray_err_mm < 25.0
            && r.max_slip_mm < 5.0
            && r.tipped_count == 0
            && r.ejected_count == 0;
        Box::new(Measurements {
            robot: self.definition.robot.clone(),
            regime: self.definition.station.regime,
            tin_friction: self.definition.station.tin_friction,
            speed_scale: self.definition.station.speed_scale,
            tray_placed_err_mm: round_n(r.tray_err_mm, 100.0),
            max_tray_accel_mps2: round_n(r.max_tray_accel_mps2, 100.0),
            max_tray_tilt_deg: round_n(r.max_tray_tilt_deg, 100.0),
            max_tin_slip_mm: round_n(r.max_slip_mm, 100.0),
            final_max_slip_mm: round_n(r.last_step_slip_mm, 100.0),
            max_tin_tilt_deg: round_n(r.max_tin_tilt_deg, 100.0),
            rim_impact_steps: r.rim_impact_steps,
            tipped_count: r.tipped_count,
            ejected_count: r.ejected_count,
            safe_carry,
        })
    }

    fn sample_from(
        &self,
        active: Option<&DenseActive<Running>>,
        status: StationStatus,
        step: usize,
        m: &LooseTinMeasurement,
        report: Option<Report>,
    ) -> Sample {
        let (
            phase,
            elapsed_s,
            max_slip,
            final_slip,
            max_tin_tilt,
            max_tray_tilt,
            max_accel,
            rim_hits,
            tipped,
            ejected,
            tray_err,
            safe,
        ) = match active {
            Some(a) => {
                let r = &a.state;
                (
                    if !r.settle_done {
                        "settle_tins"
                    } else if r.leg_idx >= self.legs.len() {
                        "done"
                    } else {
                        self.legs[r.leg_idx].label
                    },
                    Some(a.elapsed as f64 * TIMESTEP),
                    round_n(r.max_slip_mm, 100.0),
                    round_n(r.last_step_slip_mm, 100.0),
                    round_n(r.max_tin_tilt_deg, 100.0),
                    round_n(r.max_tray_tilt_deg, 100.0),
                    round_n(r.max_tray_accel_mps2, 100.0),
                    r.rim_impact_steps,
                    r.tipped_count,
                    r.ejected_count,
                    round_n(r.tray_err_mm, 100.0),
                    r.max_slip_mm < 5.0 && r.tipped_count == 0 && r.ejected_count == 0,
                )
            }
            None => (
                status.label(),
                None,
                0.0,
                0.0,
                0.0,
                0.0,
                0.0,
                0,
                0,
                0,
                0.0,
                true,
            ),
        };
        Sample {
            step,
            joints: m.joints,
            clamp_m: m.clamp_m,
            tool: m.tool,
            jaw: m.jaw,
            tray: m.tray,
            tins: m.tins,
            max_tin_slip_mm: max_slip,
            final_max_slip_mm: final_slip,
            max_tin_tilt_deg: max_tin_tilt,
            max_tray_tilt_deg: max_tray_tilt,
            max_tray_accel_mps2: max_accel,
            rim_impact_steps: rim_hits,
            tipped_count: tipped,
            ejected_count: ejected,
            tray_placed_err_mm: tray_err,
            safe_carry: safe,
            control: ControlSample {
                phase: phase.to_owned(),
                elapsed_s,
            },
            report,
        }
    }
}

impl DenseStationCore for LooseTinCore {
    type Station = LooseTinStation;
    type Task = Task;
    type Hold = HoldTarget;
    type Running = Running;
    type Outcome = Outcome;
    type Sample = Sample;
    type Engine = LooseTinEngine;

    const SPEC: DenseStationSpec = SPEC;

    fn open(
        assets: &Assets,
        definition: &Definition,
        restored_state: Option<&[f64]>,
    ) -> Result<(Self, LooseTinEngine, HoldTarget)> {
        let (mut engine, legs) = Self::open_engine(assets, definition)?;
        if let Some(state) = restored_state {
            engine.core.restore(state, "loose-tin ")?;
        }
        let hold = HoldTarget {
            q: engine.home_q(),
            jaw: SPANNER_OPEN_JAW_M,
        };
        Ok((
            Self {
                definition: definition.clone(),
                legs,
            },
            engine,
            hold,
        ))
    }

    fn begin_attempt(&mut self, engine: &mut LooseTinEngine, _task: Task) -> Result<Running> {
        engine.reset_initial();
        let home_q = engine.home_q();
        let p_start = engine.fk(home_q);
        let tin_local_0 = engine.tin_locals();
        Ok(Running {
            settle_done: false,
            leg_idx: 0,
            step_in_leg: 0,
            prev_phase: None,
            q_cmd: home_q,
            p_start,
            jaw_start: SPANNER_OPEN_JAW_M,
            jaw_cmd: SPANNER_OPEN_JAW_M,
            tin_local_0,
            vel_ring: Vec::with_capacity(12),
            max_slip_mm: 0.0,
            last_step_slip_mm: 0.0,
            max_tin_tilt_deg: 0.0,
            max_tray_tilt_deg: 0.0,
            max_tray_accel_mps2: 0.0,
            rim_impact_steps: 0,
            tipped_count: 0,
            ejected_count: 0,
            tray_err_mm: 0.0,
        })
    }

    fn step_active(
        &mut self,
        engine: &mut LooseTinEngine,
        active: &mut DenseActive<Running>,
        hold: &mut HoldTarget,
        next_step: usize,
        events: &mut Vec<Event>,
    ) -> DenseStepResult<Sample, Outcome> {
        let r = &mut active.state;
        if !r.settle_done {
            let _ = engine.step_with_control(
                LooseTinControl {
                    q_cmd: r.q_cmd,
                    jaw_m: SPANNER_OPEN_JAW_M,
                    carrying: false,
                },
                &r.tin_local_0,
            )?;
            active.elapsed += 1;
            if active.elapsed >= SETTLE_STEPS {
                r.settle_done = true;
                r.tin_local_0 = engine.tin_locals();
            }
            let m = engine.measure();
            let sample =
                self.sample_from(Some(active), StationStatus::Prepared, next_step, &m, None);
            return Ok((sample, None, Some(engine.contact_pairs()?)));
        }

        let current = &self.legs[r.leg_idx];
        let total_steps = ((current.duration_s / TIMESTEP).round() as usize).max(1);
        let (target_p, blend) =
            quintic_point(r.p_start, current.target_xyz, r.step_in_leg, total_steps);
        let target_jaw = if current.closed {
            SPANNER_CLOSED_JAW_M
        } else {
            SPANNER_OPEN_JAW_M
        };
        r.jaw_cmd = r.jaw_start + blend * (target_jaw - r.jaw_start);
        r.q_cmd = engine.solve_ik(target_p, r.q_cmd)?;
        let carrying = current.carrying;

        let stats = engine.step_with_control(
            LooseTinControl {
                q_cmd: r.q_cmd,
                jaw_m: r.jaw_cmd,
                carrying,
            },
            &r.tin_local_0,
        )?;
        active.elapsed += 1;
        if r.prev_phase != Some(r.leg_idx) {
            events.push(Event::Phase {
                step: active.elapsed,
                label: current.label.to_owned(),
            });
            r.prev_phase = Some(r.leg_idx);
        }

        r.vel_ring.push(stats.tray_vel_xy);
        if r.vel_ring.len() > 11 {
            r.vel_ring.remove(0);
        }
        if carrying && r.vel_ring.len() == 11 {
            let v0 = r.vel_ring[0];
            let v1 = r.vel_ring[10];
            let accel = ((v1[0] - v0[0]).hypot(v1[1] - v0[1])) / (10.0 * TIMESTEP);
            r.max_tray_accel_mps2 = r.max_tray_accel_mps2.max(accel);
        }
        r.max_tray_tilt_deg = r.max_tray_tilt_deg.max(stats.tray_tilt_deg);
        r.max_slip_mm = r.max_slip_mm.max(stats.step_max_slip_mm);
        r.last_step_slip_mm = stats.step_max_slip_mm;
        r.max_tin_tilt_deg = r.max_tin_tilt_deg.max(stats.step_max_tin_tilt_deg);
        if stats.hit_rim {
            r.rim_impact_steps += 1;
        }
        r.tipped_count = stats.tipped_count;
        r.ejected_count = stats.ejected_count;
        r.tray_err_mm = stats.tray_err_mm;

        r.step_in_leg += 1;
        if r.step_in_leg >= total_steps {
            r.p_start = current.target_xyz;
            r.jaw_start = target_jaw;
            r.leg_idx += 1;
            r.step_in_leg = 0;
        }

        let finished = r.leg_idx >= self.legs.len();
        let meas = finished.then(|| self.measurements_from(r));
        let m = engine.measure();

        let terminal = meas.map(|meas| {
            let out = if meas.safe_carry {
                Outcome::Completed {
                    measurements: meas.clone(),
                }
            } else if meas.tray_placed_err_mm >= 25.0 {
                Outcome::Failed {
                    reason: Failure::TrayMisplaced,
                    disposition: "unknown",
                }
            } else {
                Outcome::Failed {
                    reason: Failure::TinSlipOrTip,
                    disposition: "destination",
                }
            };
            (out, meas)
        });
        let (outcome, report) =
            station_reply::end_measured(terminal, next_step, events, hold, hold_at(&m));
        let sample = self.sample_from(Some(active), StationStatus::Prepared, next_step, &m, report);
        Ok((sample, outcome, Some(engine.contact_pairs()?)))
    }

    fn step_hold(&mut self, engine: &mut LooseTinEngine, hold: &HoldTarget) -> Result<()> {
        let zero = [[0.0; 3]; TIN_COUNT];
        engine.step_with_control(
            LooseTinControl {
                q_cmd: hold.q,
                jaw_m: hold.jaw,
                carrying: false,
            },
            &zero,
        )?;
        Ok(())
    }

    fn hold_here(&self, engine: &LooseTinEngine) -> HoldTarget {
        hold_at(&engine.measure())
    }

    fn ended_sample(
        &self,
        engine: &LooseTinEngine,
        active: &DenseActive<Running>,
        step: usize,
        outcome: Outcome,
    ) -> Sample {
        let report = Report {
            outcome,
            measurements: self.measurements_from(&active.state),
        };
        let m = engine.measure();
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
        engine: &LooseTinEngine,
        active: Option<&DenseActive<Running>>,
        status: StationStatus,
        step: usize,
    ) -> Sample {
        self.sample_from(active, status, step, &engine.measure(), None)
    }
}
