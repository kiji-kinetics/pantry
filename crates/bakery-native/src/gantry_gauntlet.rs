//! Offline high-fidelity T0–T4 CRN perturbation gauntlet runner using the
//! exact production Rust gantry controller (`gantry_control` + `GantryEngine`).
//!
//! Python (`scripts/bakery-mujoco/gantry_workcell/verify_highfi_gauntlet.py`)
//! handles MjSpec perturbation authoring and summary reporting, while this
//! native-only runner executes the production Rust controller so offline
//! physics verification and production control never diverge.
#![cfg(not(target_os = "emscripten"))]

use std::collections::{BTreeMap, VecDeque};
use std::path::PathBuf;

use anyhow::{Context, Result};
use nalgebra::Matrix3;
use serde::{Deserialize, Serialize};

use crate::artifact::read_json;
use crate::gantry_cell::{Ended, RunningState};
use crate::gantry_control::{
    CLAMP_OPEN_M, ControlMode, DoorActuation, Failure, Fault, GantrySetup, Mode, SETTLE_MARGIN_S,
    TransitKind, build_plan, sample_plan,
};
use crate::mj::Object;
use crate::native::{GantryEngine, TRAY_MASS_KG};

const PASTRY_COUNT: usize = 6;
const PASTRY_MASS_KG: f64 = 0.065;
const GRIPPER_STATIC_MASS_KG: f64 = 1.25;
const PASTRY_OFFSETS: [(f64, f64); PASTRY_COUNT] = [
    (-0.115, -0.068),
    (-0.115, 0.068),
    (0.0, -0.068),
    (0.0, 0.068),
    (0.115, -0.068),
    (0.115, 0.068),
];

const TRACK_BODIES: &[&str] = &[
    "gantry_carriage",
    "gantry_lift_plate",
    "arm/fairino-fr10__base_link",
    "arm/fairino-fr10__shoulder_link",
    "arm/fairino-fr10__upperarm_link",
    "arm/fairino-fr10__forearm_link",
    "arm/fairino-fr10__wrist1_link",
    "arm/fairino-fr10__wrist2_link",
    "arm/fairino-fr10__wrist3_link",
    "arm/grip/cell_gripper",
    "arm/grip/cell_upper_jaw",
    "oven/mbco4_door",
    "oven/mbco4_handle",
    "oven/mbco4_fan",
    "oven/mbco4_damper",
    "tray/mbco4_tray",
    "dyn_pastry_1",
    "dyn_pastry_2",
    "dyn_pastry_3",
    "dyn_pastry_4",
    "dyn_pastry_5",
    "dyn_pastry_6",
    "dress_pack_seg_0",
    "dress_pack_seg_1",
    "dress_pack_seg_2",
    "dress_pack_seg_3",
    "dress_pack_seg_4",
    "dress_pack_seg_5",
];

fn default_mass_scale() -> f64 {
    1.0
}

