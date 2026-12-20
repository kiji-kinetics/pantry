//! The Option A1/A2 ceiling gantry workcell in MuJoCo 4.0.0: an overhead
//! X-rail carriage carrying an inverted FAIRINO FR10 arm with a fork-and-rim
//! clamp gripper, a Maruzen MBCO-4ME convection oven with an articulated door
//! and four rail touch sensors, a prep table with tray cradle, a cooling speed
//! rack, and up to four independent freejoint baking trays.
use anyhow::{Result, ensure};
use nalgebra::{Matrix3, Vector3};
use std::path::Path;

use super::{GeomNames, pose, required, restore_state};
use crate::artifact::ContactPair;
use crate::ik::{self, Orientation};
use crate::mj::{Data, Model, Object, Stages};
use crate::servo::{self, Arm, Payload};

pub const MAX_TRAYS: usize = 4;
pub const TRAY_PREFIXES: [&str; MAX_TRAYS] = ["tray/", "tray2/", "tray3/", "tray4/"];
pub const RACK_SLOT_NUMBERS: [u8; MAX_TRAYS] = [5, 6, 7, 8];

/// High-stiffness industrial servo gains matching `ORCH_ARM_SERVO_SPECS`:
/// the proportional gain of each arm joint, in N·m/rad, and the damping gain
/// that its velocity feed-forward uses, in N·m·s/rad.
pub const ARM_SERVO_KP: [f64; 6] = [1800.0, 2200.0, 1600.0, 900.0, 650.0, 450.0];
pub const ARM_SERVO_KV: [f64; 6] = [140.0, 165.0, 125.0, 70.0, 50.0, 36.0];
/// The level-tray solver: the shared damped least squares (`ik.rs`) with the
/// gantry's own limits.
const IK: ik::Limits = ik::Limits {
    iterations: 160,
    tolerance: 5e-5,
    damping: 8e-4,
};
/// The level grip, row-major: tool +X -> world +Y, tool +Y -> world -X, tool
/// +Z -> world +Z.
const LEVEL: [f64; 9] = [0.0, -1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0];
pub const RAIL_SERVO_KP: f64 = 4500.0;
pub const RAIL_SERVO_KV: f64 = 440.0;
pub const RAIL_TRAVEL_RANGE: (f64, f64) = (-1.15, 1.82);
pub const TRAY_MASS_KG: f64 = 0.85;
pub const TRAY_COM_AHEAD_Y: f64 = 0.148;
/// Static mass of the fork-and-rim gripper assembly below the wrist F/T site (kg).
const GRIPPER_STATIC_MASS_KG: f64 = 1.25;
/// First-order harmonic-drive command bandwidth time constant (s, uncalibrated-assumed).
const ACTUATOR_LAG_TAU_S: f64 = 0.006;
/// Analytical cantilever / RC-anchor rotational compliance (rad/(N·m), uncalibrated-assumed):
/// Option A2 0.9 m 150x100x6 mm steel cantilever vs Option A1 direct M12 RC ceiling anchors.
const OPTION_A1_COMPLIANCE_RAD_PER_NM: f64 = 1.0 / 1_800_000.0;
const OPTION_A2_COMPLIANCE_RAD_PER_NM: f64 = 1.0 / 220_000.0;

fn round_1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn round_2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn round_3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

/// Measured state of the gantry workcell at one physics step.
#[derive(Clone, Debug)]
pub struct GantryMeasurement {
    pub rail_x: f64,
    pub joints: [f64; 6],
    pub clamp_m: f64,
    pub door_rad: f64,
    pub fan_rad: f64,
    pub damper_rad: f64,
    pub active_tray: usize,
    pub trays: [[f64; 7]; MAX_TRAYS],
    pub tray_tilts_deg: [f64; MAX_TRAYS],
    pub tray_speeds_m_s: [f64; MAX_TRAYS],
    pub tray_pose: [f64; 7],
    pub tray_tilt_deg: f64,
    pub tray_speed_m_s: f64,
    pub oven_rail_touch_n: [f64; MAX_TRAYS],
    pub oven_rail2_touch_n: f64,
    pub tray_oven_contacts: [[usize; MAX_TRAYS]; MAX_TRAYS],
    pub tray_prep_contacts: [usize; MAX_TRAYS],
    pub rack_slot_contacts: [usize; MAX_TRAYS],
    pub tray_rack_contacts: [[usize; MAX_TRAYS]; MAX_TRAYS],
    pub rack_slot7_contacts: usize,
    pub gripper_tray_contacts: [usize; MAX_TRAYS],
    pub obstacle_contacts: usize,
    pub unexpected_arm_contacts: usize,
    pub wrist_force_n: [f64; 3],
    pub wrist_torque_nm: [f64; 3],
    pub peak_torque_ratio: f64,
}

