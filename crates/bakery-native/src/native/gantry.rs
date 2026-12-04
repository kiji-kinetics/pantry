//! The Option A1/A2 ceiling gantry workcell in MuJoCo 4.0.0: an overhead
//! X-rail carriage carrying an inverted FAIRINO FR10 arm with a fork-and-rim
//! clamp gripper, a Maruzen MBCO-4ME convection oven with an articulated door
//! and four rail touch sensors, a prep table with tray cradle, a cooling speed
//! rack, and up to four independent freejoint baking trays.
use anyhow::{Result, ensure};
use nalgebra::{Matrix3, Matrix6, Vector3, Vector6};
use std::path::Path;

use super::{GeomNames, pose, required, restore_state};
use crate::artifact::ContactPair;
use crate::mj::{Data, Model, Object, Stages};

pub const MAX_TRAYS: usize = 4;
pub const TRAY_PREFIXES: [&str; MAX_TRAYS] = ["tray/", "tray2/", "tray3/", "tray4/"];
pub const RACK_SLOT_NUMBERS: [u8; MAX_TRAYS] = [5, 6, 7, 8];

/// High-stiffness industrial servo gains `(kp, kv)` matching `ORCH_ARM_SERVO_SPECS`.
pub const ARM_SERVO_KP_KV: [(f64, f64); 6] = [
    (1800.0, 140.0),
    (2200.0, 165.0),
    (1600.0, 125.0),
    (900.0, 70.0),
    (650.0, 50.0),
    (450.0, 36.0),
];
pub const RAIL_SERVO_KP: f64 = 4500.0;
pub const RAIL_SERVO_KV: f64 = 440.0;
pub const RAIL_TRAVEL_RANGE: (f64, f64) = (-1.15, 1.82);
pub const TRAY_MASS_KG: f64 = 0.85;
pub const TRAY_COM_AHEAD_Y: f64 = 0.148;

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
    pub rack_slot_contacts: [usize; MAX_TRAYS],
    pub tray_rack_contacts: [[usize; MAX_TRAYS]; MAX_TRAYS],
    pub rack_slot7_contacts: usize,
    pub gripper_tray_contacts: [usize; MAX_TRAYS],
    pub obstacle_contacts: usize,
    pub unexpected_arm_contacts: usize,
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
    pub fan_rad_s: f64,
    pub damper_rad: f64,
    pub carrying: bool,
}

