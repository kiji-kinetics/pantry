use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

use crate::{
    artifact::*,
    intent::{self, Intent, Site, Work},
    limits::{Margins, Measured, Overspeed},
    native::{Contact, Engine, Point},
    planner::{self, Planner},
};

pub(crate) const GRASP_OFFSET: [f64; 3] = [-0.25, 0., -0.001];
// Overhead rim spanner gripper: tray center sits +5 mm along tool +X (+Y world)
// and -11 mm in Z relative to `cell_grasp` when clamped against the rear blade.
const SPANNER_GRASP_OFFSET: [f64; 3] = [0., -0.005, 0.011];
// Bounded proportional correction; simulated tuning, pending physical calibration.
const OVEN_CENTERING_GAIN: f64 = 0.5;
const OVEN_CENTERING_LIMIT_M: f64 = 0.015;
const GRIP: [&str; 4] = [
    "clamp_fork_left",
    "clamp_fork_right",
    "clamp_pad_left",
    "clamp_pad_right",
];
const SPANNER_GRIP: [&str; 2] = [
    "clamp_spanner_jaw_front_pad_col",
    "clamp_spanner_jaw_rear_pad_col",
];

fn grasp_offset(is_spanner: bool) -> Point {
    Point::from(if is_spanner {
        SPANNER_GRASP_OFFSET
    } else {
        GRASP_OFFSET
    })
}

fn grip_geoms(is_spanner: bool) -> &'static [&'static str] {
    if is_spanner { &SPANNER_GRIP } else { &GRIP }
}

fn task_supports(engine: &Engine, task: BakeryTask) -> [&str; 2] {
    match task {
        BakeryTask::Rack => ["rack_rail_left", "rack_rail_right"],
        BakeryTask::Oven => engine.oven_supports(),
        BakeryTask::Unload => ["table_top", "table_top"],
    }
}

fn task_source_supports(engine: &Engine, task: BakeryTask) -> [&str; 2] {
    match task {
        BakeryTask::Rack | BakeryTask::Oven => ["table_top", "table_top"],
        BakeryTask::Unload => engine.oven_supports(),
    }
}

/// What an operation moves, with the points and the supports that its
/// checks read. A baked cell derives them from its task; a composed
/// workcell derives them from the two sites of its transfer.
#[derive(Clone)]
struct Job {
    /// The task whose controller rules the operation follows.
    task: BakeryTask,
    /// Where the carrier comes to rest.
    destination: Point,
    supports: [String; 2],
    source_supports: [String; 2],
    /// The geometry that may touch the carrier, besides the table, the
    /// rails of the rack and the grip.
    allowed: Vec<String>,
    pickup_height: f64,
    /// For a retrieval: the lateral position of the carrier in the oven.
    oven_lateral: f64,
    /// The angle at which the door of a door operation rests. Such an
    /// operation moves no carrier.
    door_only: Option<f64>,
    /// The operation's time limit, in seconds.
    seconds: f64,
}

impl Job {
    fn of_task(engine: &Engine, task: BakeryTask, recovery: bool) -> Result<Self> {
        let owned = |names: [&str; 2]| names.map(str::to_owned);
        let lateral = if engine.is_spanner() { 0 } else { 1 };
        Ok(Self {
            task,
            destination: engine.task_destination_point(task)?,
            supports: owned(task_supports(engine, task)),
            source_supports: owned(task_source_supports(engine, task)),
            allowed: engine
                .oven_supports()
                .into_iter()
                .chain(engine.oven_guides())
                .map(str::to_owned)
                .collect(),
            pickup_height: pickup_height(engine, task)?,
            oven_lateral: if task == BakeryTask::Unload {
                engine.oven_slot_point()?[lateral]
            } else {
                0.
            },
            door_only: None,
            seconds: if recovery { 313. } else { 60. },
        })
    }

    /// The job of a composed workcell's intents: a transfer of the carrier
    /// at `tray` between two sites, or door moves alone.
    fn of_intents(engine: &Engine, intents: &[Intent], tray: Point) -> Result<Self> {
        let Work::Transfer { doors, transfer } = intent::work(intents)? else {
            anyhow::bail!("A transfer workcell does not pour a schedule");
        };
        let Some((from, _, to)) = transfer else {
            let rest = Site::Table;
            return Ok(Self {
                task: BakeryTask::Rack,
                destination: intent::site_point(engine, rest)?,
                supports: rest.supports(),
                source_supports: rest.supports(),
                allowed: Vec::new(),
                pickup_height: 0.,
                oven_lateral: 0.,
                door_only: doors.last().copied(),
                seconds: 120.,
            });
        };
        let (supports, source_supports) = (to.supports(), from.supports());
        Ok(Self {
            task: intent::task_of(from, to),
            destination: intent::site_point(engine, to)?,
            allowed: supports.iter().chain(&source_supports).cloned().collect(),
            supports,
            source_supports,
            pickup_height: tray.z + if from.is_oven() { 0.005 } else { 0.03 },
            oven_lateral: tray.y,
            door_only: None,
            seconds: 180.,
        })
    }

    fn supports(&self) -> [&str; 2] {
        [self.supports[0].as_str(), self.supports[1].as_str()]
    }