/// Complete recoverable physics + controller state used by both checkpoints and
/// step-error rollback.
#[derive(Clone, Debug)]
pub struct GantryEngineSnapshot {
    pub integration_state: Vec<f64>,
    pub filtered_q_cmd: Option<[f64; 6]>,
    pub admittance_offset_m: [f64; 3],
}

/// Control inputs applied to the ceiling gantry actuators before one step.
#[derive(Clone, Copy, Debug)]
pub struct GantryControl {
    pub rail_x: f64,
    pub rail_v: f64,
    pub q_target: [f64; 6],
    pub qd_target: [f64; 6],
    pub clamp_m: f64,
    pub door_rad: f64,
    pub handle_rad: f64,
    pub fan_rad_s: f64,
    pub damper_rad: f64,
    pub carrying: bool,
    pub compliant: bool,
}

pub struct GantryEngine {
    model: Model,
    live: Data,
    ik: Data,
    rail_qpos: usize,
    rail_dof: usize,
    rail_act: usize,
    arm: Arm,
    clamp_qpos: usize,
    clamp_act: usize,
    door_qpos: usize,
    door_act: usize,
    handle_act: usize,
    fan_qpos: usize,
    fan_act: usize,
    damper_qpos: usize,
    damper_act: usize,
    tray_bodies: [usize; MAX_TRAYS],
    tray_qpos: [usize; MAX_TRAYS],
    tray_dof: [usize; MAX_TRAYS],
    ee_site: usize,
    ee_body: usize,
    wrist_force_adr: usize,
    wrist_torque_adr: usize,
    obstacle_mocap: usize,
    payload_mass_kg: f64,
    mount_compliance_rad_per_nm: f64,
    filtered_q_cmd: Option<[f64; 6]>,
    admittance_offset_m: [f64; 3],
    jacp_buf: Vec<f64>,
    jacr_buf: Vec<f64>,
    names: GeomNames,
    stages: Stages,
}

fn id(model: &Model, kind: Object, name: &str) -> Result<usize> {
    required(model, kind, name, "gantry")
}

fn tray_index_of(geom_name: &str) -> Option<usize> {
    for (idx, prefix) in TRAY_PREFIXES.iter().enumerate() {
        if geom_name.starts_with(prefix) {
            return Some(idx);
        }
    }
    None
}

fn rack_slot_index_of(geom_name: &str) -> Option<usize> {
    let rest = geom_name.strip_prefix("rack_rail_col_")?;
    let slot = rest.as_bytes().first().copied()?;
    let slot_num = slot.checked_sub(b'0')?;
    RACK_SLOT_NUMBERS.iter().position(|&n| n == slot_num)
}

fn oven_rail_index_of(geom_name: &str) -> Option<usize> {
    let rest = geom_name.strip_prefix("oven/mbco4_rail_")?;
    if !rest.ends_with("_ledge_col") {
        return None;
    }
    let rail_idx = rest.as_bytes().first().copied()?.checked_sub(b'1')? as usize;
    (rail_idx < MAX_TRAYS).then_some(rail_idx)
}

fn is_prep_cradle_rail(geom_name: &str) -> bool {
    geom_name == "prep_cradle_rail_col_l" || geom_name == "prep_cradle_rail_col_r"
}

