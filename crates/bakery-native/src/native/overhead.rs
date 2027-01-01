//! Two inverted FR10s, independent payloads and a passive oven in one MuJoCo world.
//! The input contains 500 Hz setpoints. Only simulated state goes to the viewer.
use super::{Point, point, pose, required};
use crate::{
    artifact::read_json,
    assets::{Assets, TrayHeat},
    mj::{Data, Model, Object},
};
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};

const HZ: usize = 4000;
const FRAME_HZ: usize = 100;
const STRIDE: usize = HZ / 500;
const END: usize = 39 * HZ + HZ / 2;
const DT: f64 = 1.0 / HZ as f64;
const AXES: [&str; 7] = ["rail", "j1", "j2", "j3", "j4", "j5", "j6"];
const ARMS: [&str; 2] = ["loader", "unloader"];
const LOADS: [&str; 2] = ["fresh", "baked"];
const SHELF: [&str; 2] = [
    "mbco4_rail_3_left_ledge_col",
    "mbco4_rail_3_right_ledge_col",
];

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "kebab-case")]
pub enum Scenario {
    Exchange,
    WristConflict,
    MissedPickup,
    RetryPickup,
    HotTray,
    HotOffset,
    UnevenHeat,
    #[serde(rename = "cycle-1")]
    Cycle1,
    #[serde(rename = "cycle-12")]
    Cycle12,
    WarpedTab,
    BentTab,
    BlockedView,
    MissedLatch,
    CarriageConflict,
    CloseCarriages,
    LowRack,
    MissingRack,
    HeavyTray,
    LowFriction,
    SlippingTray,
    OffCentre,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Command {
    Start { scenario: Scenario },
    Advance { steps: usize },
    Close,
}

#[derive(Serialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum Reply {
    Started {
        total_steps: usize,
        hz: usize,
        model_hash: String,
    },
    Running {
        step: usize,
        frames: Vec<Frame>,
    },
    Completed {
        step: usize,
        frames: Vec<Frame>,
        report: Report,
    },
    Stopped {
        step: usize,
        frames: Vec<Frame>,
        reason: String,
    },
    Closed,
}

#[derive(Deserialize)]
struct Setup {
    hz: usize,
    loader: Vec<[f64; 8]>,
    unloader: Vec<[f64; 8]>,
    velocity: [f64; 7],
    targets: Targets,
    empty_tin: EmptyTin,
    depth_gain: [f64; 7],
    rack_gain: [f64; 7],
    hot: HeatedTray,
    uneven: HeatedTray,
    cooling: Cooling,
    cycles: [ColdShape; 12],
}
#[derive(Deserialize)]
struct HeatedTray {
    temperatures: [f64; 3],
    offset: f64,
}
#[derive(Deserialize)]
struct Cooling {
    room: f64,
    specific_heat: f64,
    deck_area: [f64; 3],
    rim_area: [f64; 3],
    rim_fraction: [f64; 3],
    deck_link: f64,
    rim_link: [f64; 3],
    air_still: f64,
    air_motion: f64,
    rack_link: f64,
    rack_capacity: f64,
    rack_air: f64,
    bend_per_k: f64,
    across_link: f64,
}

#[derive(Serialize, Deserialize, Default, Clone, Copy)]
struct ColdShape {
    bend: [f64; 2],
    twist: [f64; 2],
}

#[derive(Serialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
struct ThermalFrame {
    deck_c: [f64; 3],
    rim_c: [f64; 3],
    rack_c: f64,
    free_bend: [f64; 2],
    free_twist: [f64; 2],
    set_bend: [f64; 2],
    set_twist: [f64; 2],
}

struct TrayCooling {
    settings: Cooling,
    deck_capacity: [f64; 3],
    rim_capacity: [f64; 3],
    rack_impulse: [[f64; 3]; 2],
    deck: [[f64; 3]; 2],
    rim: [[f64; 3]; 2],
    cycles: Vec<ColdShape>,
    previous: Point,
    state: ThermalFrame,
}

impl TrayCooling {
    fn new(
        model: &Model,
        arm: &Arm,
        settings: Cooling,
        initial: [f64; 3],
        cycles: Vec<ColdShape>,
    ) -> Self {
        let cold = cycles.last().copied().unwrap_or_default();
        let sections = [arm.ends[0], arm.bodies[0], arm.ends[1]];
        let capacity = sections.map(|body| model.body_mass()[body] * settings.specific_heat / 2.);
        let rim_capacity = std::array::from_fn(|i| capacity[i] * settings.rim_fraction[i]);
        Self {
            state: ThermalFrame {
                deck_c: initial,
                rim_c: initial,
                rack_c: settings.room,
                free_bend: arm.bend.map(|pos| model.qpos_spring()[pos]),
                free_twist: arm.twist.map(|pos| model.qpos_spring()[pos]),
                set_bend: cold.bend,
                set_twist: cold.twist,
            },
            settings,
            deck_capacity: std::array::from_fn(|i| capacity[i] - rim_capacity[i]),
            rim_capacity,
            rack_impulse: [[0.; 3]; 2],
            deck: [initial; 2],
            rim: [initial; 2],
            cycles,
            previous: Point::zeros(),
        }
    }

    fn advance(&mut self, position: Point, weight: f64) {
        const INTERVAL: f64 = 1. / FRAME_HZ as f64;
        let speed = (position - self.previous).norm() / INTERVAL;
        self.previous = position;
        let impulse = std::mem::take(&mut self.rack_impulse);
        let travel = (-position.y - 0.198).max(position.x.abs() - 0.25);
        if travel <= -0.15 {
            return;
        }
        let p = &self.settings;
        let state = &mut self.state;
        let air = p.air_still + p.air_motion * speed.sqrt();
        let before = self.deck;
        let mut rack_power = p.rack_air * (p.room - state.rack_c);
        let mut angles = [[0.; 2]; 2];
        for side in 0..2 {
            let deck = before[side];
            for (i, (start, length)) in [(0.15, 0.095), (0.055, 0.11), (-0.055, 0.095)]
                .into_iter()
                .enumerate()
            {
                let exposed = ((travel + start) / length).clamp(0., 1.);
                let rim = self.rim[side][i];
                let edge = (deck[i] - rim) * p.rim_link[i] / 2.;
                let rack =
                    (deck[i] - state.rack_c) * p.rack_link * impulse[side][i] / (weight * INTERVAL);
                rack_power += rack;
                let mut power =
                    (p.room - deck[i]) * air * exposed * p.deck_area[i] / 2. - edge - rack;
                power += (before[1 - side][i] - deck[i]) * p.across_link;
                if i > 0 {
                    power += (deck[i - 1] - deck[i]) * p.deck_link / 2.;
                }
                if i < 2 {
                    power += (deck[i + 1] - deck[i]) * p.deck_link / 2.;
                }
                self.deck[side][i] += INTERVAL * power / self.deck_capacity[i];
                let rim_loss = (rim - p.room) * air * exposed * p.rim_area[i] / 2.;
                self.rim[side][i] += INTERVAL * (edge - rim_loss) / self.rim_capacity[i];
            }
            let [front, centre, rear] =
                std::array::from_fn(|i| self.deck[side][i] - self.rim[side][i]);
            angles[side] =
                [-(front + centre), rear + centre].map(|delta| 0.5 * p.bend_per_k * delta);
        }
        state.rack_c += INTERVAL * rack_power / p.rack_capacity;
        state.deck_c = std::array::from_fn(|i| (self.deck[0][i] + self.deck[1][i]) / 2.);
        state.rim_c = std::array::from_fn(|i| (self.rim[0][i] + self.rim[1][i]) / 2.);
        let [left, right] = angles;
        state.free_bend = std::array::from_fn(|i| (left[i] + right[i]) / 2.);
        state.free_twist = std::array::from_fn(|i| (left[i] - right[i]) * [-0.095, 0.095][i] / 0.4);
    }
}
#[derive(Deserialize)]
struct EmptyTin {
    mass: f64,
    height: f64,
    inertia: [f64; 3],
}
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Targets {
    oven: [f64; 3],
    rack: [f64; 3],
}