    fn source_supports(&self) -> [&str; 2] {
        [
            self.source_supports[0].as_str(),
            self.source_supports[1].as_str(),
        ]
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Start {
    Prepared,
    Returned {
        angles: [f64; 6],
        previous_target: [f64; 3],
        tray: [f64; 7],
    },
    Loaded {
        angles: [f64; 6],
        previous_target: [f64; 3],
        tray: [f64; 7],
    },
    /// A persistent cell's arm waits at its ready pose.
    Ready {
        angles: [f64; 6],
        previous_target: [f64; 3],
    },
    /// A persistent cell's arm stayed where its last operation retracted to.
    /// The plan begins with the motion back to the source.
    Retreated {
        angles: [f64; 6],
        previous_target: [f64; 3],
    },
    Recovery {
        angles: [f64; 6],
        previous_target: [f64; 3],
        handling_steps: usize,
    },
    /// An operation of a composed workcell: the intents that TypeScript
    /// gave, from where the arm is. `retreated` says that the arm stayed
    /// where its last operation left it.
    Intents {
        angles: [f64; 6],
        previous_target: [f64; 3],
        retreated: bool,
        /// The centre of the handled carrier at the dispatch.
        tray: [f64; 3],
        intents: Vec<Intent>,
    },
}

pub fn validate_loading(
    engine: &Engine,
    progress: &Progress,
    samples: &[Sample],
    events: &[Event],
    outcome: &Outcome,
) -> Result<()> {
    let phases = phases(engine, BakeryTask::Oven)?;
    validate_completed(
        engine,
        progress,
        samples,
        events,
        outcome,
        &phases,
        BakeryTask::Oven,
        0.,
    )
}

pub fn validate_returned(
    engine: &Engine,
    loaded: &Engine,
    previous_target: [f64; 3],
    result: &Artifact,
) -> Result<()> {
    let Artifact::BakeryNativeResult {
        progress,
        samples,
        events,
        outcome,
        ..
    } = result
    else {
        anyhow::bail!("Pending retrieval cannot hand off");
    };
    ensure!(
        samples.first() == Some(&loaded.sample(0)),
        "Retrieval must start from the loading boundary"
    );
    let phases = unloading_phases(loaded, previous_target, loaded.sample(0).tray)?;
    validate_completed(
        engine,
        progress,
        samples,
        events,
        outcome,
        &phases,
        BakeryTask::Unload,
        loaded.time(),
    )
}

#[allow(clippy::too_many_arguments)]
fn validate_completed(
    engine: &Engine,
    progress: &Progress,
    samples: &[Sample],
    events: &[Event],
    outcome: &Outcome,
    phases: &[Phase],
    task: BakeryTask,
    origin_time: f64,
) -> Result<()> {
    let step: usize = phases
        .iter()
        .map(|phase| (phase.seconds / engine.timestep()).round() as usize)
        .sum();
    ensure!(
        progress.next_phase == phases.len()
            && progress.step == step
            && (engine.time() - origin_time - step as f64 * engine.timestep()).abs() < 1e-8,
        "Handoff must be completed operation state"
    );
    ensure!(
        progress.pickup
            && !progress.grip_disabled
            && progress.lost_steps == 0
            && engine.jaw_opening() > engine.open_jaw_m() - 0.005,
        "Handoff requires released tray and open tool"
    );
    ensure!(
        progress.previous_target == <[f64; 3]>::from(phases.last().unwrap().position),
        "Handoff target differs from final retreat"
    );
    for (angle, (lower, upper)) in progress.angles.iter().zip(engine.limits()) {
        ensure!(
            angle.is_finite() && angle >= lower && angle <= upper,
            "Invalid handoff servo target"
        );
    }
    ensure!(
        samples.last() == Some(&engine.sample(step)),
        "Handoff final pose differs from recording"
    );
    let (supported, mut evidence) = placement(engine, task)?;
    evidence.settled_seconds = 1.;
    ensure!(
        supported
            && matches!(outcome, Outcome::Completed { step: done, evidence: found, .. }
                if *done == step && *found == evidence),
        "Handoff placement is unsupported"
    );
    ensure!(
        events.last() == Some(&Event::Placement { step }),
        "Handoff lacks placement event"
    );
    let mut expected_step = 0;
    let mut observed = events.iter().filter_map(phase_event);
    for phase in phases {
        ensure!(
            observed.next() == Some((expected_step, phase.kind.label())),
            "Handoff phase history differs from operation"
        );
        expected_step += (phase.seconds / engine.timestep()).round() as usize;
    }
    ensure!(
        observed.next().is_none()
            && events
                .iter()
                .filter(|event| matches!(event, Event::Pickup { .. }))
                .count()
                == 1,
        "Handoff requires one pickup and the complete phase history"
    );
    Ok(())
}

fn phase_event(event: &Event) -> Option<(usize, &str)> {
    match event {
        Event::Phase { step, label } => Some((*step, label)),
        _ => None,
    }
}

fn spanner_place_and_release(dest_grip: Point, place_seconds: f64) -> [Phase; 3] {
    let seated = dest_grip + Point::new(0., 0., 0.004);
    [
        Phase::new(PhaseKind::Place, seated, place_seconds, Grip::Carrying),
        Phase::new(PhaseKind::Release, seated, 1.0, Grip::Open),
        Phase::new(
            PhaseKind::ClearRear,
            seated + Point::new(0., 0.004, 0.),
            0.8,
            Grip::Open,
        ),
    ]
}

/// The jaw seats on the handle at `source_grasp`, closes and holds before
/// the lift.
fn spanner_seat_and_grasp(source_grasp: Point, seat_seconds: f64) -> [Phase; 3] {
    [
        Phase::new(PhaseKind::Seat, source_grasp, seat_seconds, Grip::Open),
        Phase::new(PhaseKind::Grasp, source_grasp, 1.0, Grip::Closed),
        Phase::new(PhaseKind::HoldGrasp, source_grasp, 0.5, Grip::Closed),
    ]
}

fn spanner_loading_phases_from(
    engine: &Engine,
    initial: Point,
    retreated: bool,
) -> Result<Vec<Phase>> {
    let source_site = engine.site("source_tray_center")?;
    let dest_site = engine.oven_slot_point()?;
    let source_grasp = source_site + Point::new(0., 0., 0.011);
    let dest_grip = dest_site + Point::from(SPANNER_GRASP_OFFSET);
    let carry_z = (dest_site.z + 0.042).max(source_site.z + 0.30);
    let (insert_z, lift_clear_z) = if engine.is_default_oven_shelf() {
        (carry_z, dest_grip.z + 0.049)
    } else if engine.oven_shelf() == 4 {
        (dest_site.z + 0.020, dest_grip.z + 0.026)
    } else {
        (dest_site.z + 0.042, dest_grip.z + 0.049)
    };
    let mouth_out = Point::new(dest_grip.x, dest_grip.y - 0.48, lift_clear_z);
    let mut phases = vec![Phase::new(PhaseKind::Settle, initial, 0.5, Grip::Open)];
    if retreated {
        phases.extend([
            Phase::new(
                PhaseKind::ReturnLift,
                Point::new(initial.x, initial.y, carry_z),
                1.5,
                Grip::Open,
            ),
            Phase::new(
                PhaseKind::ReturnTraverse,
                Point::new(source_site.x, source_site.y, carry_z),
                2.5,
                Grip::Open,
            ),
        ]);
    }
    phases.extend([Phase::new(
        PhaseKind::Approach,
        source_site + Point::new(0., 0., 0.16),
        2.5,
        Grip::Open,
    )]);
    phases.extend(spanner_seat_and_grasp(source_grasp, 2.5));
    phases.extend([
        Phase::new(
            PhaseKind::Lift,
            Point::new(source_grasp.x, source_grasp.y, carry_z),
            2.5,
            Grip::Carrying,
        ),
        Phase::new(
            PhaseKind::Transfer,
            Point::new(0.04, -0.48, carry_z),
            2.5,
            Grip::Carrying,
        ),
        Phase::new(
            PhaseKind::AlignOven,
            Point::new(dest_grip.x, dest_grip.y - 0.48, insert_z),
            2.5,
            Grip::Carrying,
        ),
        Phase::new(
            PhaseKind::InsertOven,
            Point::new(dest_grip.x, dest_grip.y, insert_z),
            3.0,
            Grip::Carrying,
        ),
    ]);
    phases.extend(spanner_place_and_release(dest_grip, 1.5));
    phases.extend([
        Phase::new(
            PhaseKind::LiftClear,
            Point::new(dest_grip.x, dest_grip.y + 0.004, lift_clear_z),
            1.2,
            Grip::Open,
        ),
        Phase::new(PhaseKind::ClearOvenFront, mouth_out, 2.5, Grip::Open),
        Phase::new(PhaseKind::Settled, mouth_out, 2.0, Grip::Open),
    ]);
    Ok(phases)
}

fn spanner_racking_phases(
    engine: &Engine,
    source_site: Point,
    initial: Point,
) -> Result<Vec<Phase>> {
    let dest_site = engine.site(BakeryTask::Rack.destination())?;
    let source_grasp = source_site + Point::new(0., 0., 0.011);
    let dest_grip = dest_site + Point::from(SPANNER_GRASP_OFFSET);
    let clear_z = source_site.z.max(dest_site.z) + 0.16;
    let retract = dest_grip + Point::new(0., 0.004, 0.16);
    let mut phases = vec![
        Phase::new(PhaseKind::Settle, initial, 0.5, Grip::Open),
        Phase::new(
            PhaseKind::Approach,
            source_site + Point::new(0., 0., 0.16),
            1.0,
            Grip::Open,
        ),
    ];
    phases.extend(spanner_seat_and_grasp(source_grasp, 2.0));
    phases.extend([
        Phase::new(
            PhaseKind::Lift,
            Point::new(source_grasp.x, source_grasp.y, clear_z),
            2.0,
            Grip::Carrying,
        ),
        Phase::new(
            PhaseKind::Transfer,
            Point::new(dest_grip.x, dest_grip.y, clear_z),
            3.0,
            Grip::Carrying,
        ),
    ]);
    phases.extend(spanner_place_and_release(dest_grip, 2.0));
    phases.extend([
        Phase::new(PhaseKind::Retract, retract, 2.0, Grip::Open),
        Phase::new(PhaseKind::Settled, retract, 2.0, Grip::Open),
    ]);
    Ok(phases)
}

fn spanner_unloading_phases(
    engine: &Engine,
    previous_target: [f64; 3],
    tray: [f64; 7],
) -> Result<Vec<Phase>> {
    let tray_pos = Point::from_column_slice(&tray[..3]);
    let dest_site = engine.site("source_tray_center")?;
    let dest_grip = dest_site + Point::from(SPANNER_GRASP_OFFSET);
    let source_grasp = tray_pos + Point::new(0., 0., 0.011);
    let (enter_z, slide_z) = if !engine.is_default_oven_shelf() && engine.oven_shelf() == 4 {
        (tray_pos.z + 0.036, tray_pos.z + 0.020)
    } else {
        (tray_pos.z + 0.060, tray_pos.z + 0.042)
    };
    let retract = dest_grip + Point::new(0., 0.004, 0.16);
    let mut phases = vec![
        Phase::new(
            PhaseKind::Settle,
            Point::from(previous_target),
            0.5,
            Grip::Open,
        ),
        Phase::new(
            PhaseKind::AlignOven,
            Point::new(tray_pos.x, tray_pos.y - 0.48, enter_z),
            1.0,
            Grip::Open,
        ),
        Phase::new(
            PhaseKind::EnterOven,
            Point::new(tray_pos.x, tray_pos.y, enter_z),
            2.5,
            Grip::Open,
        ),
    ];
    phases.extend(spanner_seat_and_grasp(source_grasp, 1.5));
    phases.extend([
        Phase::new(
            PhaseKind::Lift,
            Point::new(tray_pos.x, tray_pos.y, slide_z),
            1.5,
            Grip::Carrying,
        ),
        Phase::new(
            PhaseKind::ExtractOven,
            Point::new(tray_pos.x, tray_pos.y - 0.48, slide_z),
            3.0,
            Grip::Carrying,
        ),
        Phase::new(
            PhaseKind::ClearOvenFront,
            Point::new(0.04, -0.48, slide_z),
            2.5,
            Grip::Carrying,
        ),
        Phase::new(
            PhaseKind::Transfer,
            Point::new(dest_grip.x, dest_grip.y, slide_z),
            3.0,
            Grip::Carrying,
        ),
    ]);
    phases.extend(spanner_place_and_release(dest_grip, 3.0));
    phases.extend([
        Phase::new(PhaseKind::Retract, retract, 2.0, Grip::Open),
        Phase::new(PhaseKind::Settled, retract, 2.0, Grip::Open),
    ]);
    Ok(phases)
}

fn unloading_phases(
    engine: &Engine,
    previous_target: [f64; 3],
    tray: [f64; 7],
) -> Result<Vec<Phase>> {
    if engine.is_spanner() {
        return spanner_unloading_phases(engine, previous_target, tray);
    }
    let source = Point::from_column_slice(&tray[..3]) + Point::from(GRASP_OFFSET);
    let destination = engine.site("source_tray_center")? + Point::from(GRASP_OFFSET);
    let outside = Point::new(destination.x - 0.37, source.y, source.z);
    let clear_z = if engine.is_default_oven_shelf() {
        source.z + 0.50
    } else {
        (source.z + 0.50)
            .max(destination.z + 0.50)
            .min(destination.z + 0.55)
    };
    let retreat = destination + Point::new(-0.30, 0., -0.006);
    Ok(vec![
        Phase::new(
            PhaseKind::Settle,
            Point::from(previous_target),
            0.5,
            Grip::Open,
        ),
        Phase::new(
            PhaseKind::AlignOven,
            outside + Point::new(0., 0., -0.006),
            1.,
            Grip::Open,
        ),
        Phase::new(
            PhaseKind::InsertForks,
            source + Point::new(0., 0., -0.006),
            5.,
            Grip::Open,
        ),
        Phase::new(PhaseKind::Seat, source, 1.5, Grip::Open),
        Phase::new(PhaseKind::Grasp, source, 1., Grip::Closed),
        Phase::new(
            PhaseKind::Lift,
            source + Point::new(0., 0., 0.012),
            1.5,
            Grip::Carrying,
        ),
        Phase::new(
            PhaseKind::ExtractOven,
            outside + Point::new(0., 0., 0.012),
            5.,
            Grip::Carrying,
        ),
        Phase::new(
            PhaseKind::ClearOven,
            Point::new(outside.x, outside.y, clear_z),
            2.,
            Grip::Carrying,
        ),
        Phase::new(
            PhaseKind::ClearOvenFront,
            Point::new(destination.x - 0.25, source.y, clear_z),
            2.,
            Grip::Carrying,
        ),
        Phase::new(
            PhaseKind::Transfer,
            destination + Point::new(-0.25, 0., 0.50),
            7.,
            Grip::Carrying,
        ),
        Phase::new(
            PhaseKind::AlignTable,
            destination + Point::new(0., 0., 0.32),
            2.,
            Grip::Carrying,
        ),
        Phase::new(PhaseKind::Place, destination, 4., Grip::Carrying),
        Phase::new(PhaseKind::Release, destination, 1., Grip::Open),
        Phase::new(
            PhaseKind::ClearForks,
            destination + Point::new(0., 0., -0.006),
            1.5,
            Grip::Open,
        ),
        Phase::new(PhaseKind::Retract, retreat, 3., Grip::Open),
        Phase::new(PhaseKind::Settled, retreat, 2., Grip::Open),
    ])
}

/// The kind of a transfer phase (Refactor 18, step 11; F7). The control loop
/// selects a rule by the kind, so a renamed phase keeps its rule. The wire
/// label of a phase, in events and in the phase plan, is `label`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PhaseKind {
    AlignOven,
    AlignTable,
    Approach,
    ClearForks,
    ClearOven,
    ClearOvenFront,
    ClearRear,
    ClearSource,
    EnterOven,
    ExtractOven,
    Grasp,
    HoldGrasp,
    HumanHandling,
    Insert,
    InsertForks,
    InsertOven,
    Lift,
    LiftClear,
    /// A door operation: the door servo moves the door to its angle.
    OpenDoor,
    /// The door rests at its angle.
    DoorSettled,
    Place,
    RecoveryLift,
    RecoveryLower,
    RecoverySettled,
    RecoveryTraverse,
    Release,
    Retract,
    ReturnLift,
    ReturnTraverse,
    Seat,
    Settle,
    Settled,
    Transfer,
    /// A point of a searched path (`planner.rs`).
    Via,
}

/// Each kind, for the reading of a saved plan.
const PHASE_KINDS: [PhaseKind; 34] = [
    PhaseKind::AlignOven,
    PhaseKind::AlignTable,
    PhaseKind::Approach,
    PhaseKind::ClearForks,
    PhaseKind::ClearOven,
    PhaseKind::ClearOvenFront,
    PhaseKind::ClearRear,
    PhaseKind::ClearSource,
    PhaseKind::EnterOven,
    PhaseKind::ExtractOven,
    PhaseKind::Grasp,
    PhaseKind::HoldGrasp,
    PhaseKind::HumanHandling,
    PhaseKind::Insert,
    PhaseKind::InsertForks,
    PhaseKind::InsertOven,
    PhaseKind::Lift,
    PhaseKind::LiftClear,
    PhaseKind::OpenDoor,
    PhaseKind::DoorSettled,
    PhaseKind::Place,
    PhaseKind::RecoveryLift,
    PhaseKind::RecoveryLower,
    PhaseKind::RecoverySettled,
    PhaseKind::RecoveryTraverse,
    PhaseKind::Release,
    PhaseKind::Retract,
    PhaseKind::ReturnLift,
    PhaseKind::ReturnTraverse,
    PhaseKind::Seat,
    PhaseKind::Settle,
    PhaseKind::Settled,
    PhaseKind::Transfer,
    PhaseKind::Via,
];

impl PhaseKind {
    pub(crate) fn from_label(label: &str) -> Option<Self> {
        PHASE_KINDS.into_iter().find(|kind| kind.label() == label)
    }