impl GantryEngine {
    pub fn load(path: &Path) -> Result<Self> {
        let model = Model::load(path, "the ceiling gantry model")?;
        let names = GeomNames::read(&model);
        let (live, ik) = (model.make_data()?, model.make_data()?);

        let rail_jnt = id(&model, Object::Joint, "gantry_rail_slide")?;
        let rail_qpos = model.jnt_qposadr()[rail_jnt] as usize;
        let rail_dof = model.jnt_dofadr()[rail_jnt] as usize;
        let rail_act = id(&model, Object::Actuator, "gantry_rail_act")?;

        let arm = Arm::bind_names(
            &model,
            |index| {
                (
                    format!("arm/fairino-fr10__j{}", index + 1),
                    format!("arm_j{}_act", index + 1),
                )
            },
            |kind, name| id(&model, kind, name),
        )?;

        let clamp_jnt = id(&model, Object::Joint, "arm/grip/clamp_opening")?;
        let clamp_qpos = model.jnt_qposadr()[clamp_jnt] as usize;
        let clamp_act = id(&model, Object::Actuator, "arm/grip/clamp_servo")?;

        let door_jnt = id(&model, Object::Joint, "oven/mbco4_door_hinge")?;
        let door_qpos = model.jnt_qposadr()[door_jnt] as usize;
        let door_act = id(&model, Object::Actuator, "oven_door_act")?;
        let handle_act = id(&model, Object::Actuator, "oven_handle_act")?;

        let fan_jnt = id(&model, Object::Joint, "oven/mbco4_fan_spin")?;
        let fan_qpos = model.jnt_qposadr()[fan_jnt] as usize;
        let fan_act = id(&model, Object::Actuator, "oven_fan_act")?;

        let damper_jnt = id(&model, Object::Joint, "oven/mbco4_damper_hinge")?;
        let damper_qpos = model.jnt_qposadr()[damper_jnt] as usize;
        let damper_act = id(&model, Object::Actuator, "oven_damper_act")?;

        let mut tray_bodies = [0usize; MAX_TRAYS];
        let mut tray_qpos = [0usize; MAX_TRAYS];
        let mut tray_dof = [0usize; MAX_TRAYS];
        for (idx, prefix) in TRAY_PREFIXES.iter().enumerate() {
            tray_bodies[idx] = id(&model, Object::Body, &format!("{prefix}mbco4_tray"))?;
            let tray_jnt = id(&model, Object::Joint, &format!("{prefix}tray_free"))?;
            tray_qpos[idx] = model.jnt_qposadr()[tray_jnt] as usize;
            tray_dof[idx] = model.jnt_dofadr()[tray_jnt] as usize;
        }

        let ee_site = id(&model, Object::Site, "arm/grip/cell_grasp")?;
        let ee_body = model.site_bodyid()[ee_site] as usize;

        let wrist_force_sensor = id(&model, Object::Sensor, "arm/grip/wrist_force")?;
        let wrist_force_adr = model.sensor_adr()[wrist_force_sensor] as usize;
        let wrist_torque_sensor = id(&model, Object::Sensor, "arm/grip/wrist_torque")?;
        let wrist_torque_adr = model.sensor_adr()[wrist_torque_sensor] as usize;

        let obstacle_body = id(&model, Object::Body, "gantry_rack_obstacle")?;
        let obstacle_mocap_raw = model.body_mocapid()[obstacle_body];
        ensure!(
            obstacle_mocap_raw >= 0,
            "gantry_rack_obstacle must be a mocap body"
        );
        let obstacle_mocap = obstacle_mocap_raw as usize;

        let nv = model.nv();
        Ok(Self {
            model,
            live,
            ik,
            rail_qpos,
            rail_dof,
            rail_act,
            arm,
            clamp_qpos,
            clamp_act,
            door_qpos,
            door_act,
            handle_act,
            fan_qpos,
            fan_act,
            damper_qpos,
            damper_act,
            tray_bodies,
            tray_qpos,
            tray_dof,
            ee_site,
            ee_body,
            wrist_force_adr,
            wrist_torque_adr,
            obstacle_mocap,
            payload_mass_kg: TRAY_MASS_KG,
            mount_compliance_rad_per_nm: OPTION_A1_COMPLIANCE_RAD_PER_NM,
            filtered_q_cmd: None,
            admittance_offset_m: [0.0; 3],
            jacp_buf: vec![0.0; 3 * nv],
            jacr_buf: vec![0.0; 3 * nv],
            names,
            stages: Stages::default(),
        })
    }

    pub fn timestep(&self) -> f64 {
        self.model.timestep()
    }

    pub fn time(&self) -> f64 {
        self.live.time()
    }

    pub fn state(&self) -> Vec<f64> {
        self.model.state(&self.live)
    }

    pub fn restore(&mut self, state: &[f64]) -> Result<()> {
        self.stages.clear();
        self.filtered_q_cmd = None;
        self.admittance_offset_m = [0.0; 3];
        restore_state(&self.model, &mut self.live, state, "gantry ", |_| Ok(()))
    }

