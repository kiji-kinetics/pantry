//! The intents of a composed workcell (Plan 107 Phase 5; D9, D21).
//! TypeScript gives what an operation does: pick a carrier at a named site
//! and place it at another, move an articulated door, or pour a schedule.
//! Rust plans and runs the motion. The layout of a cell lists the intents of
//! each skill that a workflow dispatches to it; the model hash covers that
//! table, and a start names the intents of one skill.
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use std::fmt;

use crate::{
    artifact::{BakeryTask, Binding, Disposition, Failure, Outcome, PhasePlan, digest},
    compose::{Door, LayoutKind, WorkcellLayout},
    native::{Engine, Point},
    planner::{self, Planner},
    pour_over_control::PourOverRecipeParams,
    transfer::{
        GRASP_OFFSET, Grip, Phase, PhaseKind, ReadyPose, SOLVER_BUDGET, Scan, Start, start_seeds,
    },
};

/// A free move that ends this near its start is one straight move.
const NEAR_M: f64 = 0.10;
/// The time of an open or close move of the door, for its whole range.
const DOOR_SECONDS_PER_RAD: f64 = 2.;
const DOOR_SETTLE_S: f64 = 2.;
/// The tool's distance before a shelf's grasp point when the carrier is
/// out of the oven.
const OVEN_STANDOFF_M: f64 = 0.657;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Intent {
    /// Take the carrier that rests at `site`. A start may name the carrier
    /// that it expects there.
    PickFromSite {
        site: Site,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        carrier: Option<String>,
    },
    /// Put the carrier in the tool down at `site`.
    PlaceAtSite { site: Site },
    /// Move the articulated oven door to an angle (0° is closed).
    OpenDoor { angle_deg: f64 },
    /// The pour schedule of a composed pour-over station.
    PourCurve { recipe: PourOverRecipeParams },
}

impl Intent {
    /// The intent as a skill table holds it: with no carrier name.
    fn listed(&self) -> Self {
        match self {
            Self::PickFromSite { site, .. } => Self::PickFromSite {
                site: *site,
                carrier: None,
            },
            other => other.clone(),
        }
    }
}

/// A named place where a carrier rests: the table, a level of the rack or
/// a shelf of the oven.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Site {
    Table,
    Rack(u8),
    Oven(u8),
}

impl fmt::Display for Site {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Table => formatter.write_str("table"),
            Self::Rack(level) => write!(formatter, "rack/{level}"),
            Self::Oven(shelf) => write!(formatter, "oven/{shelf}"),
        }
    }
}

impl std::str::FromStr for Site {
    type Err = anyhow::Error;

    fn from_str(raw: &str) -> Result<Self> {
        let number = |text: &str| -> Result<u8> {
            ensure!(
                text.len() == 1 && text.as_bytes()[0].is_ascii_digit(),
                "Unknown site: {raw}"
            );
            Ok(text.as_bytes()[0] - b'0')
        };
        match raw.split_once('/') {
            None if raw == "table" => Ok(Self::Table),
            Some(("rack", level)) => Ok(Self::Rack(number(level)?)),
            Some(("oven", shelf)) => Ok(Self::Oven(number(shelf)?)),
            _ => bail!("Unknown site: {raw}"),
        }
    }
}

impl Serialize for Site {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

impl<'de> Deserialize<'de> for Site {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        String::deserialize(deserializer)?
            .parse()
            .map_err(serde::de::Error::custom)
    }
}

impl Site {
    /// The sites of a layout: the table, one rack level and five oven shelves.
    pub fn all(layout: &WorkcellLayout) -> Vec<Self> {
        let mut sites = Vec::new();
        if layout.table.is_some() {
            sites.push(Self::Table);
        }
        if layout.rack.is_some() {
            sites.push(Self::Rack(1));
        }
        if layout.oven.is_some() {
            sites.extend((1..=5).map(Self::Oven));
        }
        sites
    }

    /// The site of the compiled model that marks where a tray rests.
    pub fn model_site(self) -> String {
        match self {
            Self::Table => "source_tray_center".into(),
            Self::Rack(_) => "rack_tray_center".into(),
            Self::Oven(shelf) => format!("mbco_slot_{shelf}"),
        }
    }