    /// The arm holds its target in this phase: no inverse kinematics.
    const fn holds_arm(self) -> bool {
        matches!(
            self,
            Self::HumanHandling | Self::OpenDoor | Self::DoorSettled
        )
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::AlignOven => "align_oven",
            Self::AlignTable => "align_table",
            Self::Approach => "approach",
            Self::ClearForks => "clear_forks",
            Self::ClearOven => "clear_oven",
            Self::ClearOvenFront => "clear_oven_front",
            Self::ClearRear => "clear_rear",
            Self::ClearSource => "clear_source",
            Self::EnterOven => "enter_oven",
            Self::ExtractOven => "extract_oven",
            Self::Grasp => "grasp",
            Self::HoldGrasp => "hold_grasp",
            Self::HumanHandling => "human_handling",
            Self::Insert => "insert",
            Self::InsertForks => "insert_forks",
            Self::InsertOven => "insert_oven",
            Self::Lift => "lift",
            Self::LiftClear => "lift_clear",
            Self::OpenDoor => "open_door",
            Self::DoorSettled => "door_settled",
            Self::Place => "place",
            Self::RecoveryLift => "recovery_lift",
            Self::RecoveryLower => "recovery_lower",
            Self::RecoverySettled => "recovery_settled",
            Self::RecoveryTraverse => "recovery_traverse",
            Self::Release => "release",
            Self::Retract => "retract",
            Self::ReturnLift => "return_lift",
            Self::ReturnTraverse => "return_traverse",
            Self::Seat => "seat",
            Self::Settle => "settle",
            Self::Settled => "settled",
            Self::Transfer => "transfer",
            Self::Via => "via",
        }
    }
}

/// What the gripper does in a phase: open, closed on nothing it carries, or
/// closed on the load it carries.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Grip {
    Open,
    Closed,
    Carrying,
}

impl Grip {
    pub const fn closed(self) -> bool {
        !matches!(self, Self::Open)
    }

    pub const fn carrying(self) -> bool {
        matches!(self, Self::Carrying)
    }
}

/// What the planner of a composed workcell checks in a phase.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scan {
    /// A local move at a site: the forks slide below the carrier, so the
    /// probe leaves the carrier out.
    Local,
    /// A move of the empty tool: it stays clear of each carrier and
    /// keeps the margin to each box obstacle.
    Clear,
    /// A move with the carrier: the carrier is in the grasp, and it keeps
    /// the margin with the arm.
    Carried,
    /// The carrier comes down on its destination: it is in the grasp and
    /// touches only the supports of the site.
    Placed,
}

#[derive(Clone)]
pub struct Phase {
    pub(crate) kind: PhaseKind,
    pub(crate) position: Point,
    pub(crate) seconds: f64,
    pub(crate) grip: Grip,
    pub(crate) scan: Scan,
    /// The angles of the door at the start and at the end of a door phase.
    pub(crate) door: Option<[f64; 2]>,
}

impl Phase {
    pub(crate) fn new(kind: PhaseKind, position: Point, seconds: f64, grip: Grip) -> Self {
        Self {
            kind,
            position,
            seconds,
            grip,
            scan: Scan::Local,
            door: None,
        }
    }

    pub(crate) fn scan(mut self, scan: Scan) -> Self {
        self.scan = scan;
        self
    }

    /// A phase of the door servo: the arm holds `hold`.
    pub(crate) fn door(kind: PhaseKind, hold: Point, seconds: f64, door: [f64; 2]) -> Self {
        Self {
            door: Some(door),
            ..Self::new(kind, hold, seconds, Grip::Open)
        }
    }
}

pub fn phases(engine: &Engine, task: BakeryTask) -> Result<Vec<Phase>> {
    if engine.is_spanner() {
        return match task {
            BakeryTask::Oven => spanner_loading_phases_from(engine, engine.grasp_site(), false),
            BakeryTask::Rack => spanner_racking_phases(
                engine,
                engine.site("source_tray_center")?,
                engine.grasp_site(),
            ),
            BakeryTask::Unload => anyhow::bail!("Retrieval requires loaded state"),
        };
    }
    let source = engine.site("source_tray_center")? + Point::from(GRASP_OFFSET);
    let clearance = if task == BakeryTask::Oven { 0.50 } else { 0.32 };
    transfer_phases(engine, task, source, engine.grasp_site(), clearance, 0.30)
}