    pub fn snapshot(&self) -> GantryEngineSnapshot {
        GantryEngineSnapshot {
            integration_state: self.state(),
            filtered_q_cmd: self.filtered_q_cmd,
            admittance_offset_m: self.admittance_offset_m,
        }
    }

    pub fn restore_snapshot(&mut self, snapshot: &GantryEngineSnapshot) -> Result<()> {
        self.restore(&snapshot.integration_state)?;
        self.restore_controller_state(snapshot.filtered_q_cmd, snapshot.admittance_offset_m);
        Ok(())
    }

    pub fn controller_state(&self) -> (Option<[f64; 6]>, [f64; 3]) {
        (self.filtered_q_cmd, self.admittance_offset_m)
    }

    pub fn restore_controller_state(
        &mut self,
        filtered_q_cmd: Option<[f64; 6]>,
        admittance_offset_m: [f64; 3],
    ) {
        self.filtered_q_cmd = filtered_q_cmd;
        self.admittance_offset_m = admittance_offset_m;
    }

    #[cfg(not(target_os = "emscripten"))]
    pub fn model(&self) -> &Model {
        &self.model
    }

    #[cfg(not(target_os = "emscripten"))]
    pub fn live(&self) -> &Data {
        &self.live
    }

    #[cfg(not(target_os = "emscripten"))]
    pub fn live_mut(&mut self) -> &mut Data {
        self.stages.clear();
        &mut self.live
    }

    #[cfg(not(target_os = "emscripten"))]
    pub fn set_payload_compensation_mass_kg(&mut self, mass_kg: f64) {
        self.payload_mass_kg = mass_kg.clamp(0.20, 4.0);
    }

    #[cfg(not(target_os = "emscripten"))]
    pub fn tray_body_id(&self, idx: usize) -> usize {
        self.tray_bodies[idx]
    }

    #[cfg(not(target_os = "emscripten"))]
    pub fn tray_qpos_adr(&self, idx: usize) -> usize {
        self.tray_qpos[idx]
    }

    #[cfg(not(target_os = "emscripten"))]
    pub fn arm_dofs(&self) -> [usize; 6] {
        self.arm.velocities
    }

    #[cfg(not(target_os = "emscripten"))]
    pub fn rail_dof(&self) -> usize {
        self.rail_dof
    }

    #[cfg(not(target_os = "emscripten"))]
    pub fn ee_site(&self) -> usize {
        self.ee_site
    }

    #[cfg(not(target_os = "emscripten"))]
    pub fn raw_wrist_force_world_n(&self) -> ([f64; 3], [f64; 3]) {
        let (f_site, _) = self.raw_wrist_wrench();
        let sm = &self.live.site_xmat()[self.ee_site * 9..self.ee_site * 9 + 9];
        let f_world = [
            sm[0] * f_site[0] + sm[1] * f_site[1] + sm[2] * f_site[2],
            sm[3] * f_site[0] + sm[4] * f_site[1] + sm[5] * f_site[2],
            sm[6] * f_site[0] + sm[7] * f_site[1] + sm[8] * f_site[2],
        ];
        (f_site, f_world)
    }

    /// Configures per-station tray mass and Option A1/A2 analytical structural compliance.
    pub fn configure_station(&mut self, option_a2: bool, payload_mass_kg: f64) {
        self.stages.clear();
        let clamped_mass = payload_mass_kg.clamp(0.20, 2.50);
        self.payload_mass_kg = clamped_mass;
        self.mount_compliance_rad_per_nm = if option_a2 {
            OPTION_A2_COMPLIANCE_RAD_PER_NM
        } else {
            OPTION_A1_COMPLIANCE_RAD_PER_NM
        };
        let scale = clamped_mass / TRAY_MASS_KG;
        if (scale - 1.0).abs() > 1e-6 {
            for &body in &self.tray_bodies {
                self.model.body_mass_mut()[body] = clamped_mass;
                let base = body * 3;
                let inertia = self.model.body_inertia_mut();
                inertia[base] *= scale;
                inertia[base + 1] *= scale;
                inertia[base + 2] *= scale;
            }
            self.model.set_const(&mut self.live);
        }
    }