#[derive(Serialize)]
pub struct Frame {
    thermal: Option<ThermalFrame>,
    oven: [f64; 3],
    recovery: Recovery,
    loader: ArmFrame,
    unloader: ArmFrame,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ArmFrame {
    trim: f64,
    trim_target: f64,
    trim_torque_nm: f64,
    pad_force_n: [f64; 2],
    compression: [f64; 2],
    shear: [f64; 2],
    bend: [f64; 2],
    twist: [f64; 2],
    sensed_lift_n: f64,
    tab_drop_mm: f64,
    source_force_n: f64,
    lift_n: f64,
    assist_n: f64,
    roll_torque_nm: f64,
    support_n: [f64; 2],
    rail: f64,
    angles: [f64; 6],
    jaws: [f64; 2],
    poses: [[f64; 7]; 4],
    tilt: f64,
}
#[derive(Serialize, Default, Clone, Copy)]
#[serde(rename_all = "camelCase")]
struct ArmReport {
    placement_error_mm: f64,
    peak_tilt_deg: f64,
    max_tin_shift_mm: f64,
    peak_support_n: f64,
    peak_effort_ratio: f64,
    peak_speed_ratio: f64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    cycles: Vec<ColdShape>,
    physics_hz: usize,
    steps: usize,
    min_arm_distance_mm: f64,
    peak_door_deg: f64,
    peak_latch_deg: f64,
    closed_door_deg: f64,
    loader: ArmReport,
    unloader: ArmReport,
}

struct Joint {
    pos: usize,
    dof: usize,
}
impl Joint {
    fn bind(model: &Model, name: &str) -> Result<Self> {
        let id = required(model, Object::Joint, name, "overhead")?;
        Ok(Self {
            pos: model.jnt_qposadr()[id] as usize,
            dof: model.jnt_dofadr()[id] as usize,
        })
    }
}

struct Axis {
    joint: Joint,
    actuator: usize,
    speed: f64,
    effort: f64,
    kp: f64,
    kv: f64,
    command: f64,
    filtered: f64,
}
struct Grasp {
    close: usize,
    hold: usize,
    release: usize,
}
// Resolved forces from the most recent completed solver step. mj_step1 has
// contact geometry for this pose, but no solved forces for the new step yet.
#[derive(Default)]
struct Forces {
    pads: [f64; 2],
    source: [f64; 2],
    lift: f64,
    roll_torque: f64,
    support: [f64; 2],
}

const CONFIRM: usize = HZ * 40 / 1000;
const RELAX: usize = HZ * 90 / 1000;
const SEATED_TORQUE_NM: f64 = 0.12;

fn support_steps(previous: usize, [left, right]: [f64; 2], weight: f64, still: bool) -> usize {
    if still && left.min(right) >= 0.1 * weight && (left + right - weight).abs() < 0.1 * weight {
        previous + 1
    } else {
        0
    }
}

#[derive(Clone, Copy, Default)]
struct Reading {
    lift: f64,
    drop: f64,
}

struct GripSensor {
    tab: usize,
    state: u32,
    drift: f64,
    delay: [Reading; 5],
    previous_drop: [f64; 5],
    reading: Reading,
    projected_drop: f64,
}

impl GripSensor {
    fn sample(&mut self, data: &Data, pads: [usize; 2], lift: f64, carrying: bool, sample: usize) {
        // Three uniform draws give bounded noise with unit standard deviation.
        // The streams are independent of host batch size and replay speed.
        let mut noise = 0.;
        for _ in 0..3 {
            self.state = self.state.wrapping_mul(1664525).wrapping_add(1013904223);
            noise += f64::from(self.state) / 2147483648. - 1.;
        }
        if !carrying {
            self.reading = Reading::default();
            self.projected_drop = 0.;
            return;
        }
        // Measure relative motion at the pad faces, after their elastic travel.
        let [left, right] = pads;
        let mid = (point(data.geom_xpos(), left) + point(data.geom_xpos(), right)) * 0.5;
        let rotation = &data.geom_xmat()[9 * left..9 * left + 9];
        let up = Point::new(rotation[2], rotation[5], rotation[8]);
        let next = Reading {
            lift: lift + 1.2 * noise + self.drift * sample as f64 / 500.,
            drop: (mid - point(data.geom_xpos(), self.tab)).dot(&up),
        };
        // Five samples at 500 Hz give 10 ms of latency.
        self.reading = self.delay[0];
        self.delay.rotate_left(1);
        self.delay[4] = next;
        // Project downward travel over the 10 ms sensor delay and 20 ms
        // motor response. Only observed travel can stop the simulation.
        let change = (self.reading.drop - self.previous_drop[0]).max(0.);
        self.previous_drop.rotate_left(1);
        self.previous_drop[4] = self.reading.drop;
        self.projected_drop = self.projected_drop.max(self.reading.drop + 3. * change);
    }
}

struct RollGuide {
    position: usize,
    actuator: usize,
    torque: f64,
    aligned_steps: usize,
}

impl RollGuide {
    fn drive(&mut self, data: &mut Data, forces: &Forces, weight: f64, gap: f64, gripping: bool) {
        const PERIOD: f64 = DT * STRIDE as f64;
        const STEP: f64 = 0.035 * PERIOD;
        let measured = data.actuator_force()[self.actuator];
        self.torque += PERIOD / (0.012 + PERIOD) * (measured - self.torque);
        let target = &mut data.ctrl_mut()[self.actuator];
        if gripping && forces.pads[0].min(forces.pads[1]) >= 5. && gap > 0.043 && gap < 0.045 {
            // Only relieve torque while a surface takes load. In flight a
            // displaced centre of mass needs a sustained counter-moment.
            let supported = forces.source.iter().sum::<f64>() + forces.support.iter().sum::<f64>();
            let rate = -0.08 * self.torque * (supported / weight).min(1.);
            *target = (*target + PERIOD * rate.clamp(-0.035, 0.035)).clamp(-0.008, 0.008);
        } else if gap > 0.055 {
            // Clear the pocket before returning to centre.
            *target -= target.clamp(-STEP, STEP);
        }
    }
}

struct Arm {
    guide: RollGuide,
    forces: Forces,
    sensor: GripSensor,
    touch_steps: usize,
    assist: f64,
    pinched_steps: usize,
    source_steps: usize,
    seated_steps: usize,
    axes: Vec<Axis>,
    jaws: [Joint; 2],
    inserts: [usize; 2],
    shear: [usize; 2],
    pads: [usize; 2],
    jaw_motors: [usize; 2],
    tool: usize,
    bodies: [usize; 4],
    ends: [usize; 2],
    bend: [usize; 2],
    twist: [usize; 2],
    mass: f64,
    path: Vec<[f64; 8]>,
    grasps: Vec<Grasp>,
    carry: usize,
    destination: [f64; 3],
    tilt: f64,
    report: ArmReport,
}
impl Arm {
    fn bind(
        model: &Model,
        data: &mut Data,
        index: usize,
        path: Vec<[f64; 8]>,
        speed: [f64; 7],
        destination: [f64; 3],
    ) -> Result<Self> {
        let arm = ARMS[index];
        let load = LOADS[index];
        let mut axes = Vec::new();
        for (i, axis) in AXES.iter().enumerate() {
            let name = format!("{arm}_{axis}");
            let joint = Joint::bind(model, &name)?;
            let actuator = required(model, Object::Actuator, &name, "overhead")?;
            let command = path[0][i];
            data.qpos_mut()[joint.pos] = command;
            axes.push(Axis {
                joint,
                actuator,
                command,
                filtered: command,
                speed: speed[i],
                effort: model.actuator_forcerange()[actuator * 2 + 1],
                kp: model.actuator_gainprm()[actuator * 10],
                kv: -model.actuator_biasprm()[actuator * 10 + 2],
            });
        }
        let jaws = [
            Joint::bind(model, &format!("{arm}_jaw-1"))?,
            Joint::bind(model, &format!("{arm}_jaw1"))?,
        ];
        let inserts = [
            Joint::bind(model, &format!("{arm}_compression-1"))?.pos,
            Joint::bind(model, &format!("{arm}_compression1"))?.pos,
        ];
        let shear = [
            Joint::bind(model, &format!("{arm}_shear-1"))?.pos,
            Joint::bind(model, &format!("{arm}_shear1"))?.pos,
        ];
        let pads = [
            required(model, Object::Geom, &format!("{arm}_pad-1"), "overhead")?,
            required(model, Object::Geom, &format!("{arm}_pad1"), "overhead")?,
        ];
        let jaw_motors = [
            required(model, Object::Actuator, &format!("{arm}_jaw-1"), "overhead")?,
            required(model, Object::Actuator, &format!("{arm}_jaw1"), "overhead")?,
        ];
        let tool = required(model, Object::Body, &format!("{arm}_stage"), "overhead")?;
        let mut bodies = [0; 4];
        for (id, part) in bodies.iter_mut().zip(["tray", "pie0", "pie1", "pie2"]) {
            *id = required(model, Object::Body, &format!("{load}_{part}"), "overhead")?;
        }
        let ends = [
            required(model, Object::Body, &format!("{load}_front"), "overhead")?,
            required(model, Object::Body, &format!("{load}_rear"), "overhead")?,
        ];
        let bend = [
            Joint::bind(model, &format!("{load}_bend_front"))?.pos,
            Joint::bind(model, &format!("{load}_bend_rear"))?.pos,
        ];
        let twist = [
            Joint::bind(model, &format!("{load}_twist_front"))?.pos,
            Joint::bind(model, &format!("{load}_twist_rear"))?.pos,
        ];
        let mass = bodies
            .iter()
            .chain(&ends)
            .map(|&b| model.body_mass()[b])
            .sum();
        // Read jaw transitions from the same motion program as the arm targets.
        let mut grasps = Vec::new();
        let mut close = 0;
        let mut hold = 0;
        for (i, window) in path.windows(2).enumerate() {
            let [a, b] = [window[0][7], window[1][7]];
            if a == 0. && b > 0. {
                close = i * STRIDE;
            }
            if a < 1. && b == 1. {
                hold = (i + 1) * STRIDE;
            }
            if a == 1. && b < 1. {
                ensure!(close < hold && hold < i * STRIDE, "Invalid grasp sequence");
                grasps.push(Grasp {
                    close,
                    hold,
                    release: i * STRIDE,
                });
            }
        }
        ensure!(
            grasps.len() == if index == 0 { 3 } else { 1 },
            "Unexpected grasp count"
        );
        let [x, y, z] = destination;
        Ok(Self {
            forces: Forces::default(),
            guide: RollGuide {
                position: Joint::bind(model, &format!("{arm}_trim"))?.pos,
                actuator: required(model, Object::Actuator, &format!("{arm}_trim"), "overhead")?,
                torque: 0.,
                aligned_steps: 0,
            },
            sensor: GripSensor {
                tab: required(model, Object::Geom, &format!("{load}_tab_core"), "overhead")?,
                state: 191 + index as u32,
                drift: if index == 0 { 0.01 } else { -0.01 },
                delay: [Reading::default(); 5],
                previous_drop: [0.; 5],
                reading: Reading::default(),
                projected_drop: 0.,
            },
            touch_steps: 0,
            assist: 0.,
            pinched_steps: 0,
            source_steps: 0,
            seated_steps: 0,
            axes,
            jaws,
            inserts,
            shear,
            pads,
            jaw_motors,
            tool,
            bodies,
            ends,
            bend,
            twist,
            mass,
            path,
            grasps,
            carry: usize::from(index == 0),
            destination: [x, -z, y],
            tilt: 0.,
            report: ArmReport::default(),
        })
    }