fn transfer_phases(
    engine: &Engine,
    task: BakeryTask,
    source: Point,
    initial: Point,
    clearance: f64,
    retreat_distance: f64,
) -> Result<Vec<Phase>> {
    let destination = engine.task_destination_point(task)? + Point::from(GRASP_OFFSET);
    let retreat = destination + Point::new(-retreat_distance, 0., -0.006);
    let mut phases = vec![
        Phase::new(PhaseKind::Settle, initial, 0.5, Grip::Open),
        Phase::new(
            PhaseKind::Approach,
            source + Point::new(-0.25, 0., -0.003),
            1.5,
            Grip::Open,
        ),
        Phase::new(
            PhaseKind::Insert,
            source + Point::new(0., 0., -0.003),
            3.,
            Grip::Open,
        ),
        Phase::new(PhaseKind::Seat, source, 1., Grip::Open),
        Phase::new(PhaseKind::Grasp, source, 1., Grip::Closed),
        Phase::new(
            PhaseKind::Lift,
            source + Point::new(0., 0., clearance),
            4.,
            Grip::Carrying,
        ),
    ];
    let retreat = if task == BakeryTask::Oven {
        let approach = Point::new(source.x - 0.37, destination.y, destination.z);
        let transfer_z = if engine.is_default_oven_shelf() {
            destination.z + clearance
        } else {
            (destination.z + clearance)
                .max(source.z + clearance)
                .min(source.z + clearance + 0.05)
        };
        phases.extend([
            Phase::new(
                PhaseKind::ClearSource,
                source + Point::new(-0.25, 0., clearance),
                2.,
                Grip::Carrying,
            ),
            Phase::new(
                PhaseKind::Transfer,
                Point::new(source.x - 0.25, destination.y, transfer_z),
                7.,
                Grip::Carrying,
            ),
            Phase::new(
                PhaseKind::ClearOvenFront,
                Point::new(approach.x, approach.y, transfer_z),
                2.,
                Grip::Carrying,
            ),
            Phase::new(
                PhaseKind::AlignOven,
                approach + Point::new(0., 0., 0.012),
                2.,
                Grip::Carrying,
            ),
            Phase::new(
                PhaseKind::InsertOven,
                destination + Point::new(0., 0., 0.012),
                5.,
                Grip::Carrying,
            ),
            Phase::new(PhaseKind::Place, destination, 1., Grip::Carrying),
        ]);
        approach + Point::new(0., 0., -0.006)
    } else {
        phases.extend([
            Phase::new(
                PhaseKind::Transfer,
                destination + Point::new(0., 0., clearance),
                7.,
                Grip::Carrying,
            ),
            Phase::new(PhaseKind::Place, destination, 4., Grip::Carrying),
        ]);
        retreat
    };
    phases.extend([
        Phase::new(PhaseKind::Release, destination, 1., Grip::Open),
        Phase::new(
            PhaseKind::ClearForks,
            destination + Point::new(0., 0., -0.006),
            1.5,
            Grip::Open,
        ),
        Phase::new(
            PhaseKind::Retract,
            retreat,
            if task == BakeryTask::Oven { 4. } else { 3. },
            Grip::Open,
        ),
        Phase::new(PhaseKind::Settled, retreat, 2., Grip::Open),
    ]);
    Ok(phases)
}

pub(crate) fn is_oven_door(name: &str) -> bool {
    name.starts_with("mbco_door_")
        || name.starts_with("mbco4_door_")
        || name.starts_with("mbco4_handle_")
}

/// `allowed` names the geometry that may touch the carrier, besides the
/// table, the rails of the rack and the grip.
fn check_contacts<Name: AsRef<str>>(
    contacts: &[Contact],
    inspect_tray: bool,
    allowed: &[Name],
) -> Result<(), Failure> {
    for contact in contacts {
        let tray_contact = contact.first_is_tray || contact.second_is_tray;
        if tray_contact && !inspect_tray {
            continue;
        }
        if contact.first == "destination_obstruction" || contact.second == "destination_obstruction"
        {
            return Err(Failure::DestinationBlocked);
        }
        if is_oven_door(contact.first) || is_oven_door(contact.second) {
            return Err(Failure::DoorObstructed);
        }
        if contact.involves_arm {
            return Err(Failure::Collision);
        }
        if (contact.first.starts_with("clamp_") || contact.second.starts_with("clamp_"))
            && !tray_contact
        {
            return Err(Failure::Collision);
        }
        if tray_contact {
            let other = if contact.first_is_tray {
                contact.second
            } else {
                contact.first
            };
            if other != "table_top"
                && !BakeryTask::Rack.supports().contains(&other)
                && !allowed.iter().any(|name| name.as_ref() == other)
                && !other.starts_with("clamp_")
            {
                return Err(Failure::Collision);
            }
        }
    }
    Ok(())
}

// Geometry in contact with the carrier, and the carrier's own. Support, grip
// and pickup are facts about the carrier: another body resting on the same
// fixture must not stand in for it.
fn touched<'a>(contacts: &[Contact<'a>]) -> BTreeSet<&'a str> {
    let mut result = BTreeSet::new();
    for contact in contacts {
        if !contact.first_is_tray && !contact.second_is_tray {
            continue;
        }
        result.insert(contact.first);
        result.insert(contact.second);
    }
    result
}

fn contains_all(touched: &BTreeSet<&str>, names: &[&str]) -> bool {
    names.iter().all(|name| touched.contains(name))
}

fn orientation_error(pose: &[f64; 7], is_spanner: bool) -> f64 {
    let dot = if is_spanner {
        pose[3].abs()
    } else {
        (pose[3] * std::f64::consts::FRAC_1_SQRT_2 - pose[6] * std::f64::consts::FRAC_1_SQRT_2)
            .abs()
    };
    2. * dot.clamp(0., 1.).acos()
}

/// Whether the carrier rests at the destination of `task`, with what the
/// engine measured.
pub fn placement(engine: &Engine, task: BakeryTask) -> Result<(bool, Evidence)> {
    let job = Job::of_task(engine, task, false)?;
    Ok(placement_with(
        engine,
        &touched(&engine.live_contacts()),
        &job,
    ))
}

/// Placement from the carrier contacts of a scan that the caller already made.
fn placement_with(engine: &Engine, contacts: &BTreeSet<&str>, job: &Job) -> (bool, Evidence) {
    let destination = job.destination;
    let is_spanner = engine.is_spanner();
    let sample = engine.sample(0);
    let speed = engine.tray_speed();
    let evidence = Evidence {
        position_error_m: (Point::from_column_slice(&sample.tray[..3]) - destination).norm(),
        orientation_error_rad: orientation_error(&sample.tray, is_spanner),
        linear_speed_mps: Point::from_column_slice(&speed[..3]).norm(),
        angular_speed_radps: Point::from_column_slice(&speed[3..]).norm(),
        settled_seconds: 0.,
    };
    let accepted = evidence.position_error_m < 0.01
        && evidence.orientation_error_rad < 5_f64.to_radians()
        && evidence.linear_speed_mps < 0.02
        && evidence.angular_speed_radps < 0.05
        && contains_all(contacts, &job.supports())
        && !contacts.iter().any(|name| name.starts_with("clamp_"));
    (accepted, evidence)
}

fn failure(engine: &Engine, reason: Failure, step: usize, job: &Job) -> Outcome {
    let is_spanner = engine.is_spanner();
    let scan = engine.live_contacts();
    let contacts = touched(&scan);
    eprintln!(
        "{}",
        serde_json::json!({"kind": "transfer-failure", "step": step, "reason": reason, "contacts": contacts, "tray": engine.sample(step).tray, "placement": placement_with(engine, &contacts, job).1})
    );
    let tray_disposition = if contains_all(&contacts, &job.source_supports()) {
        Disposition::Source
    } else if contains_all(&contacts, grip_geoms(is_spanner)) {
        Disposition::Gripped
    } else if contains_all(&contacts, &job.supports()) {
        Disposition::Destination
    } else {
        Disposition::Unknown
    };
    Outcome::Failed {
        step,
        reason,
        tray_disposition,
        margins: None,
    }
}

fn capture(engine: &Engine, step: usize, samples: &mut Vec<Sample>) {
    let sample = engine.sample(step);
    if samples.last().is_some_and(|last| last.step == step) {
        samples.pop();
    }
    samples.push(sample);
}

/// Follows the path from `seed` by inverse kinematics, 40 targets a phase.
/// With `checks`, each pose must also be clear of collisions and hold the
/// load. Without them, the walk asks only whether the arm reaches every
/// target from this seed.
fn walk(
    engine: &mut Engine,
    phases: &[Phase],
    seed: [f64; 6],
    limit: u64,
    checks: bool,
) -> Result<Result<[f64; 6], Failure>> {
    let Some(start) = engine.solve_ik(phases[0].position, seed) else {
        return Ok(Err(Failure::Unreachable));
    };
    let mut angles = start;
    let mut previous = phases[0].position;
    for phase in phases {
        for index in 0..40 {
            ensure!(
                engine.work() < limit,
                "Planning exceeded its solver-step budget"
            );
            let target = previous + (phase.position - previous) * (index as f64 / 39.);
            let Some(next) = engine.solve_ik(target, angles) else {
                return Ok(Err(Failure::Unreachable));
            };
            angles = next;
            if !checks {
                continue;
            }
            if let Err(reason) = check_contacts::<&str>(
                &engine.probe_contacts(&angles, phase.grip.closed()),
                false,
                &[],
            ) {
                return Ok(Err(reason));
            }
            if !engine.probe_supports_load(phase.grip.carrying()) {
                return Ok(Err(Failure::ActuatorLimit));
            }
        }
        previous = phase.position;
    }
    Ok(Ok(start))
}

fn choose_branch(
    engine: &mut Engine,
    phases: &[Phase],
    seed: [f64; 6],
    limit: u64,
) -> Result<Result<[f64; 6], Failure>> {
    walk(engine, phases, seed, limit, true)
}

/// The arm reaches every target of the path from `angles`. A start that
/// holds the arm's joints (a tray in the gripper) has no start pose to
/// choose, so only its reach is checked before the arm moves.
fn reach_from(
    engine: &mut Engine,
    phases: &[Phase],
    angles: [f64; 6],
    limit: u64,
) -> Result<Result<[f64; 6], Failure>> {
    Ok(walk(engine, phases, angles, limit, false)?.map(|_| angles))
}

/// The arm poses that a start pose is solved from, in the order of trial.
pub(crate) fn start_seeds(engine: &Engine) -> Vec<[f64; 6]> {
    let mut seeds = Vec::with_capacity(41);
    if engine.is_spanner() {
        seeds.push(engine.joints());
    }
    for shoulder in [-1.5, 1.5, 0.] {
        for yaw in [0., 2.5, -2.5] {
            for elbow in [-2., 2.] {
                for wrist in [-1.57, 1.57] {
                    seeds.push([yaw, shoulder, elbow, -1.5, wrist, -1.57]);
                }
            }
        }
    }
    // Include neutral wrist seeds so non-UR wrist layouts can enter either elbow branch.
    seeds.extend([
        engine.joints(),
        [0.; 6],
        [0., 1.5, 2., 0., -1., 0.],
        [0., 1.5, 2., 0., 1., 0.],
    ]);
    seeds
}