pub struct GantryEngine {
    model: Model,
    live: Data,
    ik: Data,
    rail_qpos: usize,
    rail_dof: usize,
    rail_act: usize,
    arm_qpos: [usize; 6],
    arm_dof: [usize; 6],
    arm_act: [usize; 6],
    arm_limits: [(f64, f64); 6],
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
    oven_touch_adrs: [usize; MAX_TRAYS],
    obstacle_mocap: usize,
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

impl GantryEngine {
    pub fn load(path: &Path) -> Result<Self> {
        let model = Model::load(path, "the ceiling gantry model")?;
        let names = GeomNames::read(&model);
        let (live, ik) = (model.make_data()?, model.make_data()?);

        let rail_jnt = id(&model, Object::Joint, "gantry_rail_slide")?;
        let rail_qpos = model.jnt_qposadr()[rail_jnt] as usize;
        let rail_dof = model.jnt_dofadr()[rail_jnt] as usize;
        let rail_act = id(&model, Object::Actuator, "gantry_rail_act")?;

        let mut arm_qpos = [0usize; 6];
        let mut arm_dof = [0usize; 6];
        let mut arm_act = [0usize; 6];
        let mut arm_limits = [(0.0, 0.0); 6];
        for i in 0..6 {
            let jnt = id(
                &model,
                Object::Joint,
                &format!("arm/fairino-fr10__j{}", i + 1),
            )?;
            arm_qpos[i] = model.jnt_qposadr()[jnt] as usize;
            arm_dof[i] = model.jnt_dofadr()[jnt] as usize;
            arm_act[i] = id(&model, Object::Actuator, &format!("arm_j{}_act", i + 1))?;
            arm_limits[i] = (model.jnt_range()[jnt * 2], model.jnt_range()[jnt * 2 + 1]);
        }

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
        let mut oven_touch_adrs = [0usize; MAX_TRAYS];
        for rail_idx in 0..MAX_TRAYS {
            let touch_sensor = id(
                &model,
                Object::Sensor,
                &format!("oven/mbco4_rail{}_touch", rail_idx + 1),
            )?;
            oven_touch_adrs[rail_idx] = model.sensor_adr()[touch_sensor] as usize;
        }

        let obstacle_body = id(&model, Object::Body, "gantry_rack_obstacle")?;
        let obstacle_mocap_raw = model.body_mocapid()[obstacle_body];
        ensure!(
            obstacle_mocap_raw >= 0,
            "gantry_rack_obstacle must be a mocap body"
        );
        let obstacle_mocap = obstacle_mocap_raw as usize;

        Ok(Self {
            model,
            live,
            ik,
            rail_qpos,
            rail_dof,
            rail_act,
            arm_qpos,
            arm_dof,
            arm_act,
            arm_limits,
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
            oven_touch_adrs,
            obstacle_mocap,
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
        restore_state(&self.model, &mut self.live, state, "gantry ", |_| Ok(()))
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
        self.live.qpos_mut()[self.rail_qpos] = rail_x;
        self.live.qvel_mut()[self.rail_dof] = 0.0;
        for (i, &q) in arm_q.iter().enumerate() {
            self.live.qpos_mut()[self.arm_qpos[i]] = q;
            self.live.qvel_mut()[self.arm_dof[i]] = 0.0;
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

    /// Damped-least-squares 6-DOF IK keeping the tray gripper 100% level
    /// (tool +X -> world +Y, tool +Y -> world -X, tool +Z -> world +Z).
    pub fn solve_level_ik(
        &mut self,
        rail_x: f64,
        target_pos: [f64; 3],
        seed_q: [f64; 6],
    ) -> Result<([f64; 6], f64, f64)> {
        self.model.reset(&mut self.ik);
        self.ik.qpos_mut()[self.rail_qpos] = rail_x;
        let mut q = seed_q;
        for (slot, &(lo, hi)) in q.iter_mut().zip(&self.arm_limits) {
            *slot = slot.clamp(lo, hi);
        }

        // Level end-effector columns: col0 = (0,1,0), col1 = (-1,0,0), col2 = (0,0,1)
        let r_des_c0 = Vector3::new(0.0, 1.0, 0.0);
        let r_des_c1 = Vector3::new(-1.0, 0.0, 0.0);
        let r_des_c2 = Vector3::new(0.0, 0.0, 1.0);
        let target = Vector3::from_row_slice(&target_pos);

        let nv = self.model.nv();
        let mut jacp = vec![0.0; 3 * nv];
        let mut jacr = vec![0.0; 3 * nv];

        for _ in 0..160 {
            for (&qpos_adr, &val) in self.arm_qpos.iter().zip(&q) {
                self.ik.qpos_mut()[qpos_adr] = val;
            }
            self.model.kinematics(&mut self.ik);
            self.model.com_pos(&mut self.ik);

            let sp = &self.ik.site_xpos()[self.ee_site * 3..self.ee_site * 3 + 3];
            let sm = &self.ik.site_xmat()[self.ee_site * 9..self.ee_site * 9 + 9];
            let pos = Vector3::new(sp[0], sp[1], sp[2]);
            let c0 = Vector3::new(sm[0], sm[3], sm[6]);
            let c1 = Vector3::new(sm[1], sm[4], sm[7]);
            let c2 = Vector3::new(sm[2], sm[5], sm[8]);

            let ep = target - pos;
            let er = 0.5 * (c0.cross(&r_des_c0) + c1.cross(&r_des_c1) + c2.cross(&r_des_c2));
            if ep.norm() < 5e-5 && er.norm() < 5e-5 {
                break;
            }

            self.model
                .jac_site(&self.ik, self.ee_site, &mut jacp, &mut jacr);
            let mut jac = Matrix6::zeros();
            for col in 0..6 {
                let dof = self.arm_dof[col];
                for row in 0..3 {
                    jac[(row, col)] = jacp[row * nv + dof];
                    jac[(row + 3, col)] = 0.35 * jacr[row * nv + dof];
                }
            }
            let err = Vector6::new(ep[0], ep[1], ep[2], 0.35 * er[0], 0.35 * er[1], 0.35 * er[2]);
            let a = jac * jac.transpose() + Matrix6::identity() * 8e-4;
            let Some(solved) = a.lu().solve(&err) else {
                break;
            };
            let mut dq = jac.transpose() * solved;
            let step = dq.norm();
            if step > 0.22 {
                dq *= 0.22 / step;
            }
            for i in 0..6 {
                q[i] = (q[i] + dq[i]).clamp(self.arm_limits[i].0, self.arm_limits[i].1);
            }
        }

        for (&qpos_adr, &val) in self.arm_qpos.iter().zip(&q) {
            self.ik.qpos_mut()[qpos_adr] = val;
        }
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

    fn payload_gravity_ff(&self, carrying: bool) -> [f64; 6] {
        if !carrying {
            return [0.0; 6];
        }
        let nv = self.model.nv();
        let mut jacp = vec![0.0; 3 * nv];
        let mut jacr = vec![0.0; 3 * nv];
        self.model
            .jac_site(&self.live, self.ee_site, &mut jacp, &mut jacr);
        let sm = &self.live.site_xmat()[self.ee_site * 9..self.ee_site * 9 + 9];
        let r_com = Vector3::new(sm[0], sm[3], sm[6]) * TRAY_COM_AHEAD_Y;
        let f_up = Vector3::new(0.0, 0.0, TRAY_MASS_KG * 9.81);
        let tau_up = r_com.cross(&f_up);
        let mut out = [0.0; 6];
        for (slot, &dof) in out.iter_mut().zip(&self.arm_dof) {
            let jp = Vector3::new(jacp[dof], jacp[nv + dof], jacp[2 * nv + dof]);
            let jr = Vector3::new(jacr[dof], jacr[nv + dof], jacr[2 * nv + dof]);
            *slot = jp.dot(&f_up) + jr.dot(&tau_up);
        }
        out
    }

    pub fn step_with_control(&mut self, ctrl: GantryControl) -> Result<()> {
        let tau_pay = self.payload_gravity_ff(ctrl.carrying);
        let rail_bias = self.live.qfrc_bias()[self.rail_dof];
        let rail_ff = (rail_bias + RAIL_SERVO_KV * ctrl.rail_v) / RAIL_SERVO_KP;
        let rail_cmd = (ctrl.rail_x + rail_ff).clamp(RAIL_TRAVEL_RANGE.0, RAIL_TRAVEL_RANGE.1);

        let mut arm_cmds = [0.0; 6];
        for i in 0..6 {
            let (kp, kv) = ARM_SERVO_KP_KV[i];
            let bias = self.live.qfrc_bias()[self.arm_dof[i]];
            let ff = (bias + tau_pay[i] + kv * ctrl.qd_target[i]) / kp;
            arm_cmds[i] = ctrl.q_target[i] + ff;
        }

        {
            let c = self.live.ctrl_mut();
            c[self.door_act] = ctrl.door_rad;
            c[self.handle_act] = 0.0;
            c[self.fan_act] = ctrl.fan_rad_s;
            c[self.damper_act] = ctrl.damper_rad;
            c[self.clamp_act] = ctrl.clamp_m;
            c[self.rail_act] = rail_cmd;
            for i in 0..6 {
                c[self.arm_act[i]] = arm_cmds[i];
            }
        }

        self.model.step(&mut self.live, &mut self.stages);
        self.model
            .forward_after_step(&mut self.live, &mut self.stages);
        ensure!(
            self.live.qpos().iter().all(|v| v.is_finite())
                && self.live.qvel().iter().all(|v| v.is_finite()),
            "Nonfinite ceiling gantry physics state"
        );
        Ok(())
    }

    pub fn measure(&self, active_tray: usize) -> GantryMeasurement {
        let active = active_tray.min(MAX_TRAYS - 1);
        let rail_x = self.live.qpos()[self.rail_qpos];
        let mut joints = [0.0; 6];
        for (slot, &qpos_adr) in joints.iter_mut().zip(&self.arm_qpos) {
            *slot = self.live.qpos()[qpos_adr];
        }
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

        let mut oven_rail_touch_n = [0.0; MAX_TRAYS];
        for (slot, &adr) in oven_rail_touch_n.iter_mut().zip(&self.oven_touch_adrs) {
            *slot = self.live.sensordata()[adr];
        }

        let mut rack_slot_contacts = [0usize; MAX_TRAYS];
        let mut tray_rack_contacts = [[0usize; MAX_TRAYS]; MAX_TRAYS];
        let mut gripper_tray_contacts = [0usize; MAX_TRAYS];
        let mut obstacle_contacts = 0usize;
        let mut unexpected_arm_contacts = 0usize;

        for (g1, g2) in GeomNames::penetrating(&self.live) {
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
            rack_slot_contacts,
            tray_rack_contacts,
            rack_slot7_contacts: rack_slot_contacts[2],
            gripper_tray_contacts,
            obstacle_contacts,
            unexpected_arm_contacts,
        }
    }

    pub fn contacts(&self) -> Result<Vec<ContactPair>> {
        self.names.pairs(&self.model, &self.live)
    }
}