    fn target(&self, tick: usize) -> [f64; 7] {
        let row = tick / STRIDE;
        let u = (tick % STRIDE) as f64 / STRIDE as f64;
        let a = &self.path[row];
        let b = &self.path[(row + 1).min(self.path.len() - 1)];
        std::array::from_fn(|i| a[i] + u * (b[i] - a[i]))
    }

    fn drive(&mut self, model: &Model, data: &mut Data, tick: usize, jac: &mut [f64]) {
        let target = self.target(tick);
        let prev = self.target(tick.saturating_sub(1));
        let next = self.target(tick + 1);
        // Apply the measured load at the combined mass centre of the free
        // tray and tins. The tool Jacobian includes the resulting wrist moment.
        if self.assist > 0. {
            let mut centre = Point::zeros();
            for &body in self.bodies.iter().chain(&self.ends) {
                centre += point(data.xipos(), body) * model.body_mass()[body];
            }
            centre /= self.mass;
            model.jac_point(data, centre.as_ref(), self.tool, jac);
        }
        for (i, axis) in self.axes.iter_mut().enumerate() {
            let max_step = axis.speed * DT;
            axis.command += (target[i] - axis.command).clamp(-max_step, max_step);
            axis.filtered += DT / (0.006 + DT) * (axis.command - axis.filtered);
            let velocity = ((next[i] - prev[i]) / (if tick == 0 { DT } else { 2. * DT }))
                .clamp(-axis.speed, axis.speed);
            let d = axis.joint.dof;
            let torque = data.qfrc_bias()[d] - data.qfrc_passive()[d]
                + self.assist * jac[2 * model.nv() + d];
            data.ctrl_mut()[axis.actuator] =
                axis.filtered + (torque + axis.kv * velocity) / axis.kp;
        }
        let gap = self.gap(data);
        if tick.is_multiple_of(STRIDE) {
            let carry = &self.grasps[self.carry];
            self.guide.drive(
                data,
                &self.forces,
                self.mass * 9.81,
                gap,
                (carry.close..carry.release).contains(&tick),
            );
        }
        let command = self.jaw_force(tick, gap);
        for motor in self.jaw_motors {
            data.ctrl_mut()[motor] = command;
        }
    }

