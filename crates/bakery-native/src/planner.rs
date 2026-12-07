//! Collision-aware motion of a composed workcell (Plan 107 Phase 5; D20).
//!
//! An operation first tries its direct move: the scripted targets, followed
//! by damped-least-squares inverse kinematics with a contact probe at each
//! interpolated target. When the layout blocks a move (an obstacle, another
//! carrier, the oven body), the planner searches a path for that move with
//! RRT-Connect over arm configurations, then shortens it, then gives each
//! straight part a smooth time law.
//!
//! The tool stays level in the search, as it does in every scripted move:
//! the grip holds a carried tray only within 5° (`lost-grasp`). Each
//! extension of a tree is therefore a straight step of the grasp point,
//! solved by the same inverse kinematics from the configuration of the node
//! it starts at. A node is an arm configuration; two trees join only where
//! their configurations agree.
//!
//! Every pose that the planner checks is one probe of the transfer world,
//! and every probe and every solver iteration counts against the solver
//! budget of the operation. The seed of the search comes from the cell's
//! model and the operation's intents, so the same operation plans the same
//! path in every process.
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};

use crate::{
    artifact::Failure,
    native::{Contact, Engine, Point, ProbeTray},
    transfer::{Grip, Phase, PhaseKind, Scan, is_oven_door},
};

/// The most nodes of both trees of one search, and the most shortcut tries.
pub const MAX_NODES: usize = 4_000;
pub const MAX_SHORTCUT_TRIES: usize = 200;
/// A search starts from this many seeds at most. They share the two bounds.
const SEARCH_ATTEMPTS: usize = 4;
/// A searched path stays this far from each box obstacle. The direct move
/// and the check of the final plan need half of it: the servos follow a
/// target within a few millimetres.
pub const SEARCH_CLEARANCE_M: f64 = 0.020;
pub const WALK_CLEARANCE_M: f64 = 0.010;
/// The margin of a second walk of a searched path (its configurations and
/// its shortcuts): a node at the edge of the search margin still holds.
const RECHECK_CLEARANCE_M: f64 = 0.015;
/// A carried tray may graze a support of its source or of its destination
/// this deep on a move between them, as the execution allows. The direct
/// rack transfer of the baked UR5e cell passes the edge of its table 8 mm
/// deep in its plan; a deeper contact blocks the move.
const GRAZE_M: f64 = 0.010;
/// One extension of a tree, and the distance between two probes on it.
const EXTEND_M: f64 = 0.08;
const PROBE_M: f64 = 0.02;
/// Two configurations at one grasp point agree within this, in radians.
const SAME_BRANCH_RAD: f64 = 0.02;
/// A probe step that turns a joint farther than this changed the branch
/// of the inverse kinematics.
const BRANCH_JUMP_RAD: f64 = 0.5;
/// The mean speed of the grasp point on a searched part, and the share of
/// each rated joint speed that its time law may use.
const CARRY_SPEED_MPS: f64 = 0.12;
const FREE_SPEED_MPS: f64 = 0.20;
const RATED_SPEED_SHARE: f64 = 0.5;
/// The peak of the quintic blend's rate, for a move of one second.
const BLEND_PEAK: f64 = 1.875;

/// What one path search did, for the reply of its operation.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Search {
    /// The move that the layout blocked: `free` (the empty tool to the
    /// source) or `carry` (the carrier to the destination).
    pub blocked: String,
    /// Why the direct move failed.
    pub reason: Failure,
    pub nodes: usize,
    pub shortcut_tries: usize,
    pub shortcuts: usize,
    /// The poses that the search probed for a collision.
    pub checks: u64,
    /// The straight parts of the path that the arm follows.
    pub parts: usize,
}

/// How an operation planned its motion.
#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Report {
    /// The path searches of the operation; none when each direct move is clear.
    pub searches: Vec<Search>,
    /// The solver steps of the planning: inverse kinematics and probes.
    pub solver_steps: u64,
}

/// A deterministic generator (SplitMix64).
struct Random(u64);

impl Random {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }

    /// A value in [0, 1).
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1_u64 << 53) as f64
    }

    fn below(&mut self, bound: usize) -> usize {
        (self.next() % bound as u64) as usize
    }
}