    /// The two geometries that carry a tray at this site.
    pub fn supports(self) -> [String; 2] {
        match self {
            Self::Table => ["table_top".into(), "table_top".into()],
            Self::Rack(_) => ["rack_rail_left".into(), "rack_rail_right".into()],
            Self::Oven(shelf) => [
                format!("mbco_rail_{shelf}_left"),
                format!("mbco_rail_{shelf}_right"),
            ],
        }
    }

    pub fn is_oven(self) -> bool {
        matches!(self, Self::Oven(_))
    }

    /// A person hands a carrier over at the table or the rack, not in the oven.
    pub fn admits(self) -> bool {
        !self.is_oven()
    }
}

/// What a list of intents does, once it is checked.
pub enum Work<'a> {
    /// Door moves, then at most one transfer.
    Transfer {
        doors: Vec<f64>,
        transfer: Option<(Site, Option<&'a str>, Site)>,
    },
    Pour(&'a PourOverRecipeParams),
}

/// Reads a list of intents: door moves and then one pick and place, or one
/// pour schedule.
pub fn work(intents: &[Intent]) -> Result<Work<'_>> {
    ensure!(
        (1..=4).contains(&intents.len()),
        "An operation has one to four intents"
    );
    if let [Intent::PourCurve { recipe }] = intents {
        return Ok(Work::Pour(recipe));
    }
    let mut doors = Vec::new();
    let mut rest = intents;
    while let [Intent::OpenDoor { angle_deg }, tail @ ..] = rest {
        doors.push(angle_deg.to_radians());
        rest = tail;
    }
    let transfer = match rest {
        [] => None,
        [
            Intent::PickFromSite { site, carrier },
            Intent::PlaceAtSite { site: to },
        ] => Some((*site, carrier.as_deref(), *to)),
        _ => bail!(
            "An operation is door moves, then at most one pick_from_site with its place_at_site"
        ),
    };
    Ok(Work::Transfer { doors, transfer })
}

/// Checks a list of intents against a layout: its kind, its sites and its door.
pub fn validate(layout: &WorkcellLayout, intents: &[Intent]) -> Result<()> {
    match work(intents)? {
        Work::Pour(recipe) => {
            ensure!(
                layout.kind == LayoutKind::PourOver,
                "Only a pour-over workcell pours a schedule"
            );
            // The station's kettle bounds the schedule again when the cell
            // is defined; the largest kettle is the bound of a layout.
            recipe.validate(700)
        }
        Work::Transfer { doors, transfer } => {
            ensure!(
                layout.kind == LayoutKind::Transfer,
                "A pour-over workcell pours a schedule"
            );
            if !doors.is_empty() {
                ensure!(
                    matches!(
                        layout.oven.as_ref().map(|oven| oven.door),
                        Some(Door::Articulated { .. })
                    ),
                    "open_door needs an oven with an articulated door"
                );
                for angle in doors {
                    ensure!(
                        angle.is_finite() && (0.0..=110_f64.to_radians() + 1e-9).contains(&angle),
                        "A door angle is 0–110°"
                    );
                }
            }
            if let Some((from, _, to)) = transfer {
                let sites = Site::all(layout);
                ensure!(
                    sites.contains(&from) && sites.contains(&to) && from != to,
                    "A transfer names two different sites of the layout"
                );
                ensure!(layout.carrier_slots > 0, "A transfer needs a carrier slot");
            }
            Ok(())
        }
    }
}

/// Whether `intents` are the intents of one skill of the layout's table.
pub fn listed(layout: &WorkcellLayout, intents: &[Intent]) -> bool {
    let wanted: Vec<Intent> = intents.iter().map(Intent::listed).collect();
    layout.skills.values().any(|skill| *skill == wanted)
}

/// The task whose rules of the transfer controller a composed transfer
/// follows: the oven centering of a loading, or of a retrieval.
pub fn task_of(from: Site, to: Site) -> BakeryTask {
    if to.is_oven() {
        BakeryTask::Oven
    } else if from.is_oven() {
        BakeryTask::Unload
    } else {
        BakeryTask::Rack
    }
}