fn choose_start(
    engine: &mut Engine,
    phases: &[Phase],
    limit: u64,
) -> Result<Result<[f64; 6], Failure>> {
    let mut checked = Vec::new();
    for seed in start_seeds(engine) {
        match choose_branch(engine, phases, seed, limit)? {
            Ok(start) => return Ok(Ok(start)),
            Err(reason @ (Failure::DestinationBlocked | Failure::DoorObstructed)) => {
                return Ok(Err(reason));
            }
            Err(Failure::Unreachable) => {}
            Err(reason) => checked.push((seed, reason)),
        }
    }
    // A pose that fails a check names the cause only when the arm reaches the
    // whole path from that seed. Out of reach on every branch is "unreachable",
    // although a stretched arm also fails the load check on its way.
    let mut last = Failure::Unreachable;
    for (seed, reason) in checked {
        if walk(engine, phases, seed, limit, false)?.is_ok() {
            last = reason;
            if reason == Failure::ActuatorLimit {
                break;
            }
        }
    }
    Ok(Err(last))
}

fn validate_prefix(
    engine: &Engine,
    phases: &[Phase],
    prefix: &Prefix,
    timestep: f64,
    origin_time: f64,
) -> Result<()> {
    let progress = &prefix.progress;
    ensure!(
        progress.next_phase > 0 && progress.next_phase < phases.len(),
        "Checkpoint must precede a remaining phase"
    );
    let expected_step: usize = phases[..progress.next_phase]
        .iter()
        .map(|phase| (phase.seconds / timestep).round() as usize)
        .sum();
    ensure!(
        progress.step == expected_step
            && (engine.time() - origin_time - expected_step as f64 * timestep).abs() < 1e-8,
        "Checkpoint time/phase mismatch"
    );
    ensure!(
        progress.previous_target == <[f64; 3]>::from(phases[progress.next_phase - 1].position),
        "Checkpoint target mismatch"
    );
    for (angle, (lower, upper)) in progress.angles.iter().zip(engine.limits()) {
        ensure!(
            angle.is_finite() && angle >= lower && angle <= upper,
            "Invalid controller target"
        );
    }
    ensure!(
        progress.lost_steps as f64 * timestep < 0.06,
        "Checkpoint already lost grasp"
    );
    ensure!(
        !progress.grip_disabled || progress.pickup,
        "Grip mutation requires pickup"
    );
    ensure!(
        !prefix.samples.is_empty() && prefix.samples.len() <= 4096 && prefix.samples[0].step == 0,
        "Invalid recording prefix"
    );
    for pair in prefix.samples.windows(2) {
        ensure!(pair[0].step < pair[1].step, "Unordered recording prefix");
    }
    for sample in &prefix.samples {
        ensure!(
            sample.step <= progress.step
                && sample
                    .joints
                    .iter()
                    .chain(&sample.tray)
                    .chain(&sample.tool)
                    .chain(&sample.jaw)
                    .all(|v| v.is_finite()),
            "Invalid recorded sample"
        );
    }
    let mut expected_phases = Vec::new();
    let mut phase_step = 0;
    for phase in &phases[..progress.next_phase] {
        expected_phases.push((phase_step, phase.kind.label()));
        phase_step += (phase.seconds / timestep).round() as usize;
    }
    let mut observed = Vec::new();
    let mut pickups = 0;
    let mut previous_step = 0;
    for event in &prefix.events {
        let step = match event {
            Event::Phase { step, label } => {
                observed.push((*step, label.as_str()));
                *step
            }
            Event::Pickup { step } => {
                pickups += 1;
                *step
            }
            Event::Placement { .. }
            | Event::Failure { .. }
            | Event::CarrierRemoved { .. }
            | Event::RecoveryCompleted { .. } => {
                anyhow::bail!("Terminal event cannot resume")
            }
        };
        ensure!(
            step >= previous_step
                && step <= progress.step
                && prefix.samples.iter().any(|sample| sample.step == step),
            "Event lacks ordered matching sample"
        );
        previous_step = step;
    }
    ensure!(
        observed == expected_phases && pickups == usize::from(progress.pickup),
        "Checkpoint phase/pickup history mismatch"
    );
    Ok(())
}

/// The most solver steps (`Engine::work`: integration steps, inverse
/// kinematics iterations and probe poses) that one operation may compute,
/// planning included. Steps of other operations and rests between calls do
/// not count. Refactor 16 step 6E set it in place of 120 s of real time: on
/// the reference Mac (Apple M4 Pro) the costliest solver step of a transfer
/// took 12.0 µs natively and about 18 µs in Wasm, so this count is 72 s
/// natively and about 106 s in Wasm there. The largest operation of the
/// journeys computes 54,636 steps (0.9 %). Every machine gets the same limit.
pub(crate) const SOLVER_BUDGET: u64 = 6_000_000;
/// A door rests within this of its angle, slower than this.
const DOOR_TOLERANCE_RAD: f64 = 0.02;
const DOOR_REST_RADPS: f64 = 0.02;
/// An arm that returned to its ready pose rests below this joint speed. Joint
/// friction is a soft constraint in MuJoCo: a joint that friction holds still
/// creeps toward its servo target. The FR10 arrives within 0.5 mm of the pose
/// and then creeps at 1e-4 to 2e-4 rad/s for seconds, so a limit of 1e-4
/// refused an arm that stood still. 1e-3 rad/s is 1 mm/s at 1 m of reach.
const ARM_REST_RADPS: f64 = 1e-3;

/// Why a bounded advance returned.
#[derive(Debug, PartialEq)]
pub enum Stop {
    /// The step allowance ran out at a completed integration step.
    Allowance,
    /// A pickup occurred at the last completed step.
    Event,
    /// The requested phase finished.
    Boundary,
    Terminal(Outcome),
}

/// One transfer, advanced in bounded calls. Its state between calls is
/// complete: the next call continues the same phase, targets and counters.
#[derive(Clone)]
pub struct Operation {
    binding: Binding,
    phases: Vec<Phase>,
    progress: Progress,
    within: Within,
    samples: Vec<Sample>,
    events: Vec<Event>,
    job: Job,
    evidence: Evidence,
    /// The solver steps this operation has computed.
    work: u64,
    recovery: bool,
    /// How a composed workcell planned the motion.
    planning: Option<planner::Report>,
}

fn plan(engine: &Engine, task: BakeryTask, start: &Start) -> Result<Vec<Phase>> {
    match start {
        Start::Recovery {
            previous_target,
            handling_steps,
            ..
        } => {
            ensure!(
                (1..=150_000).contains(handling_steps),
                "Recovery handling lasts at most five minutes"
            );
            let from = Point::from(*previous_target);
            let ready = if engine.is_spanner() {
                engine.site("source_tray_center")? + Point::new(0., 0., 0.16)
            } else {
                engine.site("source_tray_center")?
                    + Point::from(GRASP_OFFSET)
                    + Point::new(-0.25, 0., -0.003)
            };
            let height = from
                .z
                .max(ready.z + if engine.is_spanner() { 0.16 } else { 0.32 });
            Ok(vec![
                Phase::new(
                    PhaseKind::HumanHandling,
                    from,
                    *handling_steps as f64 * engine.timestep(),
                    Grip::Open,
                ),
                Phase::new(
                    PhaseKind::RecoveryLift,
                    Point::new(from.x, from.y, height),
                    2.,
                    Grip::Open,
                ),
                Phase::new(
                    PhaseKind::RecoveryTraverse,
                    Point::new(ready.x, ready.y, height),
                    5.,
                    Grip::Open,
                ),
                Phase::new(PhaseKind::RecoveryLower, ready, 3., Grip::Open),
                Phase::new(PhaseKind::RecoverySettled, ready, 2., Grip::Open),
            ])
        }
        Start::Intents { .. } => {
            anyhow::bail!("A composed workcell plans its intents with the planner")
        }
        Start::Prepared => {
            ensure!(
                task != BakeryTask::Unload,
                "Retrieval requires loaded state"
            );
            phases(engine, task)
        }
        Start::Returned {
            previous_target,
            tray,
            ..
        } => {
            ensure!(
                task == BakeryTask::Rack,
                "Returned state requires rack transfer"
            );
            let tray_pos = Point::from_column_slice(&tray[..3]);
            if engine.is_spanner() {
                return spanner_racking_phases(engine, tray_pos, Point::from(*previous_target));
            }
            let source = tray_pos + Point::from(GRASP_OFFSET);
            transfer_phases(
                engine,
                task,
                source,
                Point::from(*previous_target),
                0.12,
                0.20,
            )
        }
        Start::Loaded {
            previous_target,
            tray,
            ..
        } => {
            ensure!(
                task == BakeryTask::Unload,
                "Loaded state only supports retrieval"
            );
            unloading_phases(engine, *previous_target, *tray)
        }
        Start::Ready {
            previous_target, ..
        }
        | Start::Retreated {
            previous_target, ..
        } => {
            ensure!(
                matches!(task, BakeryTask::Rack | BakeryTask::Oven),
                "A ready cell supports rack transfer or oven loading"
            );
            let from = Point::from(*previous_target);
            if engine.is_spanner() {
                let retreated = matches!(start, Start::Retreated { .. });
                return match task {
                    BakeryTask::Oven => spanner_loading_phases_from(engine, from, retreated),
                    BakeryTask::Rack => {
                        spanner_racking_phases(engine, engine.site("source_tray_center")?, from)
                    }
                    BakeryTask::Unload => unreachable!(),
                };
            }
            let source = engine.site("source_tray_center")? + Point::from(GRASP_OFFSET);
            let clearance = if task == BakeryTask::Oven { 0.50 } else { 0.32 };
            let mut phases = transfer_phases(engine, task, source, from, clearance, 0.30)?;
            if matches!(start, Start::Retreated { .. }) {
                // Rise clear of the rack and cross above the fixtures before
                // the usual approach. The arm is never repositioned.
                let approach = source + Point::new(-0.25, 0., -0.003);
                phases.splice(
                    1..1,
                    [
                        Phase::new(
                            PhaseKind::ReturnLift,
                            from + Point::new(0., 0., 0.32),
                            2.,
                            Grip::Open,
                        ),
                        Phase::new(
                            PhaseKind::ReturnTraverse,
                            approach + Point::new(0., 0., 0.32),
                            5.,
                            Grip::Open,
                        ),
                    ],
                );
            }
            Ok(phases)
        }
    }
}