/// The contacts of a probe that the planned pose does not allow.
/// `supports` names the geometry that may touch the carried tray, as in
/// the execution: the supports of its source and of its destination on
/// the move between them, and of its destination where it comes down.
fn refused(contacts: &[Contact], scan: Scan, supports: &[[String; 2]; 2]) -> Option<Failure> {
    let supports = match scan {
        Scan::Placed => &supports[1..],
        Scan::Local | Scan::Clear | Scan::Carried => &supports[..],
    };
    for contact in contacts {
        let tray = contact.first_is_tray || contact.second_is_tray;
        let clamp = contact.first.starts_with("clamp_") || contact.second.starts_with("clamp_");
        let carried = tray && matches!(scan, Scan::Carried | Scan::Placed);
        if !(contact.involves_arm || clamp || carried) {
            // Two parts of the layout that rest on each other.
            continue;
        }
        if carried && !contact.involves_arm {
            let other = if contact.first_is_tray {
                contact.second
            } else {
                contact.first
            };
            // The grip on the carrier, or a support that it leaves or reaches.
            if clamp || supports.iter().flatten().any(|name| name == other) {
                continue;
            }
        }
        if tray && scan == Scan::Local {
            continue;
        }
        if is_oven_door(contact.first) || is_oven_door(contact.second) {
            return Some(Failure::DoorObstructed);
        }
        return Some(Failure::Collision);
    }
    None
}

/// The planner's view of the world for one operation.
pub struct Planner<'a> {
    engine: &'a mut Engine,
    /// The angle that the door has when the transfer starts.
    door: Option<f64>,
    /// The work count at which the operation's solver budget ends.
    limit: u64,
    checks: u64,
    /// The supports of the carrier's source and of its destination.
    supports: [[String; 2]; 2],
}

struct Node {
    angles: [f64; 6],
    point: Point,
    parent: Option<usize>,
}

enum Extended {
    Reached(usize),
    Advanced(usize),
    Trapped,
}

fn farthest(first: &[f64; 6], second: &[f64; 6]) -> f64 {
    first
        .iter()
        .zip(second)
        .map(|(a, b)| (a - b).abs())
        .fold(0., f64::max)
}

impl<'a> Planner<'a> {
    pub fn new(
        engine: &'a mut Engine,
        door: Option<f64>,
        limit: u64,
        supports: [[String; 2]; 2],
    ) -> Self {
        Self {
            engine,
            door,
            limit,
            checks: 0,
            supports,
        }
    }

    fn budget(&self) -> Result<()> {
        ensure!(
            self.engine.work() < self.limit,
            "Planning exceeded its solver-step budget"
        );
        Ok(())
    }

    /// Whether the arm may be at `angles` in a phase with this grip and
    /// scan: no contact of the arm, the tool or a carried tray, the margin
    /// to each box obstacle, and the load within the actuators.
    fn pose(&mut self, angles: &[f64; 6], grip: Grip, scan: Scan, margin: f64) -> Option<Failure> {
        self.checks += 1;
        let tray = match scan {
            Scan::Local => ProbeTray::Hidden,
            Scan::Clear => ProbeTray::Live,
            Scan::Carried | Scan::Placed => ProbeTray::Carried,
        };
        let contacts = self
            .engine
            .probe_pose(angles, grip.closed(), tray, self.door);
        if let Some(reason) = refused(&contacts, scan, &self.supports) {
            return Some(reason);
        }
        match scan {
            Scan::Local => {}
            // The carrier comes down on its supports: nothing else is near.
            Scan::Placed => {}
            Scan::Clear | Scan::Carried => {
                let carried = scan == Scan::Carried;
                if (carried && self.engine.probe_tray_depth() > GRAZE_M)
                    || self.engine.probe_clearance(carried, margin) < margin
                {
                    return Some(Failure::Collision);
                }
            }
        }
        if !self.engine.probe_supports_load(grip.carrying()) {
            return Some(Failure::ActuatorLimit);
        }
        None
    }

    /// The arm's configuration at `target` from `seed`, if it reaches it.
    pub fn reach(&mut self, target: Point, seed: [f64; 6]) -> Option<[f64; 6]> {
        self.engine.solve_ik(target, seed)
    }

    /// Whether the empty arm is clear at `angles`.
    pub fn clear(&mut self, angles: &[f64; 6]) -> bool {
        self.pose(angles, Grip::Open, Scan::Clear, WALK_CLEARANCE_M)
            .is_none()
    }