    fn gap(&self, data: &Data) -> f64 {
        let q = data.qpos();
        0.076 - q[self.jaws[0].pos] - q[self.jaws[1].pos] + q[self.inserts[0]] + q[self.inserts[1]]
    }

    fn jaw_force(&self, tick: usize, gap: f64) -> f64 {
        if !self.closing(tick) {
            // Taper opening force rather than driving against the end stop.
            return (10000. * (gap - 0.076)).clamp(-90., 0.);
        }
        // Slow down near the 44 mm tab, then build squeeze through motor lag.
        let approach = (16. + 6000. * (gap - 0.044)).clamp(16., 88.);
        let carry = &self.grasps[self.carry];
        // Retain extra grip until set-down so the controller cannot hunt as slip slows.
        let squeeze = if (carry.close..carry.release).contains(&tick) {
            72. + 23. * ((self.sensor.projected_drop - 0.0001) / 0.00025).clamp(0., 1.)
        } else {
            95.
        };
        if (carry.hold..carry.release).contains(&tick) && self.seated_steps >= CONFIRM {
            // Lose support during the ramp and the next command restores squeeze.
            let progress = (self.seated_steps - CONFIRM) as f64 / RELAX as f64;
            return squeeze - (squeeze - 12.) * progress.min(1.);
        }
        approach.max(squeeze * (self.touch_steps as f64 * DT / 0.08).min(1.))
    }

    fn closing(&self, tick: usize) -> bool {
        self.grasps
            .iter()
            .any(|g| (g.close..g.release).contains(&tick))
    }

    fn observe(&mut self, forces: Forces, model: &Model, data: &Data, tick: usize) {
        let weakest = forces.pads[0].min(forces.pads[1]);
        if !self.closing(tick) {
            self.touch_steps = 0;
        } else if self.touch_steps > 0 || weakest >= 5. {
            self.touch_steps += 1;
        }
        let weight = self.mass * 9.81;
        let [left, right] = forces.support;
        let support = left + right;
        let residual = support - weight;
        let carry = &self.grasps[self.carry];
        let carrying = (carry.hold..carry.release).contains(&tick);
        if tick.is_multiple_of(STRIDE) {
            self.sensor
                .sample(data, self.pads, forces.lift, carrying, tick / STRIDE);
        }
        if carrying && support >= 0.88 * weight && self.tilt < 0.04 && weakest > 5. {
            // The seated tray must not feed back into a later grip on the latch.
            self.assist = (self.assist + DT * 30. * residual).clamp(0., 0.5 * weight);
        } else {
            // Filter contact impulses over 40 ms, with bounded acceleration headroom.
            let measured = self.sensor.reading.lift.clamp(0., 1.25 * weight);
            self.assist += DT / (0.04 + DT) * (measured - self.assist);
        }
        if weakest >= 40. {
            self.pinched_steps += 1;
        } else {
            self.pinched_steps = 0;
        }
        let aligned = self.guide.torque.abs() < SEATED_TORQUE_NM;
        if aligned && weakest >= 40. {
            self.guide.aligned_steps += 1;
        } else {
            self.guide.aligned_steps = 0;
        }
        let still = forces.lift.abs() < 0.1 * weight
            && self.tilt < 0.1
            && model.body_velocity(data, self.bodies[0])[5].abs() < 0.005;
        self.source_steps = support_steps(self.source_steps, forces.source, weight, still);
        self.seated_steps =
            support_steps(self.seated_steps, forces.support, weight, still && aligned);
        self.report.peak_support_n = self.report.peak_support_n.max(support);
        self.forces = forces;
    }

    fn frame(&self, data: &Data) -> ArmFrame {
        ArmFrame {
            trim: data.qpos()[self.guide.position],
            trim_target: data.ctrl()[self.guide.actuator],
            trim_torque_nm: self.guide.torque,
            pad_force_n: self.forces.pads,
            compression: self.inserts.map(|pos| data.qpos()[pos]),
            shear: self.shear.map(|pos| data.qpos()[pos]),
            bend: self.bend.map(|pos| data.qpos()[pos]),
            twist: self.twist.map(|pos| data.qpos()[pos]),
            sensed_lift_n: self.sensor.reading.lift,
            tab_drop_mm: self.sensor.reading.drop * 1000.,
            source_force_n: self.forces.source.iter().sum(),
            lift_n: self.forces.lift,
            assist_n: self.assist,
            roll_torque_nm: self.forces.roll_torque,
            support_n: self.forces.support,
            rail: data.qpos()[self.axes[0].joint.pos],
            angles: std::array::from_fn(|i| data.qpos()[self.axes[i + 1].joint.pos]),
            jaws: std::array::from_fn(|i| data.qpos()[self.jaws[i].pos]),
            poses: self.bodies.map(|id| pose(data, id)),
            tilt: self.tilt,
        }
    }