/// Checks the whole path from the arm's current joint solution. No start
/// pose is chosen: the plan is accepted only if it continues from `angles`.
fn continue_branch(
    engine: &mut Engine,
    phases: &[Phase],
    angles: [f64; 6],
    limit: u64,
) -> Result<Result<[f64; 6], Failure>> {
    Ok(match choose_branch(engine, phases, angles, limit)? {
        Ok(start)
            if start
                .iter()
                .zip(angles)
                .all(|(found, held)| (found - held).abs() < 1e-3) =>
        {
            Ok(angles)
        }
        Ok(_) => Err(Failure::Unreachable),
        Err(reason) => Err(reason),
    })
}

/// The ready pose a prepared rack transfer starts from, and its first target.
/// The joint angles and the grasp target of a cell's ready pose.
pub type ReadyPose = ([f64; 6], [f64; 3]);

pub fn ready_pose(engine: &mut Engine, task: BakeryTask) -> Result<ReadyPose> {
    match ready_plan(engine, task)? {
        Ok(pose) => Ok(pose),
        Err(reason) => anyhow::bail!("No ready pose reaches the fixture: {reason:?}"),
    }
}

/// The ready pose, or the failed outcome when no ready pose reaches the
/// fixture: a blocked or unreachable destination.
pub fn ready_or_failure(
    engine: &mut Engine,
    task: BakeryTask,
) -> Result<Result<ReadyPose, Outcome>> {
    let job = Job::of_task(engine, task, false)?;
    Ok(ready_plan(engine, task)?.map_err(|reason| failure(engine, reason, 0, &job)))
}

fn ready_plan(engine: &mut Engine, task: BakeryTask) -> Result<Result<ReadyPose, Failure>> {
    let phases = phases(engine, task)?;
    Ok(
        choose_start(engine, &phases, engine.work() + SOLVER_BUDGET)?
            .map(|angles| (angles, phases[0].position.into())),
    )
}

fn phase_steps(phase: &Phase, timestep: f64) -> usize {
    (phase.seconds / timestep).round() as usize
}

fn pickup_height(engine: &Engine, task: BakeryTask) -> Result<f64> {
    Ok(match task {
        BakeryTask::Rack | BakeryTask::Oven => engine.site("source_tray_center")?.z + 0.03,
        BakeryTask::Unload => engine.oven_slot_point()?.z + 0.005,
    })
}

fn validate_within(
    engine: &Engine,
    phases: &[Phase],
    progress: &Progress,
    within: &Within,
    timestep: f64,
    origin_time: f64,
) -> Result<()> {
    ensure!(
        progress.next_phase < phases.len(),
        "A terminal checkpoint cannot resume an operation"
    );
    let phase = &phases[progress.next_phase];
    let before: usize = phases[..progress.next_phase]
        .iter()
        .map(|phase| phase_steps(phase, timestep))
        .sum();
    // Steps are the clock. The solver's own time is a running sum that drifts
    // over millions of steps, so it only has to agree to within half a step.
    ensure!(
        within.step < phase_steps(phase, timestep)
            && progress.step == before + within.step
            && (engine.time() - origin_time - progress.step as f64 * timestep).abs()
                < timestep / 2.,
        "Checkpoint time/phase mismatch"
    );
    let previous = phases[progress.next_phase.saturating_sub(1)].position;
    ensure!(
        progress.previous_target == <[f64; 3]>::from(previous),
        "Checkpoint target mismatch"
    );
    for (angle, (lower, upper)) in progress.angles.iter().zip(engine.limits()) {
        ensure!(
            angle.is_finite() && angle >= lower && angle <= upper,
            "Invalid controller target"
        );
    }
    ensure!(
        progress.lost_steps as f64 * timestep < 0.06,
        "Checkpoint already lost grasp"
    );
    ensure!(
        !progress.grip_disabled || progress.pickup,
        "Grip mutation requires pickup"
    );
    ensure!(
        !progress.pickup
            || phases[..=progress.next_phase]
                .iter()
                .any(|phase| phase.grip.carrying()),
        "Pickup precedes the first carrying phase"
    );
    ensure!(
        within.release_offset.is_finite()
            && within.settled_steps <= within.step
            && (within.settled_steps == 0
                || matches!(
                    phase.kind,
                    PhaseKind::Settled | PhaseKind::RecoverySettled | PhaseKind::DoorSettled
                ))
            && (within.step > 0 || within.release_offset == 0.),
        "Invalid progress inside the phase"
    );
    Ok(())
}

impl Operation {
    /// Plans a new operation or restores a phase-boundary checkpoint. A failed
    /// plan returns its outcome with the operation, which has executed nothing.
    pub fn open(
        engine: &mut Engine,
        binding: Binding,
        resume: Option<Prefix>,
        start: Start,
    ) -> Result<(Self, Option<Outcome>)> {
        let opened = engine.work();
        let task = binding.request.bakery_task_id;
        let origin_time = engine.time();
        let timestep = binding.request.timestep;
        ensure!(
            engine.timestep() == timestep,
            "Model timestep differs from request"
        );
        let mut failed = None;
        let mut planning = None;
        let (phases, job) = if let Start::Intents {
            previous_target,
            tray,
            intents,
            ..
        } = &start
        {
            ensure!(resume.is_none(), "A composed workcell resumes in its cell");
            let job = Job::of_intents(engine, intents, Point::from(*tray))?;
            let planned = intent::plan(engine, &binding, &start, opened + SOLVER_BUDGET);
            let phases = match planned {
                Ok(Ok((phases, report))) => {
                    planning = Some(report);
                    phases
                }
                refused => {
                    failed = Some(match refused {
                        Ok(Err(reason)) => failure(engine, reason, 0, &job),
                        Err(error) => Outcome::ExecutionError {
                            step: 0,
                            message: error.to_string(),
                        },
                        Ok(Ok(_)) => unreachable!("A plan is no refusal"),
                    });
                    vec![Phase::new(
                        PhaseKind::Settle,
                        Point::from(*previous_target),
                        0.5,
                        Grip::Open,
                    )]
                }
            };
            (phases, job)
        } else {
            (
                plan(engine, task, &start)?,
                Job::of_task(engine, task, matches!(start, Start::Recovery { .. }))?,
            )
        };
        let (progress, samples, events) = match resume {
            Some(prefix) => {
                if prefix.progress.grip_disabled {
                    engine.disable_grip();
                }
                engine.restore(&prefix.integration_state)?;
                validate_prefix(engine, &phases, &prefix, timestep, origin_time)?;
                (prefix.progress, prefix.samples, prefix.events)
            }
            None => {
                let planning = match start {
                    Start::Prepared => {
                        ensure!(engine.time() == 0., "Prepared operation requires time zero");
                        choose_start(engine, &phases, opened + SOLVER_BUDGET)
                    }
                    Start::Loaded { angles, .. } | Start::Returned { angles, .. } => {
                        reach_from(engine, &phases, angles, opened + SOLVER_BUDGET)
                    }
                    Start::Recovery { angles, .. } if engine.is_composed() => {
                        // The same check with the probe of a composed
                        // workcell: its other carriers and its door are
                        // where they are now.
                        let door = engine.door_target();
                        let table = Site::Table.supports();
                        Planner::new(engine, door, opened + SOLVER_BUDGET, [table.clone(), table])
                            .walk(&phases, angles, false)
                            .map(|walked| walked.map(|_| angles).map_err(|(_, reason)| reason))
                    }
                    Start::Recovery { angles, .. } => {
                        // A failed arm can deviate from the controller's ideal
                        // orientation. Validate the return, but begin by holding
                        // its actual joints. The servo executes every correction.
                        choose_branch(engine, &phases, angles, opened + SOLVER_BUDGET)
                            .map(|result| result.map(|_| angles))
                    }
                    Start::Ready { angles, .. } | Start::Retreated { angles, .. } => {
                        continue_branch(engine, &phases, angles, opened + SOLVER_BUDGET)
                    }
                    // The planner of a composed workcell walked its plan.
                    Start::Intents { angles, .. } => Ok(Ok(angles)),
                };
                let angles = match planning {
                    Ok(Ok(angles)) => {
                        if matches!(start, Start::Prepared) {
                            engine.set_start(&angles);
                        }
                        angles
                    }
                    Ok(Err(reason)) => {
                        failed = Some(failure(engine, reason, 0, &job));
                        engine.joints()
                    }
                    Err(error) => {
                        failed = Some(Outcome::ExecutionError {
                            step: 0,
                            message: error.to_string(),
                        });
                        engine.joints()
                    }
                };
                (
                    Progress {
                        next_phase: 0,
                        step: 0,
                        angles,
                        previous_target: phases[0].position.into(),
                        lost_steps: 0,
                        pickup: false,
                        grip_disabled: false,
                        measured: Measured::default(),
                    },
                    vec![engine.sample(0)],
                    Vec::new(),
                )
            }
        };
        let evidence = placement_with(engine, &touched(&engine.live_contacts()), &job).1;
        Ok((
            Self {
                binding,
                phases,
                progress,
                within: Within::boundary(),
                samples,
                events,
                job,
                evidence,
                work: engine.work() - opened,
                recovery: matches!(start, Start::Recovery { .. }),
                planning,
            },
            failed,
        ))
    }