fn default_fault() -> String {
    "none".to_owned()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GauntletRequest {
    pub xml_path: PathBuf,
    pub setup_path: PathBuf,
    pub tier: String,
    pub seed: u32,
    pub compliant_mode: bool,
    #[serde(default)]
    pub option_a2: bool,
    #[serde(default)]
    pub tray_dx_m: f64,
    #[serde(default)]
    pub tray_dy_m: f64,
    #[serde(default)]
    pub tray_yaw_rad: f64,
    #[serde(default)]
    pub tray_dz_warp_m: f64,
    #[serde(default = "default_mass_scale")]
    pub mass_scale: f64,
    #[serde(default)]
    pub delay_steps: usize,
    #[serde(default)]
    pub mid_transit_bump_n: f64,
    #[serde(default = "default_fault")]
    pub fault: String,
    #[serde(default)]
    pub export_rollout_fps: usize,
}

#[derive(Debug, Serialize)]
pub struct RolloutFrame {
    pub t: f64,
    pub phase: String,
    #[serde(rename = "railX")]
    pub rail_x: f64,
    #[serde(rename = "railV")]
    pub rail_v: f64,
    pub joints: [f64; 6],
    pub qd: [f64; 6],
    #[serde(rename = "clampM")]
    pub clamp_m: f64,
    #[serde(rename = "doorRad")]
    pub door_rad: f64,
    #[serde(rename = "fanRadS")]
    pub fan_rad_s: f64,
    #[serde(rename = "wristForceN")]
    pub wrist_force_n: [f64; 3],
    #[serde(rename = "wristTorqueNm")]
    pub wrist_torque_nm: [f64; 3],
    #[serde(rename = "ovenRail2TouchN")]
    pub oven_rail2_touch_n: f64,
    pub poses: BTreeMap<String, [f64; 7]>,
}

#[derive(Debug, Serialize)]
pub struct RolloutExport {
    pub fps: usize,
    pub frames: Vec<RolloutFrame>,
}

#[derive(Debug, Serialize)]
pub struct GauntletResult {
    pub tier: String,
    pub seed: u32,
    pub controller: &'static str,
    pub engine: &'static str,
    pub passed: bool,
    pub abort_fault: Option<String>,
    pub expected_fault: String,
    pub oven_err_mm: Option<f64>,
    pub oven_touch_n: Option<f64>,
    pub rack_err_mm: Option<f64>,
    pub rack_contacts: usize,
    pub max_pastry_drift_mm: f64,
    pub pastry_spilled: bool,
    pub max_wrist_force_n: f64,
    pub contact_peak_wrist_force_n: f64,
    pub unexpected_contacts: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rollout: Option<RolloutExport>,
}

fn round_n(value: f64, digits: i32) -> f64 {
    let scale = 10.0_f64.powi(digits);
    (value * scale).round() / scale
}

pub fn run_episode(req: GauntletRequest) -> Result<GauntletResult> {
    let setup: GantrySetup = read_json(&req.setup_path)?;
    let mut engine = GantryEngine::load(&req.xml_path)?;
    let combined_payload_kg =
        (TRAY_MASS_KG + PASTRY_COUNT as f64 * PASTRY_MASS_KG) * req.mass_scale;
    engine.configure_station(req.option_a2, TRAY_MASS_KG);
    engine.set_payload_compensation_mass_kg(combined_payload_kg);

    let plan = build_plan(
        &mut engine,
        &setup,
        Mode::FullBakeCycle,
        1,
        DoorActuation::Motorized,
    )?;

    let obstacle = if req.fault == "blocked_rack" {
        plan.obstacle_target_pos
    } else {
        setup.obstacle_parked_pos
    };
    engine.set_obstacle_pos(obstacle);

    let start_door = if req.fault == "closed_door" {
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

    // Resolve optional dynamic pastry bodies & freejoints present in high-fi XML.
    let mut pastry_bodies = Vec::with_capacity(PASTRY_COUNT);
    let mut pastry_qadrs = Vec::with_capacity(PASTRY_COUNT);
    for idx in 1..=PASTRY_COUNT {
        let bname = format!("dyn_pastry_{idx}");
        let jname = format!("dyn_pastry_{idx}_free");
        if let (Some(bid), Some(jid)) = (
            engine.model().id(Object::Body, &bname)?,
            engine.model().id(Object::Joint, &jname)?,
        ) {
            let qa = engine.model().jnt_qposadr()[jid] as usize;
            pastry_bodies.push(bid);
            pastry_qadrs.push(qa);
        }
    }

    // Apply initial tray perturbation and place dynamic pastries on the perturbed tray.
    let tray_qadr = engine.tray_qpos_adr(0);
    let tray_bid = engine.tray_body_id(0);
    let cy = req.tray_yaw_rad.cos();
    let sy = req.tray_yaw_rad.sin();
    let qw = (0.5 * req.tray_yaw_rad).cos();
    let qz = (0.5 * req.tray_yaw_rad).sin();
    let t_pos0 = [
        setup.prep_tray_pos[0] + req.tray_dx_m,
        setup.prep_tray_pos[1] + req.tray_dy_m,
        setup.prep_tray_pos[2] + req.tray_dz_warp_m.max(0.0),
    ];
    {
        let qpos = engine.live_mut().qpos_mut();
        qpos[tray_qadr..tray_qadr + 3].copy_from_slice(&t_pos0);
        qpos[tray_qadr + 3..tray_qadr + 7].copy_from_slice(&[qw, 0.0, 0.0, qz]);
        for (&qa, &(ox, oy)) in pastry_qadrs.iter().zip(PASTRY_OFFSETS.iter()) {
            let rx = ox * cy - oy * sy;
            let ry = ox * sy + oy * cy;
            qpos[qa..qa + 3].copy_from_slice(&[t_pos0[0] + rx, t_pos0[1] + ry, t_pos0[2] + 0.0155]);
            qpos[qa + 3..qa + 7].copy_from_slice(&[qw, 0.0, 0.0, qz]);
        }
    }
    {
        // Recompute kinematics and derived quantities after placing perturbed tray + pastries.
        let snapshot = engine.snapshot();
        engine.restore_snapshot(&snapshot)?;
    }

    let mut track_bids = Vec::new();
    if req.export_rollout_fps > 0 {
        for &name in TRACK_BODIES {
            if let Some(bid) = engine.model().id(Object::Body, name)? {
                track_bids.push((name.to_owned(), bid));
            }
        }
    }

    let dt = engine.timestep();
    let total_steps = ((plan.total_s + SETTLE_MARGIN_S) / dt).round() as usize;
    let rollout_stride = if req.export_rollout_fps > 0 {
        (1.0 / (dt * req.export_rollout_fps as f64))
            .round()
            .max(1.0) as usize
    } else {
        0
    };

    let rust_fault = match req.fault.as_str() {
        "closed_door" => Fault::ClosedDoor,
        "blocked_rack" => Fault::BlockedRack,
        "lost_grip" => Fault::LostGrip,
        _ => Fault::None,
    };
    let dead_gripper = req.fault == "dead_gripper";

    let mut cmd_queue: VecDeque<(f64, f64, [f64; 6], [f64; 6], f64)> = VecDeque::new();
    let mut running = RunningState::new("gauntlet");
    let mut completed = false;
    let mut abort_fault: Option<String> = None;
    let mut max_pastry_drift_mm = 0.0_f64;
    let mut pastry_spilled = false;
    let mut max_wrist_force_n = 0.0_f64;
    let mut contact_peak_wrist_force_n = 0.0_f64;

    let mut rollout_frames = Vec::new();
    let arm_dofs = engine.arm_dofs();
    let rail_dof = engine.rail_dof();

    for step in 0..total_steps {
        let t = step as f64 * dt;
        let ps = sample_plan(&plan, t, rust_fault);
        let phase_label = ps.label.to_owned();

        let control_mode = ps.control_mode;

        let transit = ps.transit;
        let mut ctrl = ps.control;
        if dead_gripper {
            ctrl.clamp_m = CLAMP_OPEN_M;
            ctrl.carrying = false;
        }

        // Optional T2 command latency queue.
        cmd_queue.push_back((
            ctrl.rail_x,
            ctrl.rail_v,
            ctrl.q_target,
            ctrl.qd_target,
            ctrl.clamp_m,
        ));
        let (rx_c, rv_c, q_c, qd_c, clamp_c) = if cmd_queue.len() > req.delay_steps {
            cmd_queue.pop_front().context("Empty latency queue")?
        } else {
            *cmd_queue.front().context("Empty latency queue")?
        };
        ctrl.rail_x = rx_c;
        ctrl.rail_v = rv_c;
        ctrl.q_target = q_c;
        ctrl.qd_target = qd_c;
        ctrl.clamp_m = clamp_c;
        ctrl.carrying = ctrl.carrying && clamp_c < 0.0;

        // Track wrist force telemetry (site norm + gravity-compensated contact force norm).
        if step > 200 {
            let (f_site, f_world) = engine.raw_wrist_force_world_n();
            let site_norm = (f_site[0].powi(2) + f_site[1].powi(2) + f_site[2].powi(2)).sqrt();
            max_wrist_force_n = max_wrist_force_n.max(site_norm);
            if control_mode == ControlMode::Compliant {
                let exp_w = (GRIPPER_STATIC_MASS_KG
                    + if clamp_c < 0.0 {
                        combined_payload_kg
                    } else {
                        0.0
                    })
                    * 9.81;
                let cf_norm =
                    (f_world[0].powi(2) + f_world[1].powi(2) + (f_world[2] + exp_w).powi(2)).sqrt();
                contact_peak_wrist_force_n = contact_peak_wrist_force_n.max(cf_norm);
            }
        }

        // Optional T3 mid-transit lateral disturbance bump on the tray body.
        {
            let xfrc = engine.live_mut().xfrc_applied_mut();
            xfrc.fill(0.0);
            if req.mid_transit_bump_n != 0.0
                && transit == TransitKind::PrepToOven
                && (0.4..=0.55).contains(&ps.phase_elapsed_s)
            {
                xfrc[tray_bid * 6] = req.mid_transit_bump_n;
            }
        }

        let (m, ended) = running.step(
            &mut engine,
            &setup,
            &plan,
            Mode::FullBakeCycle,
            &ps,
            ctrl,
            req.compliant_mode,
        )?;

        // Monitor dynamic pastry retention relative to tray deck frame.
        if !pastry_bodies.is_empty() {
            let live = engine.live();
            let tp = &live.xpos()[tray_bid * 3..tray_bid * 3 + 3];
            let tm = Matrix3::from_row_slice(&live.xmat()[tray_bid * 9..tray_bid * 9 + 9]);
            for (&pbid, &(ox, oy)) in pastry_bodies.iter().zip(PASTRY_OFFSETS.iter()) {
                let pp = &live.xpos()[pbid * 3..pbid * 3 + 3];
                let diff = nalgebra::Vector3::new(pp[0] - tp[0], pp[1] - tp[1], pp[2] - tp[2]);
                let rel = tm.transpose() * diff;
                let drift_mm = (rel[0] - ox).hypot(rel[1] - oy) * 1000.0;
                max_pastry_drift_mm = max_pastry_drift_mm.max(drift_mm);
                if rel[0].abs() > 0.21 || rel[1].abs() > 0.16 || rel[2] < -0.02 {
                    pastry_spilled = true;
                }
            }
        }

        if rollout_stride > 0 && step % rollout_stride == 0 {
            let live = engine.live();
            let mut poses = BTreeMap::new();
            for (name, bid) in &track_bids {
                let p = &live.xpos()[bid * 3..bid * 3 + 3];
                let q = &live.xquat()[bid * 4..bid * 4 + 4];
                poses.insert(
                    name.clone(),
                    [
                        round_n(p[0], 5),
                        round_n(p[1], 5),
                        round_n(p[2], 5),
                        round_n(q[0], 5),
                        round_n(q[1], 5),
                        round_n(q[2], 5),
                        round_n(q[3], 5),
                    ],
                );
            }
            let qvel = live.qvel();
            let mut qd = [0.0; 6];
            for (slot, &dof) in qd.iter_mut().zip(arm_dofs.iter()) {
                *slot = round_n(qvel[dof], 4);
            }
            let mut joints = [0.0; 6];
            for (slot, &val) in joints.iter_mut().zip(m.joints.iter()) {
                *slot = round_n(val, 5);
            }
            rollout_frames.push(RolloutFrame {
                t: round_n(t, 4),
                phase: phase_label,
                rail_x: round_n(m.rail_x, 5),
                rail_v: round_n(qvel[rail_dof], 4),
                joints,
                qd,
                clamp_m: round_n(m.clamp_m, 5),
                door_rad: round_n(m.door_rad, 5),
                fan_rad_s: round_n(ctrl.fan_rad_s, 2),
                wrist_force_n: [
                    round_n(m.wrist_force_n[0], 2),
                    round_n(m.wrist_force_n[1], 2),
                    round_n(m.wrist_force_n[2], 2),
                ],
                wrist_torque_nm: [
                    round_n(m.wrist_torque_nm[0], 3),
                    round_n(m.wrist_torque_nm[1], 3),
                    round_n(m.wrist_torque_nm[2], 3),
                ],
                oven_rail2_touch_n: round_n(m.oven_rail2_touch_n, 2),
                poses,
            });
        }
        match ended {
            None => {}
            Some(Ended::Completed) => {
                completed = true;
                break;
            }
            Some(Ended::Failed(reason)) => {
                let name = match reason {
                    Failure::OvenDoorClosed => "closed_door",
                    Failure::TrayDropped if dead_gripper => "dead_gripper",
                    Failure::TrayDropped => "lost_grip",
                    Failure::RackSlotBlocked => "blocked_rack",
                    Failure::OvenReceiptFailed => "oven_receipt_failed",
                    Failure::RackReceiptFailed => "rack_receipt_failed",
                    Failure::UnexpectedArmContact => "unexpected_arm_contact",
                    Failure::ExecutionError => "execution_error",
                };
                abort_fault = Some(name.to_owned());
                break;
            }
        }
    }

    let oven_rec = running.oven_receipts.first();
    let rack_rec = running.rack_receipts.first();
    let unexpected_contacts = running.unexpected_arm_contacts;
    let passed = if req.tier == "T4" {
        abort_fault.as_deref() == Some(req.fault.as_str())
    } else {
        completed && !pastry_spilled
    };

    Ok(GauntletResult {
        tier: req.tier,
        seed: req.seed,
        controller: if req.compliant_mode {
            "compliant_admittance"
        } else {
            "baseline_stiff"
        },
        engine: "rust-bakery-native",
        passed,
        abort_fault,
        expected_fault: req.fault,
        oven_err_mm: oven_rec.map(|r| round_n(r.pos_err_mm, 2)),
        oven_touch_n: oven_rec.map(|r| round_n(r.oven_rail2_touch_n, 2)),
        rack_err_mm: rack_rec.map(|r| round_n(r.pos_err_mm, 2)),
        rack_contacts: rack_rec.map_or(0, |r| r.rack_slot7_contacts),
        max_pastry_drift_mm: round_n(max_pastry_drift_mm, 2),
        pastry_spilled,
        max_wrist_force_n: round_n(max_wrist_force_n, 1),
        contact_peak_wrist_force_n: round_n(contact_peak_wrist_force_n, 1),
        unexpected_contacts,
        rollout: if req.export_rollout_fps > 0 {
            Some(RolloutExport {
                fps: req.export_rollout_fps,
                frames: rollout_frames,
            })
        } else {
            None
        },
    })
}
