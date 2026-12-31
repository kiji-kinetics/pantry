//! Two inverted FR10s, independent payloads and a passive oven in one MuJoCo world.
//! The input contains 500 Hz setpoints. Only simulated state goes to the viewer.
use super::{Point, point, pose, required};
use crate::{
    artifact::read_json,
    assets::Assets,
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
    MissedLatch,
    CarriageConflict,
    CloseCarriages,
    MissingRack,
    HeavyTray,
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
}
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Targets {
    oven: [f64; 3],
    rack: [f64; 3],
}

#[derive(Serialize)]
pub struct Frame {
    oven: [f64; 3],
    loader: ArmFrame,
    unloader: ArmFrame,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ArmFrame {
    pad_force_n: [f64; 2],
    compression: [f64; 2],
    lift_n: f64,
    assist_n: f64,
    support_force_n: f64,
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
    lift: f64,
    support: f64,
    seats: u8,
}

const CONFIRM: usize = HZ * 40 / 1000;
struct Arm {
    forces: Forces,
    touch_steps: usize,
    assist: f64,
    pinched_steps: usize,
    seated_steps: usize,
    axes: Vec<Axis>,
    jaws: [Joint; 2],
    inserts: [usize; 2],
    pads: [usize; 2],
    jaw_motors: [usize; 2],
    tool: usize,
    bodies: [usize; 4],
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
        let mass = bodies.iter().map(|&b| model.body_mass()[b]).sum();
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
            touch_steps: 0,
            assist: 0.,
            pinched_steps: 0,
            seated_steps: 0,
            axes,
            jaws,
            inserts,
            pads,
            jaw_motors,
            tool,
            bodies,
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
            for &body in &self.bodies {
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
        let command = self.jaw_force(tick, self.gap(data));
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
        let squeeze = 95. * (self.touch_steps as f64 * DT / 0.08).min(1.);
        let carry = &self.grasps[self.carry];
        if tick >= carry.release - 140 * HZ / 1000
            && tick < carry.release
            && self.forces.support >= self.mass * 9.81 * 0.6
        {
            let remaining = (carry.release - tick) as f64 * DT;
            return 12. + 83. * ((remaining - 0.05) / 0.09).clamp(0., 1.);
        }
        approach.max(squeeze)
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
        if forces.support >= 0.75 * weight && self.tilt < 0.1 && weakest > 5. {
            // Relieve pressure on the destination as the last edge settles.
            self.assist =
                (self.assist + DT * 55. * (forces.support - weight)).clamp(0., 0.5 * weight);
        } else {
            // Filter contact impulses over 40 ms, with bounded acceleration headroom.
            let measured = forces.lift.clamp(0., 1.25 * weight);
            self.assist += DT / (0.04 + DT) * (measured - self.assist);
        }
        if weakest >= 40. {
            self.pinched_steps += 1;
        } else {
            self.pinched_steps = 0;
        }
        if forces.seats == 3
            && forces.support >= 0.75 * self.mass * 9.81
            && self.tilt < 0.1
            && model.body_velocity(data, self.bodies[0])[5].abs() < 0.005
        {
            self.seated_steps += 1;
        } else {
            self.seated_steps = 0;
        }
        self.report.peak_support_n = self.report.peak_support_n.max(forces.support);
        self.forces = forces;
    }

    fn frame(&self, data: &Data) -> ArmFrame {
        ArmFrame {
            pad_force_n: self.forces.pads,
            compression: self.inserts.map(|pos| data.qpos()[pos]),
            lift_n: self.forces.lift,
            assist_n: self.assist,
            support_force_n: self.forces.support,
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
        if tick == self.grasps[self.carry].release {
            ensure!(
                contact.support == 3 && self.seated_steps >= CONFIRM,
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
    Support(usize, u8),
    Pad(usize, u8, bool),
}

fn rule(a: &str, b: &str) -> Contact {
    for (i, load) in LOADS.iter().enumerate() {
        if a == format!("{load}_deck") {
            if b.starts_with(&format!("{load}_pie")) && b.ends_with("_0") {
                return Contact::Rest;
            }
            if let Some(side) = SHELF.iter().position(|name| *name == b) {
                return if i == 0 {
                    Contact::Support(i, 1 << side)
                } else {
                    Contact::Rest
                };
            }
            if i == 0 && b == "prep" {
                return Contact::Rest;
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

pub struct Exchange {
    model: Model,
    data: Data,
    arms: [Arm; 2],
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
        let (xml, setup, hash) = assets.overhead()?;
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
            Scenario::Exchange => {}
            Scenario::HeavyTray => {
                // A denser tray of the same shape and mass distribution.
                let tray = required(&model, Object::Body, "fresh_tray", "overhead")?;
                let scale = 1. + 0.75 / model.body_mass()[tray];
                model.body_mass_mut()[tray] += 0.75;
                for moment in &mut model.body_inertia_mut()[3 * tray..3 * tray + 3] {
                    *moment *= scale;
                }
                model.set_const(&mut data);
                // setConst evaluates the spring rest pose, not the starting pose.
                model.reset(&mut data);
            }
            Scenario::MissingRack => {
                for id in 0..model.ngeom() {
                    if model
                        .name(Object::Geom, id)
                        .is_some_and(|name| name == "rack" || name.starts_with("rack_"))
                    {
                        model.geom_contype_mut()[id] = 0;
                        model.geom_conaffinity_mut()[id] = 0;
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
            Scenario::MissedPickup => {
                // Move the whole load two millimetres deeper into the oven.
                for part in ["tray", "pie0", "pie1", "pie2"] {
                    let body =
                        required(&model, Object::Body, &format!("baked_{part}"), "overhead")?;
                    let joint = model.body_jntadr()[body] as usize;
                    data.qpos_mut()[model.jnt_qposadr()[joint] as usize + 1] += 0.002;
                }
            }
        }
        let arms = [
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
                model,
                data,
                arms,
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
                Contact::Rest => {}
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
        if (self.arms[1].grasps[0].hold..self.arms[0].grasps[1].release).contains(&self.tick) {
            ensure!(oven[0].to_degrees() >= 95., "Oven not open during exchange");
        }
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
                    }
                }
                Contact::Support(arm, mask) => {
                    // Only upward support at a destination counts, never a side impact.
                    let normal = self.model.contact_force(&self.data, index)[0].max(0.);
                    let up = if self.model.geom_bodyid()[contact.geom1 as usize] == 0 {
                        contact.frame[2]
                    } else {
                        -contact.frame[2]
                    };
                    let vertical = normal * up.max(0.);
                    forces[arm].support += vertical;
                    if vertical > 0. {
                        forces[arm].seats |= mask;
                    }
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
            oven,
            loader: self.arms[0].frame(&self.data),
            unloader: self.arms[1].frame(&self.data),
        }
    }

    fn advance(&mut self, steps: usize) -> Reply {
        let mut frames = Vec::new();
        let until = (self.tick + steps).min(END);
        loop {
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