    /// Resumes an operation inside a world that is already restored, such as
    /// a persistent cell's. `origin_time` is the engine time at its dispatch.
    pub fn resume(
        engine: &Engine,
        binding: Binding,
        start: &Start,
        saved: (Vec<PhasePlan>, Progress, Within),
        origin_time: f64,
    ) -> Result<Self> {
        let opened = engine.work();
        let task = binding.request.bakery_task_id;
        let (saved_plan, progress, within) = saved;
        let (phases, job) = if let Start::Intents { tray, intents, .. } = start {
            // The plan of a composed workcell came from the world at its
            // dispatch: the checkpoint holds it.
            (
                intent::saved_phases(&saved_plan)?,
                Job::of_intents(engine, intents, Point::from(*tray))?,
            )
        } else {
            let phases = plan(engine, task, start)?;
            ensure!(
                plan_of(&phases) == saved_plan,
                "Checkpoint plan differs from this operation"
            );
            (
                phases,
                Job::of_task(engine, task, matches!(start, Start::Recovery { .. }))?,
            )
        };
        let timestep = binding.request.timestep;
        ensure!(
            engine.timestep() == timestep,
            "Model timestep differs from request"
        );
        validate_within(engine, &phases, &progress, &within, timestep, origin_time)?;
        Ok(Self {
            samples: vec![engine.sample(progress.step)],
            evidence: placement_with(engine, &touched(&engine.live_contacts()), &job).1,
            job,
            binding,
            phases,
            progress,
            within,
            events: Vec::new(),
            work: engine.work() - opened,
            recovery: matches!(start, Start::Recovery { .. }),
            planning: None,
        })
    }

    /// How a composed workcell planned this operation.
    pub fn planning(&self) -> Option<&planner::Report> {
        self.planning.as_ref()
    }

    /// The plan and controller progress a checkpoint saves.
    pub fn saved(&self) -> (Vec<PhasePlan>, Progress, Within) {
        (
            plan_of(&self.phases),
            self.progress.clone(),
            self.within.clone(),
        )
    }

    /// The servo targets and the grasp target the arm currently holds.
    pub fn servo(&self) -> ([f64; 6], [f64; 3]) {
        (self.progress.angles, self.progress.previous_target)
    }

    pub fn binding(&self) -> &Binding {
        &self.binding
    }

    pub fn step(&self) -> usize {
        self.progress.step
    }

    pub fn carrier_removed(&self) -> bool {
        self.recovery && self.progress.next_phase > 0
    }

    /// The index of a remaining nonterminal phase to stop after.
    pub fn boundary(&self, name: &str) -> Result<usize> {
        Ok(self
            .phases
            .iter()
            .enumerate()
            .find(|(index, phase)| {
                *index >= self.progress.next_phase
                    && *index < self.phases.len() - 1
                    && phase.kind.label() == name
            })
            .context("Choose a remaining nonterminal pause phase")?
            .0)
    }

    /// Executes at most `allowance` integration steps. Returns earlier on a
    /// pickup, the requested phase boundary, a failure or completion.
    pub fn advance(
        &mut self,
        engine: &mut Engine,
        allowance: usize,
        boundary: Option<usize>,
    ) -> Result<Stop> {
        let started = engine.work();
        let stop = self.advance_from(engine, allowance, boundary, started);
        self.work += engine.work() - started;
        self.measure_terminal(engine, stop)
    }

    /// The margins of the motion so far.
    pub fn margins(&self, engine: &Engine, overspeed: Option<Overspeed>) -> Margins {
        let request = &self.binding.request;
        self.progress.measured.report(
            engine.ratings(),
            engine.clamps(),
            request.timestep,
            request.speed_rating_scale,
            overspeed,
        )
    }

    /// A terminal outcome gets the margins of its motion.
    fn measure_terminal(&self, engine: &Engine, stop: Result<Stop>) -> Result<Stop> {
        Ok(match stop? {
            Stop::Terminal(outcome) => {
                Stop::Terminal(outcome.with_margins(self.margins(engine, None)))
            }
            other => other,
        })
    }

    /// Persistent operations retain every solver pose and contact observation.
    /// Finite sessions use their separate, bounded recording contract.
    pub fn advance_recorded(
        &mut self,
        engine: &mut Engine,
        allowance: usize,
        contacts: &mut Vec<ContactObservation>,
    ) -> Result<Stop> {
        for _ in 0..allowance {
            let started = engine.work();
            let before = self.progress.step;
            let mut stop = self.advance_from(engine, 1, None, started);
            if self.progress.step > before {
                capture(engine, self.progress.step, &mut self.samples);
                match engine.contact_pairs() {
                    Ok(pairs) => contacts.push(ContactObservation {
                        step: self.progress.step,
                        pairs,
                    }),
                    Err(error) => stop = Err(error),
                }
            }
            self.work += engine.work() - started;
            match self.measure_terminal(engine, stop)? {
                Stop::Allowance => (),
                stop => return Ok(stop),
            }
        }
        Ok(Stop::Allowance)
    }