    /// Follows the phases from `angles` by inverse kinematics, 40 targets a
    /// phase, with the check of each pose. Gives the angles at the end, or
    /// the phase that failed and why. With `continuous`, the first phase
    /// must continue from `angles`: no start pose is chosen. Without it,
    /// the arm starts where the solver puts it from `angles` (a failed arm
    /// can hold another orientation than its plan).
    pub fn walk(
        &mut self,
        phases: &[Phase],
        angles: [f64; 6],
        continuous: bool,
    ) -> Result<Result<[f64; 6], (usize, Failure)>> {
        let Some(start) = self.engine.solve_ik(phases[0].position, angles) else {
            return Ok(Err((0, Failure::Unreachable)));
        };
        if continuous && farthest(&start, &angles) >= 1e-3 {
            return Ok(Err((0, Failure::Unreachable)));
        }
        let mut angles = if continuous { angles } else { start };
        let mut previous = phases[0].position;
        for (index, phase) in phases.iter().enumerate() {
            if phase.door.is_some() {
                continue;
            }
            for sample in 0..40 {
                self.budget()?;
                let target = previous + (phase.position - previous) * (sample as f64 / 39.);
                let Some(next) = self.engine.solve_ik(target, angles) else {
                    return Ok(Err((index, Failure::Unreachable)));
                };
                angles = next;
                if let Some(reason) = self.pose(&angles, phase.grip, phase.scan, WALK_CLEARANCE_M) {
                    return Ok(Err((index, reason)));
                }
            }
            previous = phase.position;
        }
        Ok(Ok(angles))
    }

    /// Moves the grasp point straight from a configuration toward `goal`,
    /// by at most `reach` metres, with a probe every `PROBE_M`. Gives the
    /// configuration and the point at the end, or none when a probe fails.
    fn steer(
        &mut self,
        from: (&[f64; 6], Point),
        goal: Point,
        reach: f64,
        grip: Grip,
        scan: Scan,
        margin: f64,
    ) -> Result<Option<([f64; 6], Point)>> {
        let (mut angles, start) = (*from.0, from.1);
        let distance = (goal - start).norm();
        let length = distance.min(reach);
        if length < 1e-9 {
            return Ok(Some((angles, start)));
        }
        let end = start + (goal - start) * (length / distance);
        let steps = (length / PROBE_M).ceil().max(1.) as usize;
        for step in 1..=steps {
            self.budget()?;
            let target = start + (end - start) * (step as f64 / steps as f64);
            let Some(next) = self.engine.solve_ik(target, angles) else {
                return Ok(None);
            };
            if farthest(&next, &angles) > BRANCH_JUMP_RAD
                || self.pose(&next, grip, scan, margin).is_some()
            {
                return Ok(None);
            }
            angles = next;
        }
        Ok(Some((angles, end)))
    }

    fn extend(
        &mut self,
        tree: &mut Vec<Node>,
        target: Point,
        grip: Grip,
        scan: Scan,
    ) -> Result<Extended> {
        let mut nearest = 0;
        let mut best = f64::INFINITY;
        for (index, node) in tree.iter().enumerate() {
            let distance = (node.point - target).norm_squared();
            if distance < best {
                best = distance;
                nearest = index;
            }
        }
        let from = (&tree[nearest].angles, tree[nearest].point);
        let Some((angles, point)) =
            self.steer(from, target, EXTEND_M, grip, scan, SEARCH_CLEARANCE_M)?
        else {
            return Ok(Extended::Trapped);
        };
        if (point - tree[nearest].point).norm() < 1e-9 {
            return Ok(Extended::Reached(nearest));
        }
        tree.push(Node {
            angles,
            point,
            parent: Some(nearest),
        });
        let index = tree.len() - 1;
        Ok(if (point - target).norm() < 1e-9 {
            Extended::Reached(index)
        } else {
            Extended::Advanced(index)
        })
    }

    /// A configuration at the goal of a move, on the branch of `seed` if
    /// that branch reaches it clear, else on another branch.
    fn goal(
        &mut self,
        goal: Point,
        seed: [f64; 6],
        grip: Grip,
        scan: Scan,
    ) -> Result<Option<[f64; 6]>> {
        let mut seeds = vec![seed];
        for shoulder in [-1.5, 1.5, 0.] {
            for yaw in [0., 2.5, -2.5] {
                for elbow in [-2., 2.] {
                    for wrist in [-1.57, 1.57] {
                        seeds.push([yaw, shoulder, elbow, -1.5, wrist, -1.57]);
                    }
                }
            }
        }
        for seed in seeds {
            self.budget()?;
            if let Some(angles) = self.engine.solve_ik(goal, seed)
                && self.pose(&angles, grip, scan, SEARCH_CLEARANCE_M).is_none()
            {
                return Ok(Some(angles));
            }
        }
        Ok(None)
    }