    fn check(&mut self, model: &Model, data: &Data, tick: usize, contact: &Grip) -> Result<()> {
        let tray = self.bodies[0];
        let rotation = &data.xmat()[9 * tray..9 * tray + 9];
        self.tilt = rotation[8].clamp(-1., 1.).acos().to_degrees();
        let gap = self.gap(data);
        let r = &mut self.report;
        r.peak_tilt_deg = r.peak_tilt_deg.max(self.tilt);
        ensure!(self.tilt <= 2., "Tray tilt exceeded 2 degrees");
        for a in &self.axes {
            r.peak_speed_ratio = r
                .peak_speed_ratio
                .max(data.qvel()[a.joint.dof].abs() / a.speed);
            r.peak_effort_ratio = r
                .peak_effort_ratio
                .max(data.actuator_force()[a.actuator].abs() / a.effort);
        }
        ensure!(
            r.peak_speed_ratio <= 1. && r.peak_effort_ratio <= 1.000001,
            "Drive limit exceeded"
        );
        // The centred pad has 0.75 mm of clearance inside the tab pocket.
        ensure!(self.sensor.reading.drop < 0.00065, "Tray slip limit");
        if tick == self.grasps[self.carry].release {
            ensure!(
                contact.support == 3 && self.seated_steps >= CONFIRM + RELAX,
                "Tray not supported at release"
            );
        }
        for (i, g) in self.grasps.iter().enumerate() {
            if !(g.hold..g.release).contains(&tick) {
                continue;
            }
            let carrying = i == self.carry;
            ensure!(
                gap > 0.043 && gap < 0.045,
                "Missed {} tab",
                if carrying { "tray" } else { "latch" }
            );
            if tick == g.hold {
                ensure!(self.pinched_steps >= CONFIRM, "Grip force not established");
                ensure!(
                    !carrying || self.guide.aligned_steps >= CONFIRM,
                    "Gripper could not align with tray tab"
                );
            }
            ensure!(
                if carrying {
                    contact.support == 3 || contact.tray == 3
                } else {
                    contact.latch == 3
                },
                "Lost jaw contact"
            );
        }
        if tick > END - HZ / 4 {
            let v = model.body_velocity(data, tray);
            ensure!(
                contact.support == 3
                    && self.seated_steps >= CONFIRM
                    && contact.tray == 0
                    && gap >= 0.075
                    && v[3..].iter().map(|x| x * x).sum::<f64>() <= 0.02 * 0.02,
                "Tray did not settle after release"
            );
        }
        if tick.is_multiple_of(HZ / FRAME_HZ) {
            let center = point(data.xpos(), tray);
            for (&id, x) in self.bodies[1..].iter().zip([-0.12, 0., 0.12]) {
                let delta = point(data.xpos(), id) - center;
                let local = nalgebra::Matrix3::from_column_slice(rotation) * delta;
                let shift = (local - nalgebra::Vector3::new(x, 0., 0.003)).norm() * 1000.;
                r.max_tin_shift_mm = r.max_tin_shift_mm.max(shift);
            }
            ensure!(r.max_tin_shift_mm <= 10., "Tin moved more than 10 mm");
            if tick == END {
                r.placement_error_mm =
                    (center - nalgebra::Vector3::from(self.destination)).norm() * 1000.;
                ensure!(r.placement_error_mm <= 10., "Tray missed its destination");
            }
        }
        Ok(())
    }
}

#[derive(Default)]
struct Grip {
    tray: u8,
    latch: u8,
    support: u8,
}
#[derive(Clone, Copy)]
enum Contact {
    Forbidden,
    Rest,
    Source(usize),
    Support(usize, u8),
    Pad(usize, u8, bool),
}

fn rule(a: &str, b: &str) -> Contact {
    for (i, load) in LOADS.iter().enumerate() {
        if a.starts_with(&format!("{load}_")) && a.ends_with("_deck") {
            if b.starts_with(&format!("{load}_pie")) && b.ends_with("_0") {
                return Contact::Rest;
            }
            if let Some(side) = SHELF.iter().position(|name| *name == b) {
                return if i == 0 {
                    Contact::Support(i, 1 << side)
                } else {
                    Contact::Source(i)
                };
            }
            if i == 0 && b == "prep" {
                return Contact::Source(i);
            }
            if i == 1 && b == "rack" {
                return Contact::Support(i, 3);
            }
        }
        for (side, suffix) in ["-1", "1"].iter().enumerate() {
            if a == format!("{}_pad{suffix}", ARMS[i]) {
                if b.starts_with(&format!("{load}_tab_")) {
                    return Contact::Pad(i, 1 << side, false);
                }
                if i == 0 && b.starts_with("latch_tab") {
                    return Contact::Pad(i, 1 << side, true);
                }
            }
        }
    }
    Contact::Forbidden
}

#[derive(Clone, Copy, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
enum Recovery {
    None,
    Opening,
    Aligning(TabEstimate),
    Regripping(TabEstimate),
    Recovered(TabEstimate),
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
struct TabEstimate {
    shift_mm: [f64; 2],
    samples: usize,
    spread_mm: f64,
}

// A simulated wrist camera. Samples are available after two 50 Hz frames
// and expire five frames later, even if the tab has disappeared.
struct TabCamera {
    blocked: bool,
    seed: u32,
    history: std::collections::VecDeque<(usize, [f64; 2])>,
}

impl TabCamera {
    const PERIOD: usize = HZ / 50;

    fn observe(&mut self, arm: &Arm, data: &Data, tick: usize, opening: bool) {
        if !tick.is_multiple_of(Self::PERIOD)
            || (opening && (self.blocked || arm.gap(data) < 0.075))
        {
            return;
        }
        let mut shift = arm.tab_offset(data);
        for value in &mut shift {
            self.seed = self.seed.wrapping_mul(1664525).wrapping_add(1013904223);
            let noise = (f64::from(self.seed) / 2147483648. - 1.) * 0.00008;
            *value = ((*value + noise) / 0.00005).round() * 0.00005;
        }
        if self.history.len() == 7 {
            self.history.pop_front();
        }
        self.history.push_back((tick, shift));
    }

    fn estimate(&self, tick: usize) -> Result<TabEstimate> {
        let mut sum = [0.; 2];
        let mut low = [f64::INFINITY; 2];
        let mut high = [f64::NEG_INFINITY; 2];
        let mut samples = 0;
        for &(captured, shift) in &self.history {
            if !(2 * Self::PERIOD..7 * Self::PERIOD).contains(&(tick - captured)) {
                continue;
            }
            samples += 1;
            for axis in 0..2 {
                sum[axis] += shift[axis];
                low[axis] = low[axis].min(shift[axis]);
                high[axis] = high[axis].max(shift[axis]);
            }
        }
        ensure!(samples >= 3, "Insufficient fresh tab observations");
        let spread_mm = (high[0] - low[0]).hypot(high[1] - low[1]) * 1000.;
        ensure!(spread_mm <= 0.25, "Inconsistent tab observations");
        let shift_mm = sum.map(|v| v * 1000. / samples as f64);
        // Reserve 0.15 mm for the two-axis noise and quantization bound.
        ensure!(
            shift_mm[0].hypot(shift_mm[1]) + 0.15 <= 3.,
            "Missed tray tab"
        );
        Ok(TabEstimate {
            shift_mm,
            samples,
            spread_mm,
        })
    }
}

fn ease(t: f64) -> f64 {
    let u = t.clamp(0., 1.);
    u.powi(3) * (10. + u * (-15. + 6. * u))
}

impl Arm {
    // Hold the correction through pickup or release, then blend it out during withdrawal.
    fn align_wrist(
        &mut self,
        event: usize,
        start: usize,
        duration: usize,
        gain: [f64; 7],
        [x, y]: [f64; 2],
    ) {
        let mut offset = gain.map(|v| v * y);
        offset[0] = x;
        let withdraw = event + HZ / 2;
        let blend = HZ * 8 / 10;
        for row in start / STRIDE..(withdraw + blend) / STRIDE {
            let tick = row * STRIDE;
            let amount = ease((tick - start) as f64 / duration as f64)
                - ease(tick.saturating_sub(withdraw) as f64 / blend as f64);
            for (value, adjustment) in self.path[row].iter_mut().zip(offset) {
                *value += amount * adjustment;
            }
        }
    }