    fn advance_from(
        &mut self,
        engine: &mut Engine,
        allowance: usize,
        boundary: Option<usize>,
        started: u64,
    ) -> Result<Stop> {
        let task = self.job.task;
        let case = self.binding.request.case;
        let dt = self.binding.request.timestep;
        let destination = self.job.destination;
        let is_spanner = engine.is_spanner();
        let lateral = if is_spanner { 0 } else { 1 };
        let open_jaw = engine.open_jaw_m();
        let closed_jaw = engine.closed_jaw_m();
        let sample_stride = (1. / (30. * dt)).round() as usize;
        let control_stride = (0.01 / dt).round() as usize;
        let mut used = 0;
        while self.progress.next_phase < self.phases.len() {
            if used == allowance {
                return Ok(Stop::Allowance);
            }
            let phase_index = self.progress.next_phase;
            let kind = self.phases[phase_index].kind;
            let position = self.phases[phase_index].position;
            let closed = self.phases[phase_index].grip.closed();
            let carrying = self.phases[phase_index].grip.carrying();
            let steps = phase_steps(&self.phases[phase_index], dt);
            let previous = Point::from(self.progress.previous_target);
            let previous_jaw = if self.phases[phase_index.saturating_sub(1)].grip.closed() {
                closed_jaw
            } else {
                open_jaw
            };
            if self.within.step == 0 {
                let tray_lat = engine.sample(self.progress.step).tray[lateral];
                self.within.release_offset = tray_lat - engine.grasp_site()[lateral]
                    + OVEN_CENTERING_GAIN * (tray_lat - destination[lateral]);
                capture(engine, self.progress.step, &mut self.samples);
                self.events.push(Event::Phase {
                    step: self.progress.step,
                    label: kind.label().into(),
                });
            }
            let release_offset = self.within.release_offset;
            let mut picked = false;
            while self.within.step < steps && !picked {
                if used == allowance {
                    return Ok(Stop::Allowance);
                }
                let index = self.within.step;
                ensure!(
                    self.work + (engine.work() - started) < SOLVER_BUDGET
                        && (self.progress.step as f64 * dt) < self.job.seconds,
                    "Transfer exceeded its solver-step budget"
                );
                let fraction = (index + 1) as f64 / steps as f64;
                let blend = fraction.powi(3) * (10. - 15. * fraction + 6. * fraction.powi(2));
                if let Some([from, to]) = self.phases[phase_index].door {
                    engine.set_door_target(from + blend * (to - from));
                }
                if !kind.holds_arm() && index.is_multiple_of(control_stride) {
                    let mut target = previous + blend * (position - previous);
                    // Compensate both tray movement within the clamp and arm tracking
                    // error at the narrow opening. Keep physical contacts and bound
                    // the correction to 15 mm.
                    if task == BakeryTask::Oven {
                        let (offset, fraction) = match kind {
                            PhaseKind::AlignOven => (
                                engine.sample(self.progress.step).tray[lateral]
                                    - engine.grasp_site()[lateral],
                                blend,
                            ),
                            PhaseKind::InsertOven | PhaseKind::Place => (
                                engine.sample(self.progress.step).tray[lateral]
                                    - engine.grasp_site()[lateral],
                                1.,
                            ),
                            PhaseKind::Release => (release_offset, 1. - blend),
                            _ => (0., 0.),
                        };
                        let tracking = if closed {
                            OVEN_CENTERING_GAIN
                                * (engine.sample(self.progress.step).tray[lateral]
                                    - destination[lateral])
                        } else {
                            0.
                        };
                        target[lateral] -= fraction
                            * (offset + tracking)
                                .clamp(-OVEN_CENTERING_LIMIT_M, OVEN_CENTERING_LIMIT_M);
                    } else if task == BakeryTask::Unload
                        && matches!(kind, PhaseKind::Lift | PhaseKind::ExtractOven)
                    {
                        let tray_lat = engine.sample(self.progress.step).tray[lateral];
                        let oven_lat = self.job.oven_lateral;
                        let offset = tray_lat - engine.grasp_site()[lateral];
                        let fraction = if kind == PhaseKind::Lift { blend } else { 1. };
                        target[lateral] += fraction
                            * (oven_lat
                                - position[lateral]
                                - offset
                                - OVEN_CENTERING_GAIN * (tray_lat - oven_lat))
                                .clamp(-OVEN_CENTERING_LIMIT_M, OVEN_CENTERING_LIMIT_M);
                    }
                    let Some(angles) = engine.solve_ik(target, self.progress.angles) else {
                        return Ok(Stop::Terminal(failure(
                            engine,
                            Failure::Unreachable,
                            self.progress.step,
                            &self.job,
                        )));
                    };
                    self.progress.angles = angles;
                }
                if case == Case::Slip && kind == PhaseKind::Transfer && index as f64 * dt > 0.2 {
                    engine.disable_grip();
                    self.progress.grip_disabled = true;
                }
                let jaw = if closed { closed_jaw } else { open_jaw };
                engine.step(
                    &self.progress.angles,
                    carrying,
                    previous_jaw + blend * (jaw - previous_jaw),
                )?;
                self.progress.step += 1;
                self.within.step += 1;
                used += 1;
                let reading = engine.reading(carrying);
                let scale = self.binding.request.speed_rating_scale.unwrap_or(1.);
                let measured = &mut self.progress.measured;
                if let Some(overspeed) = measured.add(engine.ratings(), scale, &reading) {
                    let outcome =
                        failure(engine, Failure::JointSpeed, self.progress.step, &self.job);
                    let margins = self.margins(engine, Some(overspeed));
                    return Ok(Stop::Terminal(outcome.with_margins(margins)));
                }
                // One contact scan serves every check of this step.
                let scan = engine.live_contacts();
                let carried = touched(&scan);
                if let Err(reason) = check_contacts(&scan, true, &self.job.allowed) {
                    return Ok(Stop::Terminal(failure(
                        engine,
                        reason,
                        self.progress.step,
                        &self.job,
                    )));
                }
                for (angle, (lower, upper)) in engine.joints().iter().zip(engine.limits()) {
                    if *angle < lower - 0.002 || *angle > upper + 0.002 {
                        return Ok(Stop::Terminal(failure(
                            engine,
                            Failure::JointLimit,
                            self.progress.step,
                            &self.job,
                        )));
                    }
                }
                if carrying {
                    let sample = engine.sample(self.progress.step);
                    let tray = Point::from_column_slice(&sample.tray[..3]);
                    let expected = engine.grasp_site() - grasp_offset(is_spanner);
                    let stable = contains_all(&carried, grip_geoms(is_spanner))
                        && (tray - expected).norm() < 0.025
                        && orientation_error(&sample.tray, is_spanner) < 5_f64.to_radians();
                    self.progress.lost_steps = if stable {
                        0
                    } else {
                        self.progress.lost_steps + 1
                    };
                    if self.progress.lost_steps as f64 * dt >= 0.06 {
                        return Ok(Stop::Terminal(failure(
                            engine,
                            Failure::LostGrasp,
                            self.progress.step,
                            &self.job,
                        )));
                    }
                    if !self.progress.pickup
                        && !self
                            .job
                            .source_supports()
                            .iter()
                            .any(|name| carried.contains(name))
                        && tray.z > self.job.pickup_height
                    {
                        self.progress.pickup = true;
                        capture(engine, self.progress.step, &mut self.samples);
                        self.events.push(Event::Pickup {
                            step: self.progress.step,
                        });
                        picked = true;
                    }
                }
                let (accepted, observation) = placement_with(engine, &carried, &self.job);
                self.evidence = observation;
                let returned = kind == PhaseKind::RecoverySettled
                    && (engine.grasp_site() - position).norm() < 0.01
                    && engine.arm_speed() < ARM_REST_RADPS
                    && engine.jaw_opening() > 0.02;
                // A door rests when it is at its angle and still.
                let door_rests = kind == PhaseKind::DoorSettled
                    && match (engine.door(), self.phases[phase_index].door) {
                        (Some((angle, speed)), Some([_, target])) => {
                            (angle - target).abs() < DOOR_TOLERANCE_RAD
                                && speed.abs() < DOOR_REST_RADPS
                        }
                        _ => false,
                    };
                self.within.settled_steps =
                    if (kind == PhaseKind::Settled && accepted) || returned || door_rests {
                        self.within.settled_steps + 1
                    } else {
                        0
                    };
                if self.progress.step.is_multiple_of(sample_stride) {
                    capture(engine, self.progress.step, &mut self.samples);
                }
            }
            if self.within.step == steps {
                self.progress.next_phase = phase_index + 1;
                self.progress.previous_target = position.into();
                self.within.step = 0;
                self.within.release_offset = 0.;
                if kind == PhaseKind::HumanHandling {
                    let arm = engine.joints();
                    let reference = engine
                        .reference()
                        .context("Recovery requires a persistent cell")?;
                    engine.park_tray();
                    ensure!(
                        engine.joints() == arm && engine.reference() == Some(reference),
                        "Human removal changed another body"
                    );
                    capture(engine, self.progress.step, &mut self.samples);
                    self.events.push(Event::CarrierRemoved {
                        step: self.progress.step,
                    });
                    return Ok(Stop::Event);
                }
                if boundary == Some(phase_index) {
                    return Ok(Stop::Boundary);
                }
            }
            if picked {
                return Ok(Stop::Event);
            }
        }
        if self.recovery && self.within.settled_steps as f64 * dt >= 1.0 {
            return Ok(Stop::Terminal(Outcome::Recovered {
                step: self.progress.step,
                margins: None,
            }));
        }
        if let Some(target) = self.job.door_only {
            // A door operation ends when its door rested for a second.
            let (angle, speed) = engine.door().context("The workcell has a door")?;
            if self.within.settled_steps as f64 * dt < 1.0 {
                return Ok(Stop::Terminal(failure(
                    engine,
                    Failure::DoorObstructed,
                    self.progress.step,
                    &self.job,
                )));
            }
            return Ok(Stop::Terminal(Outcome::Completed {
                step: self.progress.step,
                evidence: Evidence {
                    position_error_m: 0.,
                    orientation_error_rad: (angle - target).abs(),
                    linear_speed_mps: 0.,
                    angular_speed_radps: speed.abs(),
                    settled_seconds: 1.,
                },
                margins: None,
            }));
        }
        if self.recovery || !self.progress.pickup || self.within.settled_steps as f64 * dt < 1.0 {
            return Ok(Stop::Terminal(failure(
                engine,
                Failure::PlacementFailed,
                self.progress.step,
                &self.job,
            )));
        }
        // Record the verified minimum continuous stability interval.
        let mut evidence = self.evidence.clone();
        evidence.settled_seconds = 1.;
        Ok(Stop::Terminal(Outcome::Completed {
            step: self.progress.step,
            evidence,
            margins: None,
        }))
    }

    /// Ends a recording interval at the current step with its exact sample and
    /// returns what it recorded. The next interval starts from that sample.
    pub fn cut(&mut self, engine: &Engine) -> (Vec<Sample>, Vec<Event>) {
        capture(engine, self.progress.step, &mut self.samples);
        let next = vec![engine.sample(self.progress.step)];
        (
            std::mem::replace(&mut self.samples, next),
            std::mem::take(&mut self.events),
        )
    }

    /// Records the terminal sample and event for `outcome`. A completed
    /// door operation placed no carrier: it has no terminal event.
    pub fn close(&mut self, engine: &Engine, outcome: &Outcome) {
        capture(engine, self.progress.step, &mut self.samples);
        let step = self.progress.step;
        self.events.push(match outcome {
            Outcome::Recovered { .. } => Event::RecoveryCompleted { step },
            Outcome::Completed { .. } if self.job.door_only.is_some() => return,
            Outcome::Completed { .. } => Event::Placement { step },
            Outcome::Failed { .. } | Outcome::ExecutionError { .. } => Event::Failure { step },
        });
    }

    /// Integration steps of the plan: the sum of its phase durations. A
    /// settle can take longer, so this is the expected length, not a limit.
    pub fn planned_steps(&self) -> usize {
        let seconds: f64 = self.phases.iter().map(|phase| phase.seconds).sum();
        (seconds / self.binding.request.timestep).round() as usize
    }

    pub fn into_result(mut self, engine: &Engine, outcome: Outcome) -> Artifact {
        self.close(engine, &outcome);
        Artifact::BakeryNativeResult {
            binding: self.binding,
            samples: self.samples,
            events: self.events,
            outcome,
            progress: self.progress,
            integration_state: engine.state(),
        }
    }
}

fn plan_of(phases: &[Phase]) -> Vec<PhasePlan> {
    phases
        .iter()
        .map(|phase| PhasePlan {
            name: phase.kind.label().into(),
            position: phase.position.into(),
            seconds: phase.seconds,
            closed: phase.grip.closed(),
            carrying: phase.grip.carrying(),
            door: phase.door,
        })
        .collect()
}

/// Runs an operation to its end or to the end of the named phase.
pub fn run(
    engine: &mut Engine,
    binding: Binding,
    resume: Option<Prefix>,
    pause_after: Option<&str>,
    start: Start,
) -> Result<Artifact> {
    let (mut operation, failed) = Operation::open(engine, binding, resume, start)?;
    if let Some(outcome) = failed {
        return Ok(operation.into_result(engine, outcome));
    }
    let boundary = match pause_after {
        Some(name) => Some(operation.boundary(name)?),
        None => None,
    };
    loop {
        match operation.advance(engine, usize::MAX, boundary) {
            Ok(Stop::Allowance | Stop::Event) => {}
            Ok(Stop::Boundary) => {
                return Artifact::checkpoint(
                    operation.binding,
                    Prefix {
                        progress: operation.progress,
                        integration_state: engine.state(),
                        samples: operation.samples,
                        events: operation.events,
                    },
                );
            }
            Ok(Stop::Terminal(outcome)) => return Ok(operation.into_result(engine, outcome)),
            Err(error) => {
                let outcome = Outcome::ExecutionError {
                    step: operation.progress.step,
                    message: error.to_string(),
                };
                return Ok(operation.into_result(engine, outcome));
            }
        }
    }
}