    /// Searches a path of the grasp point from `start` to `goal` with
    /// RRT-Connect. Gives the points after the start, with the goal last,
    /// and the node count; none when the bound `nodes` ends the search or
    /// the goal has no clear pose (then with no node).
    fn connect(
        &mut self,
        start: ([f64; 6], Point),
        goal: Point,
        grip: Grip,
        scan: Scan,
        random: &mut Random,
        nodes: usize,
    ) -> Result<(Option<Vec<Point>>, usize)> {
        let Some(goal_angles) = self.goal(goal, start.0, grip, scan)? else {
            return Ok((None, 0));
        };
        let limits = *self.engine.limits();
        let mut trees = [
            vec![Node {
                angles: start.0,
                point: start.1,
                parent: None,
            }],
            vec![Node {
                angles: goal_angles,
                point: goal,
                parent: None,
            }],
        ];
        // The tree that grows toward a sample: 0 from the start, 1 from the goal.
        let mut growing = 0;
        while trees[0].len() + trees[1].len() < nodes {
            let sample: [f64; 6] = std::array::from_fn(|joint| {
                let (lower, upper) = limits[joint];
                lower + (upper - lower) * random.unit()
            });
            let target = self.engine.grasp_at(&sample);
            let [first, second] = &mut trees;
            let (grow, other) = if growing == 0 {
                (first, second)
            } else {
                (second, first)
            };
            let reached = match self.extend(grow, target, grip, scan)? {
                Extended::Trapped => None,
                Extended::Reached(index) | Extended::Advanced(index) => Some(index),
            };
            if let Some(index) = reached {
                let (wanted, at) = (grow[index].angles, grow[index].point);
                // The other tree grows toward the new node until it joins it.
                let joined = loop {
                    if grow.len() + other.len() >= nodes {
                        break None;
                    }
                    match self.extend(other, at, grip, scan)? {
                        Extended::Trapped => break None,
                        Extended::Advanced(_) => {}
                        Extended::Reached(end) => {
                            break (farthest(&other[end].angles, &wanted) < SAME_BRANCH_RAD)
                                .then_some(end);
                        }
                    }
                };
                if let Some(end) = joined {
                    let chain = |tree: &[Node], mut node: usize| {
                        let mut points = vec![tree[node].point];
                        while let Some(parent) = tree[node].parent {
                            points.push(tree[parent].point);
                            node = parent;
                        }
                        points
                    };
                    let (from_start, from_goal) = if growing == 0 {
                        (chain(grow, index), chain(other, end))
                    } else {
                        (chain(other, end), chain(grow, index))
                    };
                    // From the start to the joint, then on to the goal.
                    let mut path: Vec<Point> = from_start.into_iter().rev().skip(1).collect();
                    path.extend(from_goal.into_iter().skip(1));
                    let nodes = trees[0].len() + trees[1].len();
                    return Ok((Some(path), nodes));
                }
            }
            growing = 1 - growing;
        }
        Ok((None, trees[0].len() + trees[1].len()))
    }

    /// The configuration at each point of a path, by the walk that the arm
    /// makes; none when a part is not clear.
    fn configurations(
        &mut self,
        start: ([f64; 6], Point),
        path: &[Point],
        grip: Grip,
        scan: Scan,
    ) -> Result<Option<Vec<[f64; 6]>>> {
        let mut found = Vec::with_capacity(path.len());
        let mut from = start;
        for point in path {
            let Some(next) = self.steer(
                (&from.0, from.1),
                *point,
                f64::INFINITY,
                grip,
                scan,
                RECHECK_CLEARANCE_M,
            )?
            else {
                return Ok(None);
            };
            found.push(next.0);
            from = next;
        }
        Ok(Some(found))
    }

    /// Replaces the blocked move `range` of `phases` by a searched path.
    /// `angles` is the arm at the start of the move. Gives the new phases
    /// of the move, or none when the search finds no path. A path that
    /// does not hold in the walk of the plan is searched again from the
    /// next seed; the tries share the node and shortcut bounds.
    #[allow(clippy::too_many_arguments)]
    pub fn search(
        &mut self,
        phases: &[Phase],
        range: std::ops::Range<usize>,
        angles: [f64; 6],
        seed: u64,
        blocked: &str,
        reason: Failure,
    ) -> Result<(Option<Vec<Phase>>, Search)> {
        let checks = self.checks;
        let last = &phases[range.end - 1];
        let start = (angles, phases[range.start - 1].position);
        let mut report = Search {
            blocked: blocked.into(),
            reason,
            nodes: 0,
            shortcut_tries: 0,
            shortcuts: 0,
            checks: 0,
            parts: 0,
        };
        let mut found = None;
        for attempt in 0..SEARCH_ATTEMPTS {
            let mut random = Random(seed.wrapping_add(attempt as u64));
            let planned = self.attempt(
                start,
                last,
                MAX_NODES - report.nodes,
                &mut random,
                &mut report,
            )?;
            let stage = match planned {
                Ok(planned) => {
                    found = Some(planned);
                    break;
                }
                Err(stage) => stage,
            };
            eprintln!(
                "{}",
                serde_json::json!({"kind": "search-retry", "blocked": blocked, "attempt": attempt, "stage": stage, "nodes": report.nodes})
            );
            // No clear pose at the goal, or no node left: a new seed finds
            // no more.
            if stage == "goal" || report.nodes + 2 > MAX_NODES {
                break;
            }
        }
        report.parts = found.as_ref().map_or(0, Vec::len);
        report.checks = self.checks - checks;
        Ok((found, report))
    }