    pub fn set_obstacle_pos(&mut self, pos: [f64; 3]) {
        self.stages.clear();
        let base = self.obstacle_mocap * 3;
        self.live.mocap_pos_mut()[base..base + 3].copy_from_slice(&pos);
        self.model.forward(&mut self.live);
    }

    /// Place one freejoint tray cleanly at rest on `pos` (used when staging the
    /// next raw sheet pan onto the prep cradle mid-shift).
    pub fn stage_tray(&mut self, tray_index: usize, pos: [f64; 3]) {
        if tray_index >= MAX_TRAYS {
            return;
        }
        self.stages.clear();
        let qa = self.tray_qpos[tray_index];
        let da = self.tray_dof[tray_index];
        self.live.qpos_mut()[qa..qa + 3].copy_from_slice(&pos);
        self.live.qpos_mut()[qa + 3..qa + 7].copy_from_slice(&[1.0, 0.0, 0.0, 0.0]);
        self.live.qvel_mut()[da..da + 6].fill(0.0);
        self.model.forward(&mut self.live);
    }

    /// Position the rail, arm, oven door, clamp, and all four trays for a clean
    /// task start.
    pub fn stage_start(
        &mut self,
        rail_x: f64,
        arm_q: [f64; 6],
        clamp_m: f64,
        door_rad: f64,
        tray_positions: [[f64; 3]; MAX_TRAYS],
    ) {
        self.stages.clear();
        self.filtered_q_cmd = Some(arm_q);
        self.admittance_offset_m = [0.0; 3];
        self.live.qpos_mut()[self.rail_qpos] = rail_x;
        self.live.qvel_mut()[self.rail_dof] = 0.0;
        self.arm.set_joints(&mut self.live, &arm_q);
        for dof in self.arm.velocities {
            self.live.qvel_mut()[dof] = 0.0;
        }
        self.live.qpos_mut()[self.clamp_qpos] = clamp_m;
        self.live.qpos_mut()[self.door_qpos] = door_rad;
        for (idx, pos) in tray_positions.iter().enumerate() {
            let qa = self.tray_qpos[idx];
            let da = self.tray_dof[idx];
            self.live.qpos_mut()[qa..qa + 3].copy_from_slice(pos);
            self.live.qpos_mut()[qa + 3..qa + 7].copy_from_slice(&[1.0, 0.0, 0.0, 0.0]);
            self.live.qvel_mut()[da..da + 6].fill(0.0);
        }
        self.model.forward(&mut self.live);
    }

    /// The arm angles that hold the tray grip level at `target_pos` with the
    /// rail at `rail_x`, from `seed_q`, and the position error (m) and
    /// rotation error (degrees) of the result. The shared solver (`ik.rs`)
    /// runs; when it does not converge, its last iterate is the result.
    pub fn solve_level_ik(
        &mut self,
        rail_x: f64,
        target_pos: [f64; 3],
        seed_q: [f64; 6],
    ) -> Result<([f64; 6], f64, f64)> {
        self.model.reset(&mut self.ik);
        self.ik.qpos_mut()[self.rail_qpos] = rail_x;
        let mut seed = seed_q;
        for (slot, &(lo, hi)) in seed.iter_mut().zip(&self.arm.limits) {
            *slot = slot.clamp(lo, hi);
        }
        let target = Vector3::from_row_slice(&target_pos);
        let mut iterations = 0;
        let solved = ik::solve(
            &self.model,
            &mut self.ik,
            &self.arm,
            self.ee_site,
            target,
            Orientation::Rows(&LEVEL),
            seed,
            &IK,
            &mut iterations,
        );
        let q = solved.unwrap_or_else(|| self.arm.joints(&self.ik));
        self.arm.set_joints(&mut self.ik, &q);
        self.model.kinematics(&mut self.ik);
        let sp = &self.ik.site_xpos()[self.ee_site * 3..self.ee_site * 3 + 3];
        let sm = &self.ik.site_xmat()[self.ee_site * 9..self.ee_site * 9 + 9];
        let pos_err = (target - Vector3::new(sp[0], sp[1], sp[2])).norm();
        // trace(R_cur^T * R_des) = c0·r_des_c0 + c1·r_des_c1 + c2·r_des_c2
        let trace = sm[3] - sm[1] + sm[8];
        let cos_a = ((trace - 1.0) * 0.5).clamp(-1.0, 1.0);
        let rot_err_deg = cos_a.acos().to_degrees();
        Ok((q, pos_err, rot_err_deg))
    }