    fn tab_offset(&self, data: &Data) -> [f64; 2] {
        let positions = data.geom_xpos();
        let midpoint = (point(positions, self.pads[0]) + point(positions, self.pads[1])) * 0.5;
        let delta = point(positions, self.sensor.tab) - midpoint;
        [delta.x, delta.y]
    }

    fn recover_pickup(
        &mut self,
        data: &Data,
        tick: usize,
        gain: [f64; 7],
        state: Recovery,
        camera: &TabCamera,
    ) -> Result<Recovery> {
        const OPEN: usize = HZ * 35 / 100;
        const ALIGN: usize = HZ * 35 / 100;
        let grasp = &self.grasps[0];
        if matches!(
            state,
            Recovery::Opening | Recovery::Aligning(_) | Recovery::Regripping(_)
        ) {
            ensure!(
                self.forces.source.iter().all(|&force| force > 0.),
                "Lost rail support during retry"
            );
        }
        match state {
            Recovery::None if tick == grasp.hold && self.gap(data) >= 0.045 => {
                ensure!(self.source_steps >= CONFIRM, "Missed tray tab");
                camera.estimate(tick)?;
                // Insert a single hold into the unloader's parked time budget.
                // The loader and the physics clock continue without a reset.
                let delay = OPEN + ALIGN + (grasp.hold - grasp.close);
                let first = tick / STRIDE;
                let count = delay / STRIDE;
                let last = self.path.len() - count;
                let hold = self.path[first];
                self.path.copy_within(first..last, first + count);
                self.path[first..first + count].fill(hold);
                self.grasps[0] = Grasp {
                    close: tick + OPEN + ALIGN,
                    hold: tick + delay,
                    release: grasp.release + delay,
                };
                Ok(Recovery::Opening)
            }
            Recovery::Opening if tick == grasp.close - ALIGN => {
                ensure!(
                    self.gap(data) >= 0.075 && self.source_steps >= CONFIRM,
                    "Retry needs open jaws and a supported tray"
                );
                let estimate = camera.estimate(tick)?;
                self.align_wrist(
                    grasp.hold,
                    tick,
                    ALIGN,
                    gain,
                    estimate.shift_mm.map(|v| v / 1000.),
                );
                Ok(Recovery::Aligning(estimate))
            }
            Recovery::Aligning(estimate) if tick == grasp.close => {
                ensure!(
                    self.source_steps >= CONFIRM,
                    "Retry needs open jaws and a supported tray"
                );
                Ok(Recovery::Regripping(estimate))
            }
            Recovery::Regripping(estimate) if tick == grasp.hold => {
                ensure!(
                    self.source_steps >= CONFIRM
                        && self.pinched_steps >= CONFIRM
                        && (0.043..0.045).contains(&self.gap(data)),
                    "Missed tray tab"
                );
                Ok(Recovery::Recovered(estimate))
            }
            _ => Ok(state),
        }
    }
}

pub struct Exchange {
    cooling: Option<TrayCooling>,
    model: Model,
    data: Data,
    arms: [Arm; 2],
    depth_gain: [f64; 7],
    recovery: Recovery,
    oven_entry: usize,
    camera: TabCamera,
    oven: [usize; 3],
    tick: usize,
    jac: Vec<f64>,
    geoms: [Vec<usize>; 2],
    names: Vec<String>,
    rules: Vec<Contact>,
    min_distance: f64,
    peak_door: f64,
    peak_latch: f64,
}

impl Exchange {
    fn new(assets: &Assets, scenario: Scenario) -> Result<(Self, String)> {
        let heat = match scenario {
            Scenario::HotTray | Scenario::HotOffset => TrayHeat::Uniform,
            Scenario::UnevenHeat | Scenario::Cycle1 | Scenario::Cycle12 => TrayHeat::Uneven,
            Scenario::WarpedTab => TrayHeat::WarpedTab,
            Scenario::BentTab => TrayHeat::BentTab,
            _ => TrayHeat::Ambient,
        };
        let (xml, setup, hash) = assets.overhead(heat)?;
        let mut setup: Setup = read_json(&setup)?;
        ensure!(
            setup.hz == 500
                && setup.loader.len() == END / STRIDE + 1
                && setup.unloader.len() == setup.loader.len(),
            "Invalid overhead program"
        );
        let mut model = Model::load(&xml, "overhead exchange")?;
        ensure!(model.timestep() == DT, "Unexpected overhead timestep");
        let mut data = model.make_data()?;
        match scenario {
            Scenario::Exchange
            | Scenario::HotTray
            | Scenario::MissedPickup
            | Scenario::RetryPickup
            | Scenario::UnevenHeat
            | Scenario::Cycle1
            | Scenario::Cycle12
            | Scenario::WarpedTab
            | Scenario::BentTab
            | Scenario::BlockedView
            | Scenario::HotOffset => {}
            Scenario::OffCentre => {
                // Keep the right-hand tin free on the tray, without its pastry.
                let tin = required(&model, Object::Body, "fresh_pie2", "overhead")?;
                let pastry = required(&model, Object::Geom, "fresh_pie2_1", "overhead")?;
                model.geom_contype_mut()[pastry] = 0;
                model.geom_conaffinity_mut()[pastry] = 0;
                model.body_mass_mut()[tin] = setup.empty_tin.mass;
                model.body_ipos_mut()[3 * tin + 2] = setup.empty_tin.height;
                model.body_inertia_mut()[3 * tin..3 * tin + 3]
                    .copy_from_slice(&setup.empty_tin.inertia);
                model.set_const(&mut data);
                model.reset(&mut data);
            }
            Scenario::HeavyTray | Scenario::LowFriction | Scenario::SlippingTray => {
                // Change only the fresh tab surfaces, leaving the latch and baked tray alone.
                if !matches!(scenario, Scenario::HeavyTray) {
                    let friction = if matches!(scenario, Scenario::LowFriction) {
                        0.30
                    } else {
                        0.05
                    };
                    for id in 0..model.ngeom() {
                        if model
                            .name(Object::Geom, id)
                            .is_some_and(|name| name.starts_with("fresh_tab_"))
                        {
                            model.geom_friction_mut()[3 * id] = friction;
                        }
                    }
                }
                // A denser tray of the same shape and mass distribution.
                let sections = [
                    required(&model, Object::Body, "fresh_tray", "overhead")?,
                    required(&model, Object::Body, "fresh_front", "overhead")?,
                    required(&model, Object::Body, "fresh_rear", "overhead")?,
                ];
                let scale = 1. + 0.75 / sections.iter().map(|&i| model.body_mass()[i]).sum::<f64>();
                for id in sections {
                    model.body_mass_mut()[id] *= scale;
                    for moment in &mut model.body_inertia_mut()[3 * id..3 * id + 3] {
                        *moment *= scale;
                    }
                }
                model.set_const(&mut data);
                // setConst evaluates the spring rest pose, not the starting pose.
                model.reset(&mut data);
            }
            Scenario::LowRack | Scenario::MissingRack => {
                for id in 0..model.ngeom() {
                    if model
                        .name(Object::Geom, id)
                        .is_some_and(|name| name == "rack" || name.starts_with("rack_"))
                    {
                        if matches!(scenario, Scenario::LowRack) {
                            // A height error in the fixture leaves the programmed path unchanged.
                            model.geom_pos_mut()[3 * id + 2] -= 0.001;
                        } else {
                            model.geom_contype_mut()[id] = 0;
                            model.geom_conaffinity_mut()[id] = 0;
                        }
                    }
                }
            }
            Scenario::WristConflict => {
                setup.loader[0] = setup.loader[235 * setup.hz / 10];
                setup.loader[0][7] = 0.;
                setup.unloader[0] = setup.unloader[12 * setup.hz];
            }
            Scenario::CarriageConflict => setup.unloader[0][0] = setup.loader[0][0] - 0.34,
            Scenario::CloseCarriages => setup.unloader[0][0] = setup.loader[0][0] - 0.36,
            Scenario::MissedLatch => {
                let first = setup.loader[0];
                for row in &mut setup.loader[..2 * setup.hz] {
                    row[..7].copy_from_slice(&first[..7]);
                }
            }
        }
        let mut arms = [
            Arm::bind(
                &model,
                &mut data,
                0,
                setup.loader,
                setup.velocity,
                setup.targets.oven,
            )?,
            Arm::bind(
                &model,
                &mut data,
                1,
                setup.unloader,
                setup.velocity,
                setup.targets.rack,
            )?,
        ];
        let unloader = &mut arms[1];
        let oven_entry = unloader.grasps[0].hold;
        let profile = match heat {
            TrayHeat::Ambient => None,
            TrayHeat::Uniform => Some(setup.hot),
            TrayHeat::Uneven | TrayHeat::WarpedTab | TrayHeat::BentTab => Some(setup.uneven),
        };
        let cooling = profile.map(|tray| {
            unloader.align_wrist(
                oven_entry,
                oven_entry - HZ * 3 / 2,
                HZ * 8 / 10,
                setup.depth_gain,
                [0., tray.offset],
            );
            let release = unloader.grasps[0].release;
            unloader.align_wrist(
                release,
                release - HZ * 17 / 10,
                HZ * 8 / 10,
                setup.rack_gain,
                [0., tray.offset],
            );
            let cycles = match scenario {
                Scenario::Cycle1 => vec![setup.cycles[0]],
                Scenario::Cycle12 | Scenario::WarpedTab | Scenario::BentTab => {
                    setup.cycles.to_vec()
                }
                _ => Vec::new(),
            };
            TrayCooling::new(&model, unloader, setup.cooling, tray.temperatures, cycles)
        });
        let shift = match scenario {
            Scenario::RetryPickup | Scenario::BlockedView => [0., 0.002],
            Scenario::HotOffset | Scenario::UnevenHeat | Scenario::Cycle1 | Scenario::Cycle12 => {
                [0.0008, 0.0015]
            }
            Scenario::MissedPickup => [0., 0.006],
            _ => [0., 0.],
        };
        for body in unloader.bodies {
            let joint = model.body_jntadr()[body] as usize;
            let pos = model.jnt_qposadr()[joint] as usize;
            data.qpos_mut()[pos] += shift[0];
            data.qpos_mut()[pos + 1] += shift[1];
        }
        let mut oven = [0; 3];
        for (id, name) in oven.iter_mut().zip(["door", "latch", "swivel"]) {
            *id = Joint::bind(&model, name)?.pos;
        }
        let names: Vec<_> = (0..model.ngeom())
            .map(|id| model.name(Object::Geom, id).unwrap_or_default().to_owned())
            .collect();
        let geoms = ARMS.map(|arm| {
            names
                .iter()
                .enumerate()
                .filter_map(|(id, name)| name.starts_with(&format!("{arm}_")).then_some(id))
                .collect()
        });
        let mut rules = vec![Contact::Forbidden; names.len() * names.len()];
        for (i, a) in names.iter().enumerate() {
            for (j, b) in names.iter().enumerate() {
                let pair = rule(a, b);
                if !matches!(pair, Contact::Forbidden) {
                    rules[i * names.len() + j] = pair;
                    rules[j * names.len() + i] = pair;
                }
            }
        }
        let jac = vec![0.; 3 * model.nv()];
        Ok((
            Self {
                cooling,
                model,
                data,
                arms,
                depth_gain: setup.depth_gain,
                recovery: Recovery::None,
                camera: TabCamera {
                    blocked: matches!(scenario, Scenario::BlockedView),
                    seed: 417,
                    history: std::collections::VecDeque::with_capacity(7),
                },
                oven_entry,
                oven,
                tick: 0,
                jac,
                geoms,
                names,
                rules,
                min_distance: 2.,
                peak_door: 0.,
                peak_latch: 0.,
            },
            hash,
        ))
    }