/// The door phases of an operation: each move, then the wait for its end.
pub fn door_phases(hold: Point, from: f64, doors: &[f64], last: bool) -> Vec<Phase> {
    let mut phases = Vec::new();
    let mut angle = from;
    for (index, target) in doors.iter().enumerate() {
        let seconds = ((target - angle).abs() * DOOR_SECONDS_PER_RAD).max(1.);
        phases.push(Phase::door(
            PhaseKind::OpenDoor,
            hold,
            seconds,
            [angle, *target],
        ));
        // The last door move of a door operation proves its end; a door
        // move before a transfer rests for a second.
        let settle = if last && index + 1 == doors.len() {
            DOOR_SETTLE_S
        } else {
            1.
        };
        phases.push(Phase::door(
            PhaseKind::DoorSettled,
            hold,
            settle,
            [*target, *target],
        ));
        angle = *target;
    }
    phases
}

/// The scripted phases of one transfer and its two moves that a path
/// search may replace.
pub struct Scripted {
    pub phases: Vec<Phase>,
    /// The phases of the move of the empty tool to the source.
    pub free: std::ops::Range<usize>,
    /// The phases of the move with the carrier to the destination.
    pub carry: std::ops::Range<usize>,
}

/// The phases of a transfer of the carrier at `tray` (its centre) to the
/// point `to` of a site, from the tool target `from`. They are the phases
/// of the baked transfers: the table and the rack are open from above, and
/// the oven is entered through its mouth, from −x.
pub fn transfer_phases(
    from: Point,
    retreated: bool,
    tray: Point,
    source: Site,
    to: Point,
    destination: Site,
) -> Scripted {
    let source_grasp = tray + Point::from(GRASP_OFFSET);
    let grasp = to + Point::from(GRASP_OFFSET);
    let mut phases = vec![Phase::new(PhaseKind::Settle, from, 0.5, Grip::Open)];
    let free_start = phases.len();
    // Where the empty tool waits before the forks enter the carrier.
    let (ready, ready_kind, ready_seconds) = if source.is_oven() {
        (
            Point::new(
                outside_x(source_grasp),
                source_grasp.y,
                source_grasp.z - 0.006,
            ),
            PhaseKind::AlignOven,
            1.,
        )
    } else {
        (
            source_grasp + Point::new(-0.25, 0., -0.003),
            PhaseKind::Approach,
            1.5,
        )
    };
    if retreated && (ready - from).norm() > NEAR_M {
        // Rise clear of the fixtures and cross above them before the usual
        // approach. The arm is never repositioned.
        let across = (Point::new(ready.x, ready.y, 0.) - Point::new(from.x, from.y, 0.)).norm();
        phases.extend([
            Phase::new(
                PhaseKind::ReturnLift,
                from + Point::new(0., 0., 0.32),
                2.,
                Grip::Open,
            )
            .scan(Scan::Clear),
            Phase::new(
                PhaseKind::ReturnTraverse,
                ready + Point::new(0., 0., 0.32),
                (across / 0.2).max(5.),
                Grip::Open,
            )
            .scan(Scan::Clear),
        ]);
    }
    phases.push(Phase::new(ready_kind, ready, ready_seconds, Grip::Open).scan(Scan::Clear));
    let free = free_start..phases.len();
    // The pick: the forks enter below the carrier, seat and close.
    let lifted = if source.is_oven() {
        let outside = Point::new(outside_x(source_grasp), source_grasp.y, source_grasp.z);
        phases.extend([
            Phase::new(
                PhaseKind::InsertForks,
                source_grasp + Point::new(0., 0., -0.006),
                5.,
                Grip::Open,
            ),
            Phase::new(PhaseKind::Seat, source_grasp, 1.5, Grip::Open),
            Phase::new(PhaseKind::Grasp, source_grasp, 1., Grip::Closed),
            Phase::new(
                PhaseKind::Lift,
                source_grasp + Point::new(0., 0., 0.012),
                1.5,
                Grip::Carrying,
            ),
            Phase::new(
                PhaseKind::ExtractOven,
                outside + Point::new(0., 0., 0.012),
                5.,
                Grip::Carrying,
            ),
        ]);
        outside + Point::new(0., 0., 0.012)
    } else {
        let clearance = if destination.is_oven() { 0.50 } else { 0.12 };
        phases.extend([
            Phase::new(
                PhaseKind::Insert,
                source_grasp + Point::new(0., 0., -0.003),
                3.,
                Grip::Open,
            ),
            Phase::new(PhaseKind::Seat, source_grasp, 1., Grip::Open),
            Phase::new(PhaseKind::Grasp, source_grasp, 1., Grip::Closed),
            Phase::new(
                PhaseKind::Lift,
                source_grasp + Point::new(0., 0., clearance),
                4.,
                Grip::Carrying,
            ),
        ]);
        source_grasp + Point::new(0., 0., clearance)
    };
    let carry_start = phases.len();
    let carry = |kind, position, seconds| {
        Phase::new(kind, position, seconds, Grip::Carrying).scan(Scan::Carried)
    };
    let retreat = match (source.is_oven(), destination.is_oven()) {
        (false, true) => {
            let approach = Point::new(outside_x(grasp), grasp.y, grasp.z);
            // As high above the shelf as above the table, within 50 mm.
            let height = (grasp.z + 0.50).max(lifted.z).min(lifted.z + 0.05);
            phases.extend([
                carry(
                    PhaseKind::ClearSource,
                    lifted + Point::new(-0.25, 0., 0.),
                    2.,
                ),
                carry(
                    PhaseKind::Transfer,
                    Point::new(lifted.x - 0.25, grasp.y, height),
                    7.,
                ),
                carry(
                    PhaseKind::ClearOvenFront,
                    Point::new(approach.x, approach.y, height),
                    2.,
                ),
                carry(
                    PhaseKind::AlignOven,
                    approach + Point::new(0., 0., 0.012),
                    2.,
                ),
            ]);
            approach + Point::new(0., 0., -0.006)
        }
        (true, true) => {
            let approach = Point::new(outside_x(grasp), grasp.y, grasp.z);
            phases.push(carry(
                PhaseKind::AlignOven,
                approach + Point::new(0., 0., 0.012),
                4.,
            ));
            approach + Point::new(0., 0., -0.006)
        }
        (true, false) => {
            let height = (lifted.z - 0.012 + 0.50)
                .max(grasp.z + 0.50)
                .min(grasp.z + 0.55);
            phases.extend([
                carry(
                    PhaseKind::ClearOven,
                    Point::new(lifted.x, lifted.y, height),
                    2.,
                ),
                carry(
                    PhaseKind::ClearOvenFront,
                    Point::new(grasp.x - 0.25, lifted.y, height),
                    2.,
                ),
                carry(PhaseKind::Transfer, grasp + Point::new(-0.25, 0., 0.50), 7.),
                carry(PhaseKind::AlignTable, grasp + Point::new(0., 0., 0.32), 2.),
            ]);
            grasp + Point::new(-0.30, 0., -0.006)
        }
        (false, false) => {
            phases.push(carry(
                PhaseKind::Transfer,
                grasp + Point::new(0., 0., 0.12),
                7.,
            ));
            grasp + Point::new(-0.20, 0., -0.006)
        }
    };
    let carry = carry_start..phases.len();
    // The place: the carrier comes down on its supports and the forks leave.
    if destination.is_oven() {
        phases.extend([
            Phase::new(
                PhaseKind::InsertOven,
                grasp + Point::new(0., 0., 0.012),
                5.,
                Grip::Carrying,
            ),
            Phase::new(PhaseKind::Place, grasp, 1., Grip::Carrying).scan(Scan::Placed),
        ]);
    } else {
        phases.push(Phase::new(PhaseKind::Place, grasp, 4., Grip::Carrying).scan(Scan::Placed));
    }
    phases.extend([
        Phase::new(PhaseKind::Release, grasp, 1., Grip::Open),
        Phase::new(
            PhaseKind::ClearForks,
            grasp + Point::new(0., 0., -0.006),
            1.5,
            Grip::Open,
        ),
        Phase::new(
            PhaseKind::Retract,
            retreat,
            if destination.is_oven() { 4. } else { 3. },
            Grip::Open,
        ),
        Phase::new(PhaseKind::Settled, retreat, 2., Grip::Open),
    ]);
    Scripted {
        phases,
        free,
        carry,
    }
}