    /// The carried tray, for the servo's payload compensation: its mass at
    /// its centre, `TRAY_COM_AHEAD_Y` along the tool +X axis from the grip.
    fn tray_payload(&self) -> Payload {
        let site = &self.live.site_xpos()[self.ee_site * 3..self.ee_site * 3 + 3];
        let sm = &self.live.site_xmat()[self.ee_site * 9..self.ee_site * 9 + 9];
        Payload {
            body: self.ee_body,
            point: [
                site[0] + sm[0] * TRAY_COM_AHEAD_Y,
                site[1] + sm[3] * TRAY_COM_AHEAD_Y,
                site[2] + sm[6] * TRAY_COM_AHEAD_Y,
            ],
            mass: self.payload_mass_kg,
        }
    }

    /// Reads 6-axis wrist F/T sensor in site frame (`[fx, fy, fz]`, `[tx, ty, tz]`).
    fn raw_wrist_wrench(&self) -> ([f64; 3], [f64; 3]) {
        let s = self.live.sensordata();
        let fa = self.wrist_force_adr;
        let ta = self.wrist_torque_adr;
        let f = [s[fa], s[fa + 1], s[fa + 2]];
        let t = [s[ta], s[ta + 1], s[ta + 2]];
        (f, t)
    }

    pub fn step_with_control(&mut self, ctrl: GantryControl) -> Result<()> {
        self.step_with_control_mode(ctrl, true)
    }

    pub fn step_with_control_mode(
        &mut self,
        ctrl: GantryControl,
        enable_filter_and_admittance: bool,
    ) -> Result<()> {
        let dt = self.model.timestep();
        let rail_bias = self.live.qfrc_bias()[self.rail_dof];
        let rail_ff = (rail_bias + RAIL_SERVO_KV * ctrl.rail_v) / RAIL_SERVO_KP;
        let rail_cmd = (ctrl.rail_x + rail_ff).clamp(RAIL_TRAVEL_RANGE.0, RAIL_TRAVEL_RANGE.1);

        let mut q_cmd = if enable_filter_and_admittance {
            // First-order actuator bandwidth filter (tau = 6 ms) for realistic harmonic-drive response
            let alpha = dt / (ACTUATOR_LAG_TAU_S + dt);
            let filtered = match self.filtered_q_cmd {
                Some(prev) => {
                    let mut next = [0.0; 6];
                    for i in 0..6 {
                        next[i] = prev[i] + alpha * (ctrl.q_target[i] - prev[i]);
                    }
                    next
                }
                None => ctrl.q_target,
            };
            self.filtered_q_cmd = Some(filtered);
            filtered
        } else {
            self.filtered_q_cmd = Some(ctrl.q_target);
            ctrl.q_target
        };

        // Bounded Cartesian admittance compliance during rail insertion & tray seating
        if enable_filter_and_admittance && ctrl.compliant {
            let (f_site, _) = self.raw_wrist_wrench();
            let sm = &self.live.site_xmat()[self.ee_site * 9..self.ee_site * 9 + 9];
            let fx_w = sm[0] * f_site[0] + sm[1] * f_site[1] + sm[2] * f_site[2];
            let fy_w = sm[3] * f_site[0] + sm[4] * f_site[1] + sm[5] * f_site[2];
            let fz_w = sm[6] * f_site[0] + sm[7] * f_site[1] + sm[8] * f_site[2];
            let expected_weight_n =
                (GRIPPER_STATIC_MASS_KG + if ctrl.carrying { self.payload_mass_kg } else { 0.0 })
                    * 9.81;
            let contact_f = [fx_w, fy_w, fz_w + expected_weight_n];
            let deadband = 2.5;
            let mut desired_dx = [0.0; 3];
            let gains = [0.00018, 0.00014, 0.00005];
            let clamps = [0.0035, 0.0025, 0.0008];
            for axis in 0..3 {
                let mag = contact_f[axis].abs();
                if mag > deadband {
                    let eff = (mag - deadband) * contact_f[axis].signum();
                    desired_dx[axis] = (eff * gains[axis]).clamp(-clamps[axis], clamps[axis]);
                }
                self.admittance_offset_m[axis] +=
                    0.18 * (desired_dx[axis] - self.admittance_offset_m[axis]);
            }
            let norm_dx = (self.admittance_offset_m[0].powi(2)
                + self.admittance_offset_m[1].powi(2)
                + self.admittance_offset_m[2].powi(2))
            .sqrt();
            if norm_dx > 1e-5 {
                let nv = self.model.nv();
                self.model
                    .jac_site(&self.live, self.ee_site, &mut self.jacp_buf, &mut self.jacr_buf);
                for (k, &dof) in self.arm.velocities.iter().enumerate() {
                    let dq = self.jacp_buf[dof] * self.admittance_offset_m[0]
                        + self.jacp_buf[nv + dof] * self.admittance_offset_m[1]
                        + self.jacp_buf[2 * nv + dof] * self.admittance_offset_m[2];
                    let (lo, hi) = self.arm.limits[k];
                    q_cmd[k] = (q_cmd[k] + dq.clamp(-0.012, 0.012)).clamp(lo, hi);
                }
            }
        } else {
            for slot in &mut self.admittance_offset_m {
                *slot *= 0.88;
            }
        }

        // Analytical Option A1/A2 structural compliance pitch coupling under braking moment
        let base_tau = self.live.actuator_force()[self.arm.actuators[1]];
        let flex_pitch_rad =
            (base_tau * self.mount_compliance_rad_per_nm).clamp(-0.0025, 0.0025);
        let (lo2, hi2) = self.arm.limits[1];
        q_cmd[1] = (q_cmd[1] - flex_pitch_rad).clamp(lo2, hi2);

        let mut feed = [0.0; 6];
        for (slot, (kv, qd)) in feed
            .iter_mut()
            .zip(ARM_SERVO_KV.iter().zip(&ctrl.qd_target))
        {
            *slot = kv * qd;
        }
        let payload = ctrl.carrying.then(|| self.tray_payload());
        servo::command(
            &self.model,
            &mut self.live,
            &self.arm,
            &ARM_SERVO_KP,
            &q_cmd,
            Some(&feed),
            payload,
        );
        {
            let c = self.live.ctrl_mut();
            c[self.door_act] = ctrl.door_rad;
            c[self.handle_act] = ctrl.handle_rad;
            c[self.fan_act] = ctrl.fan_rad_s;
            c[self.damper_act] = ctrl.damper_rad;
            c[self.clamp_act] = ctrl.clamp_m;
            c[self.rail_act] = rail_cmd;
        }

        self.model.step(&mut self.live, &mut self.stages);
        servo::settle(
            &self.model,
            &mut self.live,
            &mut self.stages,
            "Nonfinite ceiling gantry physics state",
        )
    }