    fn inspect(&mut self) -> Result<[f64; 3]> {
        let m = &self.model;
        let d = &self.data;
        ensure!(
            d.valid() && (d.time() - self.tick as f64 * DT).abs() < 1e-6,
            "Unstable dynamics"
        );
        let mut grips = [Grip::default(), Grip::default()];
        for c in d.contacts() {
            let (a, b) = (c.geom1 as usize, c.geom2 as usize);
            match self.rules[a * self.names.len() + b] {
                Contact::Forbidden => {
                    anyhow::bail!("Collision: {} / {}", self.names[a], self.names[b])
                }
                Contact::Rest | Contact::Source(_) => {}
                Contact::Support(i, mask) => grips[i].support |= mask,
                Contact::Pad(i, mask, true) => grips[i].latch |= mask,
                Contact::Pad(i, mask, false) => grips[i].tray |= mask,
            }
        }
        // A bounding sphere only skips pairs that cannot improve the swept minimum.
        for &a in &self.geoms[0] {
            let p = point(d.geom_xpos(), a);
            for &b in &self.geoms[1] {
                let bound = self.min_distance + m.geom_rbound()[a] + m.geom_rbound()[b];
                if (p - point(d.geom_xpos(), b)).norm_squared() < bound * bound {
                    self.min_distance =
                        self.min_distance
                            .min(m.geom_distance(d, a, b, self.min_distance));
                }
            }
        }
        ensure!(self.min_distance >= 0.015, "Arm clearance below 15 mm");
        let oven = self.oven.map(|id| d.qpos()[id]);
        self.peak_door = self.peak_door.max(oven[0].to_degrees());
        self.peak_latch = self.peak_latch.max(oven[1].to_degrees());
        if (self.oven_entry..self.arms[0].grasps[1].release).contains(&self.tick) {
            ensure!(oven[0].to_degrees() >= 95., "Oven not open during exchange");
        }
        let opening = matches!(self.recovery, Recovery::Opening);
        if opening || (self.oven_entry - HZ / 5..=self.oven_entry).contains(&self.tick) {
            self.camera.observe(&self.arms[1], d, self.tick, opening);
        }
        self.recovery = self.arms[1].recover_pickup(
            d,
            self.tick,
            self.depth_gain,
            self.recovery,
            &self.camera,
        )?;
        for (arm, grip) in self.arms.iter_mut().zip(&grips) {
            arm.check(m, d, self.tick, grip)?;
        }
        if self.tick == END {
            ensure!(
                self.peak_latch >= 18.
                    && oven[0].to_degrees().abs() <= 1.
                    && oven[1].to_degrees().abs() <= 1.,
                "Door or latch did not return"
            );
        }
        Ok(oven)
    }