    /// One search from one seed: the path, its shortcuts, its time law and
    /// the check of the walk. Gives the phases, or the stage that failed.
    fn attempt(
        &mut self,
        start: ([f64; 6], Point),
        last: &Phase,
        nodes: usize,
        random: &mut Random,
        report: &mut Search,
    ) -> Result<Result<Vec<Phase>, &'static str>> {
        let (grip, scan) = (last.grip, last.scan);
        let (path, grown) = self.connect(start, last.position, grip, scan, random, nodes)?;
        report.nodes += grown;
        let Some(mut path) = path else {
            return Ok(Err(if grown == 0 { "goal" } else { "nodes" }));
        };
        let Some(mut configurations) = self.configurations(start, &path, grip, scan)? else {
            return Ok(Err("path"));
        };
        // Shortcuts: a straight part between two points of the path that
        // ends in the configuration the path has there. Point 0 is the
        // start of the move; point i > 0 is path[i - 1].
        for _ in 0..MAX_SHORTCUT_TRIES / SEARCH_ATTEMPTS {
            if path.len() < 2 {
                break;
            }
            report.shortcut_tries += 1;
            let first = random.below(path.len());
            let choices = path.len() - first - 1;
            if choices == 0 {
                continue;
            }
            let second = first + 2 + random.below(choices);
            let from = if first == 0 {
                start
            } else {
                (configurations[first - 1], path[first - 1])
            };
            let Some((end, _)) = self.steer(
                (&from.0, from.1),
                path[second - 1],
                f64::INFINITY,
                grip,
                scan,
                RECHECK_CLEARANCE_M,
            )?
            else {
                continue;
            };
            if farthest(&end, &configurations[second - 1]) >= SAME_BRANCH_RAD {
                continue;
            }
            path.drain(first..second - 1);
            configurations.drain(first..second - 1);
            report.shortcuts += 1;
        }
        // A smooth time law for each straight part: the quintic blend of the
        // transfer controller, slow enough for the grasp point and for each
        // joint's rated speed.
        let speed = if grip.carrying() {
            CARRY_SPEED_MPS
        } else {
            FREE_SPEED_MPS
        };
        let mut planned = Vec::with_capacity(path.len() + 1);
        // The walk of the plan starts where the move starts.
        planned.push(Phase::new(PhaseKind::Settle, start.1, 0.5, grip).scan(scan));
        let mut from = start;
        for (index, point) in path.iter().enumerate() {
            let seconds = self.seconds(from, *point, speed)?;
            let kind = if index + 1 == path.len() {
                last.kind
            } else {
                PhaseKind::Via
            };
            planned.push(Phase::new(kind, *point, seconds, grip).scan(scan));
            from = (configurations[index], *point);
        }
        if self.walk(&planned, start.0, true)?.is_err() {
            return Ok(Err("walk"));
        }
        planned.remove(0);
        Ok(Ok(planned))
    }

    /// The time of one straight part, rounded up to a tenth of a second.
    fn seconds(&mut self, from: ([f64; 6], Point), to: Point, speed: f64) -> Result<f64> {
        let length = (to - from.1).norm();
        let mut seconds = (length / speed).max(1.);
        let mut angles = from.0;
        // The fastest turn of each joint along the part, for a unit of the
        // part's parameter.
        const SAMPLES: usize = 40;
        for sample in 1..=SAMPLES {
            self.budget()?;
            let target = from.1 + (to - from.1) * (sample as f64 / SAMPLES as f64);
            let Some(next) = self.engine.solve_ik(target, angles) else {
                break;
            };
            for joint in 0..6 {
                if let Some(rated) = self.engine.ratings().rated_speed(joint) {
                    let rate = (next[joint] - angles[joint]).abs() * SAMPLES as f64;
                    seconds = seconds.max(BLEND_PEAK * rate / (RATED_SPEED_SHARE * rated));
                }
            }
            angles = next;
        }
        Ok((seconds * 10.).ceil() / 10.)
    }
}