    pub fn measure(&self, active_tray: usize) -> GantryMeasurement {
        let active = active_tray.min(MAX_TRAYS - 1);
        let rail_x = self.live.qpos()[self.rail_qpos];
        let joints = self.arm.joints(&self.live);
        let clamp_m = self.live.qpos()[self.clamp_qpos];
        let door_rad = self.live.qpos()[self.door_qpos];
        let fan_rad = self.live.qpos()[self.fan_qpos];
        let damper_rad = self.live.qpos()[self.damper_qpos];

        let mut trays = [[0.0; 7]; MAX_TRAYS];
        let mut tray_tilts_deg = [0.0; MAX_TRAYS];
        let mut tray_speeds_m_s = [0.0; MAX_TRAYS];
        for idx in 0..MAX_TRAYS {
            let body = self.tray_bodies[idx];
            trays[idx] = pose(&self.live, body);
            let tmat = &self.live.xmat()[body * 9..body * 9 + 9];
            let m = Matrix3::from_row_slice(tmat);
            let z_up = m.column(2);
            let roll_deg = z_up[1].atan2(z_up[2]).to_degrees();
            let pitch_deg = (-z_up[0]).atan2(z_up[2]).to_degrees();
            tray_tilts_deg[idx] = roll_deg.abs().max(pitch_deg.abs());

            let da = self.tray_dof[idx];
            let v = &self.live.qvel()[da..da + 3];
            tray_speeds_m_s[idx] = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
        }

        // Sum normal contact forces directly from each rail's left/right ledge
        // geoms rather than MuJoCo's stacked box `mjSENS_TOUCH` sensors on
        // `oven/mbco4_oven`, which accumulate forces from lower rails vertically.
        let mut oven_rail_touch_n = [0.0; MAX_TRAYS];
        let mut tray_oven_contacts = [[0usize; MAX_TRAYS]; MAX_TRAYS];
        let mut tray_prep_contacts = [0usize; MAX_TRAYS];
        let mut rack_slot_contacts = [0usize; MAX_TRAYS];
        let mut tray_rack_contacts = [[0usize; MAX_TRAYS]; MAX_TRAYS];
        let mut gripper_tray_contacts = [0usize; MAX_TRAYS];
        let mut obstacle_contacts = 0usize;
        let mut unexpected_arm_contacts = 0usize;

        for (index, contact) in self.live.contacts().iter().enumerate() {
            if contact.dist >= 0.0 || contact.geom1 < 0 || contact.geom2 < 0 {
                continue;
            }
            let g1 = contact.geom1 as usize;
            let g2 = contact.geom2 as usize;
            let n1 = self.names.geometry[g1].as_str();
            let n2 = self.names.geometry[g2].as_str();

            if n1 == "gantry_rack_obstacle_box" || n2 == "gantry_rack_obstacle_box" {
                let other = if n1 == "gantry_rack_obstacle_box" {
                    n2
                } else {
                    n1
                };
                if tray_index_of(other).is_some() || other.starts_with("arm/") {
                    obstacle_contacts += 1;
                }
            }

            if let Some(t_idx) = tray_index_of(n1).or_else(|| tray_index_of(n2)) {
                let other = if tray_index_of(n1).is_some() { n2 } else { n1 };
                if let Some(r_idx) = oven_rail_index_of(other) {
                    tray_oven_contacts[t_idx][r_idx] += 1;
                    let force = self.model.contact_force(&self.live, index);
                    if force[0].is_finite() {
                        oven_rail_touch_n[r_idx] += force[0].max(0.0);
                    }
                }
                if is_prep_cradle_rail(other) {
                    tray_prep_contacts[t_idx] += 1;
                }
                if let Some(s_idx) = rack_slot_index_of(other) {
                    rack_slot_contacts[s_idx] += 1;
                    tray_rack_contacts[t_idx][s_idx] += 1;
                }
                if other.starts_with("arm/grip/") {
                    gripper_tray_contacts[t_idx] += 1;
                }
            }

            let a1 = n1.starts_with("arm/fairino-fr10__");
            let a2 = n2.starts_with("arm/fairino-fr10__");
            if a1 ^ a2 {
                let other = if a1 { n2 } else { n1 };
                if !other.starts_with("arm/") && !other.starts_with("gantry_") {
                    unexpected_arm_contacts += 1;
                }
            }
        }

        let (raw_f, raw_t) = self.raw_wrist_wrench();
        let wrist_force_n = [round_1(raw_f[0]), round_1(raw_f[1]), round_1(raw_f[2])];
        let wrist_torque_nm = [round_2(raw_t[0]), round_2(raw_t[1]), round_2(raw_t[2])];

        let act_f = self.live.actuator_force();
        let ranges = self.model.actuator_forcerange();
        let mut peak_ratio = 0.0_f64;
        for &aid in &self.arm.actuators {
            let max_f = ranges[aid * 2].abs().max(ranges[aid * 2 + 1].abs()).max(1.0);
            peak_ratio = peak_ratio.max(act_f[aid].abs() / max_f);
        }

        GantryMeasurement {
            rail_x,
            joints,
            clamp_m,
            door_rad,
            fan_rad,
            damper_rad,
            active_tray: active,
            trays,
            tray_tilts_deg,
            tray_speeds_m_s,
            tray_pose: trays[active],
            tray_tilt_deg: tray_tilts_deg[active],
            tray_speed_m_s: tray_speeds_m_s[active],
            oven_rail_touch_n,
            oven_rail2_touch_n: oven_rail_touch_n[1],
            tray_oven_contacts,
            tray_prep_contacts,
            rack_slot_contacts,
            tray_rack_contacts,
            rack_slot7_contacts: rack_slot_contacts[2],
            gripper_tray_contacts,
            obstacle_contacts,
            unexpected_arm_contacts,
            wrist_force_n,
            wrist_torque_nm,
            peak_torque_ratio: round_3(peak_ratio),
        }
    }

    pub fn contacts(&self) -> Result<Vec<ContactPair>> {
        self.names.pairs(&self.model, &self.live)
    }
}