/// Where the tool stands in front of the oven mouth, for a grasp point on
/// a shelf. The carrier is then clear of the mouth: the baked oven cell of
/// the UR5e keeps this distance.
fn outside_x(grasp: Point) -> f64 {
    grasp.x - OVEN_STANDOFF_M
}

/// The point of a site in the world.
pub fn site_point(engine: &Engine, site: Site) -> Result<Point> {
    engine
        .site(&site.model_site())
        .with_context(|| format!("The workcell has no site {site}"))
}

/// The ready pose of a new composed workcell: the tool before the table,
/// on the first arm branch that reaches the workcell's survey transfer
/// (the table to the middle oven shelf, or to the rack) by its direct
/// moves. A layout that blocks each direct move gets the first branch with
/// a clear ready pose; its operations then search their paths.
pub fn ready_pose(
    engine: &mut Engine,
    layout: &WorkcellLayout,
) -> Result<Result<ReadyPose, Outcome>> {
    let table = site_point(engine, Site::Table)?;
    let target = table + Point::from(GRASP_OFFSET) + Point::new(-0.25, 0., 0.025);
    let survey = if layout.oven.is_some() {
        Some(Site::Oven(3))
    } else if layout.rack.is_some() {
        Some(Site::Rack(1))
    } else {
        None
    };
    let phases = match survey {
        Some(site) => {
            let to = site_point(engine, site)?;
            transfer_phases(target, false, table, Site::Table, to, site).phases
        }
        None => vec![Phase::new(PhaseKind::Settle, target, 0.5, Grip::Open)],
    };
    let seeds = start_seeds(engine);
    let limit = engine.work() + SOLVER_BUDGET;
    // An articulated door is open when a transfer enters the oven.
    let door = engine.door_target().map(|_| 100_f64.to_radians());
    let supports = [
        Site::Table.supports(),
        survey.unwrap_or(Site::Table).supports(),
    ];
    let mut planner = Planner::new(engine, door, limit, supports);
    let mut clear = None;
    for seed in seeds {
        let Some(angles) = planner.reach(target, seed) else {
            continue;
        };
        if planner.walk(&phases, angles, true)?.is_ok() {
            return Ok(Ok((angles, target.into())));
        }
        if clear.is_none() && planner.clear(&angles) {
            clear = Some(angles);
        }
    }
    Ok(clear
        .map(|angles| (angles, target.into()))
        .ok_or(Outcome::Failed {
            step: 0,
            reason: Failure::Unreachable,
            tray_disposition: Disposition::Unknown,
            margins: None,
        }))
}