    fn measure_contacts(&mut self) {
        let mut forces = [Forces::default(), Forces::default()];
        for (index, contact) in self.data.contacts().iter().enumerate() {
            let rule =
                self.rules[contact.geom1 as usize * self.names.len() + contact.geom2 as usize];
            match rule {
                Contact::Pad(arm, mask, latch) => {
                    let side = mask.trailing_zeros() as usize;
                    let pad = self.arms[arm].pads[side];
                    // MuJoCo gives the force on geom 2 in the contact frame.
                    // Sum signed components, including friction on the locking lips.
                    let local = self.model.contact_force(&self.data, index);
                    let mut world = Point::zeros();
                    for (axis, component) in local[..3].iter().enumerate() {
                        world += point(&contact.frame, axis) * *component;
                    }
                    if contact.geom1 as usize == pad {
                        world = -world;
                    }
                    let rot = &self.data.geom_xmat()[9 * pad..9 * pad + 9];
                    let x_axis = Point::new(rot[0], rot[3], rot[6]);
                    let outward = if side == 0 { -x_axis } else { x_axis };
                    forces[arm].pads[side] += world.dot(&outward);
                    if !latch {
                        forces[arm].lift -= world.z;
                        // Moment of the reaction on the tray about its front-to-back axis.
                        let tray = self.arms[arm].bodies[0];
                        let lever = Point::from(contact.pos) - point(self.data.xpos(), tray);
                        let rotation = &self.data.xmat()[9 * tray..9 * tray + 9];
                        let axis = Point::new(rotation[1], rotation[4], rotation[7]);
                        forces[arm].roll_torque -= lever.cross(&world).dot(&axis);
                    }
                }
                Contact::Source(arm) | Contact::Support(arm, _) => {
                    // Only upward normal forces count. A source can never authorize release.
                    let normal = self.model.contact_force(&self.data, index)[0].max(0.);
                    let up = if self.model.geom_bodyid()[contact.geom1 as usize] == 0 {
                        contact.frame[2]
                    } else {
                        -contact.frame[2]
                    };
                    let vertical = normal * up.max(0.);
                    let tray = self.arms[arm].bodies[0];
                    let side = usize::from(contact.pos[0] > self.data.xpos()[3 * tray]);
                    if let Contact::Support(1, _) = rule
                        && let Some(cooling) = &mut self.cooling
                    {
                        let first = self.model.geom_bodyid()[contact.geom1 as usize];
                        let second = self.model.geom_bodyid()[contact.geom2 as usize];
                        let body = first.max(second) as usize;
                        let [front, rear] = self.arms[1].ends;
                        let zone = if body == front {
                            0
                        } else if body == rear {
                            2
                        } else {
                            1
                        };
                        cooling.rack_impulse[side][zone] += vertical * DT;
                    }
                    let surface = if matches!(rule, Contact::Source(_)) {
                        &mut forces[arm].source
                    } else {
                        &mut forces[arm].support
                    };
                    surface[side] += vertical;
                }
                Contact::Rest | Contact::Forbidden => {}
            }
        }
        for (arm, reading) in self.arms.iter_mut().zip(forces) {
            arm.observe(reading, &self.model, &self.data, self.tick);
        }
    }

    fn frame(&self, oven: [f64; 3]) -> Frame {
        Frame {
            thermal: self.cooling.as_ref().map(|tray| tray.state),
            oven,
            recovery: self.recovery,
            loader: self.arms[0].frame(&self.data),
            unloader: self.arms[1].frame(&self.data),
        }
    }

    fn advance(&mut self, steps: usize) -> Reply {
        let mut frames = Vec::new();
        let until = (self.tick + steps).min(END);
        loop {
            if self.tick.is_multiple_of(HZ / FRAME_HZ)
                && let Some(cooling) = &mut self.cooling
            {
                let arm = &self.arms[1];
                if self.tick > 0 {
                    cooling.advance(point(self.data.xpos(), arm.bodies[0]), arm.mass * 9.81);
                }
                let state = cooling.state;
                let springs = self.model.qpos_spring_mut();
                for i in 0..2 {
                    springs[arm.bend[i]] = state.free_bend[i] + state.set_bend[i];
                    springs[arm.twist[i]] = state.free_twist[i] + state.set_twist[i];
                }
            }
            self.model.step1(&mut self.data);
            let oven = match self.inspect() {
                Ok(oven) => oven,
                Err(error) => {
                    // Preserve the failing pose, including conflicts at the initial step.
                    if self.data.valid() {
                        frames.push(self.frame(self.oven.map(|id| self.data.qpos()[id])));
                    }
                    return Reply::Stopped {
                        step: self.tick,
                        frames,
                        reason: error.to_string(),
                    };
                }
            };
            if self.tick.is_multiple_of(HZ / FRAME_HZ) {
                frames.push(self.frame(oven));
            }
            if self.tick == END {
                let report = Report {
                    cycles: self
                        .cooling
                        .as_mut()
                        .map(|tray| std::mem::take(&mut tray.cycles))
                        .unwrap_or_default(),
                    steps: END,
                    physics_hz: HZ,
                    min_arm_distance_mm: self.min_distance * 1000.,
                    peak_door_deg: self.peak_door,
                    peak_latch_deg: self.peak_latch,
                    closed_door_deg: oven[0].to_degrees(),
                    loader: self.arms[0].report,
                    unloader: self.arms[1].report,
                };
                return Reply::Completed {
                    step: END,
                    frames,
                    report,
                };
            }
            for arm in &mut self.arms {
                arm.drive(&self.model, &mut self.data, self.tick, &mut self.jac);
            }
            self.model.step2(&mut self.data);
            self.measure_contacts();
            self.tick += 1;
            if self.tick == until && until != END {
                return Reply::Running {
                    step: self.tick,
                    frames,
                };
            }
        }
    }
}

pub fn handle(assets: &Assets, live: &mut Option<Exchange>, command: Command) -> Result<Reply> {
    match command {
        Command::Start { scenario } => {
            ensure!(live.is_none(), "Overhead exchange already active");
            let (exchange, model_hash) = Exchange::new(assets, scenario)?;
            *live = Some(exchange);
            Ok(Reply::Started {
                total_steps: END,
                hz: FRAME_HZ,
                model_hash,
            })
        }
        Command::Advance { steps } => {
            ensure!((1..=4000).contains(&steps), "Advance by 1 to 4000 steps");
            let reply = live
                .as_mut()
                .context("No active overhead exchange")?
                .advance(steps);
            if !matches!(reply, Reply::Running { .. }) {
                *live = None;
            }
            Ok(reply)
        }
        Command::Close => {
            *live = None;
            Ok(Reply::Closed)
        }
    }
}