/// The plan of a composed workcell's intents: door moves, then the
/// transfer with its direct moves, or with a searched path for each move
/// that the layout blocks (`planner.rs`).
pub(crate) fn plan(
    engine: &mut Engine,
    binding: &Binding,
    start: &Start,
    limit: u64,
) -> Result<Result<(Vec<Phase>, planner::Report), Failure>> {
    let Start::Intents {
        angles,
        previous_target,
        retreated,
        tray,
        intents,
    } = start
    else {
        anyhow::bail!("A composed workcell starts from intents");
    };
    let Work::Transfer { doors, transfer } = work(intents)? else {
        anyhow::bail!("A transfer workcell does not pour a schedule");
    };
    let began = engine.work();
    let from = Point::from(*previous_target);
    let door_from = engine.door_target();
    let mut phases = match door_from {
        Some(angle) => door_phases(from, angle, &doors, transfer.is_none()),
        None => Vec::new(),
    };
    let mut report = planner::Report::default();
    let Some((source, _, destination)) = transfer else {
        phases.insert(0, Phase::new(PhaseKind::Settle, from, 0.5, Grip::Open));
        return Ok(Ok((phases, report)));
    };
    let to = site_point(engine, destination)?;
    let scripted = transfer_phases(
        from,
        *retreated,
        Point::from(*tray),
        source,
        to,
        destination,
    );
    // The door phases follow the first settle; the two moves shift by them.
    let shift = phases.len();
    let mut all = scripted.phases;
    all.splice(1..1, phases);
    let mut moves = [
        (
            "free",
            scripted.free.start + shift..scripted.free.end + shift,
        ),
        (
            "carry",
            scripted.carry.start + shift..scripted.carry.end + shift,
        ),
    ];
    let mut searched = [false; 2];
    // The seed of a search: the cell's model, the intents and the move.
    let identity = serde_json::to_string(intents)?;
    let supports = [source.supports(), destination.supports()];
    let mut planner = Planner::new(engine, doors.last().copied().or(door_from), limit, supports);
    loop {
        let (index, reason) = match planner.walk(&all, *angles, true)? {
            Ok(_) => break,
            Err(blocked) => blocked,
        };
        eprintln!(
            "{}",
            serde_json::json!({"kind": "plan-blocked", "phase": all[index].kind.label(), "index": index, "reason": reason})
        );
        // The carrier does not fit where it comes down.
        let reason = if all[index].scan == Scan::Placed && reason == Failure::Collision {
            Failure::DestinationBlocked
        } else {
            reason
        };
        let Some(which) = (0..2).find(|which| moves[*which].1.contains(&index)) else {
            return Ok(Err(reason));
        };
        if searched[which] {
            // The searched path does not hold in the check of the plan.
            return Ok(Err(Failure::Unreachable));
        }
        let (name, range) = moves[which].clone();
        searched[which] = true;
        // The arm's configuration where the blocked move starts.
        let at = match planner.walk(&all[..range.start], *angles, true)? {
            Ok(at) => at,
            Err((_, reason)) => return Ok(Err(reason)),
        };
        let seed = digest(format!("{}:{identity}:{name}", binding.request.model_hash).as_bytes());
        let seed = u64::from_str_radix(&seed[..16], 16)?;
        let (found, search) = planner.search(&all, range.clone(), at, seed, name, reason)?;
        report.searches.push(search);
        let Some(found) = found else {
            return Ok(Err(Failure::Unreachable));
        };
        let grown = found.len() as isize - range.len() as isize;
        all.splice(range.clone(), found);
        for (_, other) in &mut moves {
            if other.start >= range.end {
                other.start = (other.start as isize + grown) as usize;
                other.end = (other.end as isize + grown) as usize;
            } else if other.start == range.start {
                other.end = (other.end as isize + grown) as usize;
            }
        }
    }
    report.solver_steps = engine.work() - began;
    Ok(Ok((all, report)))
}

/// The phases of a saved plan of a composed workcell.
pub(crate) fn saved_phases(plan: &[PhasePlan]) -> Result<Vec<Phase>> {
    plan.iter()
        .map(|phase| {
            let kind =
                PhaseKind::from_label(&phase.name).context("Unknown phase in a saved plan")?;
            ensure!(
                phase.position.iter().all(|value| value.is_finite())
                    && phase.seconds.is_finite()
                    && phase.seconds > 0.
                    && phase.seconds <= 600.
                    && phase
                        .door
                        .is_none_or(|door| door.iter().all(|angle| angle.is_finite()))
                    && phase.door.is_some()
                        == matches!(kind, PhaseKind::OpenDoor | PhaseKind::DoorSettled),
                "Invalid phase in a saved plan"
            );
            Ok(Phase {
                kind,
                position: Point::from(phase.position),
                seconds: phase.seconds,
                grip: match (phase.closed, phase.carrying) {
                    (_, true) => Grip::Carrying,
                    (true, false) => Grip::Closed,
                    (false, false) => Grip::Open,
                },
                scan: Scan::Local,
                door: phase.door,
            })
        })
        .collect()
}
