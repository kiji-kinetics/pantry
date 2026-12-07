//! Multi-body loose baking tins / moulds on the 400 × 300 mm MBCO-4ME spanner
//! tray in MuJoCo 4.0.0 (`loose_tin_tray.py` / `verify_loose_tin_limits.py`).
//!
//! Parses the verified `spanner-oven-nominal.xml` for FR10, UR5e, or FANUC
//! CRX-10iA/L, removes the rigid `cold_contents` mass block, tunes the steel
//! deck friction to `tin_friction`, and spawns 8 independent free-joint tins
//! (125 g each = 1.000 kg total payload) so MuJoCo simulates real sliding,
//! perimeter-rim collisions, and tipping under arm acceleration and tilt.
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use std::ffi::CString;
use std::path::Path;

use super::{WorldCore, carried_tray_payload, point, pose, required, solve_world_ik};
use crate::artifact::ContactPair;
use crate::assets::Setup;
use crate::ik;
use crate::mj::{Model, Object, Spec};
use crate::native::transfer::{SPANNER_CLOSED_JAW_M, SPANNER_OPEN_JAW_M};
use crate::robot::RobotSpec;
use crate::servo::{self, Arm};

pub const TIN_COUNT: usize = 8;
/// Deck top surface sits at local Z = 0.0030 m inside `mbco_tray`.
const TRAY_DECK_TOP_Z: f64 = 0.0030;
const TIN_MASS_KG: f64 = 0.125;
/// Nominal carried mass (0.85 kg tray shell + 1.00 kg loose tins).
const CARRIED_TRAY_MASS_KG: f64 = 1.85;
const CARRIED_TRAY_OFFSET: [f64; 3] = [0.0, 0.005, 0.003];

const IK: ik::Limits = ik::Limits {
    iterations: 350,
    tolerance: 1e-5,
    damping: 1e-5,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum TinRegime {
    Financier,
    TallMould,
}

#[derive(Clone, Copy, Debug)]
pub struct TinPlacement {
    pub local_xyz: [f64; 3],
    pub half_height_m: f64,
}

pub fn tin_layout(regime: TinRegime) -> [TinPlacement; TIN_COUNT] {
    let (xs, ys, half_h) = match regime {
        TinRegime::Financier => ([-0.135, -0.045, 0.045, 0.135], [-0.065, 0.065], 0.011),
        TinRegime::TallMould => ([-0.145, -0.065, 0.065, 0.145], [-0.070, 0.070], 0.024),
    };
    let mut out = [TinPlacement {
        local_xyz: [0.0; 3],
        half_height_m: half_h,
    }; TIN_COUNT];
    let mut idx = 0;
    for y in ys {
        for x in xs {
            out[idx] = TinPlacement {
                local_xyz: [x, y, TRAY_DECK_TOP_Z + half_h + 0.0002],
                half_height_m: half_h,
            };
            idx += 1;
        }
    }
    out
}

#[derive(Clone, Copy, Debug)]
pub struct LooseTinControl {
    pub q_cmd: [f64; 6],
    pub jaw_m: f64,
    pub carrying: bool,
}

#[derive(Clone, Debug)]
pub struct LooseTinStepStats {
    pub tray_vel_xy: [f64; 2],
    pub tray_tilt_deg: f64,
    pub step_max_slip_mm: f64,
    pub step_max_tin_tilt_deg: f64,
    pub hit_rim: bool,
    pub tipped_count: usize,
    pub ejected_count: usize,
    pub tray_err_mm: f64,
}

#[derive(Clone, Debug)]
pub struct LooseTinMeasurement {
    pub joints: [f64; 6],
    pub clamp_m: f64,
    pub tool: [f64; 7],
    pub jaw: [f64; 7],
    pub tray: [f64; 7],
    pub tins: [[f64; 7]; TIN_COUNT],
}

pub struct LooseTinEngine {
    pub(crate) core: WorldCore,
    arm: Arm,
    gains: [f64; 6],
    home_q: [f64; 6],
    grasp_site: usize,
    tool_body: usize,
    jaw_body: usize,
    tray_body: usize,
    tray_qpos: usize,
    tray_dof: usize,
    clamp_qpos: usize,
    clamp_act: usize,
    source_pos: [f64; 3],
    oven_pos: [f64; 3],
    tin_bodies: [usize; TIN_COUNT],
    tin_qpos: [usize; TIN_COUNT],
    tin_geom_mask: Vec<bool>,
    rim_geom_mask: Vec<bool>,
    placements: [TinPlacement; TIN_COUNT],
}

fn id(model: &Model, kind: Object, name: &str) -> Result<usize> {
    required(model, kind, name, "loose-tin")
}

fn compile_loose_tin(path: &Path, regime: TinRegime, tin_friction: f64) -> Result<Model> {
    let mut spec = Spec::parse(path)?;
    spec.delete_geom(c"cold_contents")
        .context("Spanner fixture has no cold_contents geom")?;
    {
        let mut top = spec
            .geom(c"table_top")
            .context("Spanner fixture has no table_top geom")?;
        top.set_contact(1, [0.004, 1.0], [0.99, 0.999, 0.001, 0.5, 2.0]);
    }
    {
        let mut deck = spec
            .geom(c"mbco4_tray_deck_col")
            .context("Spanner fixture has no mbco4_tray_deck_col geom")?;
        deck.set_friction([tin_friction, 0.005, 0.0005]);
        deck.set_priority(1);
    }
    let placements = tin_layout(regime);
    let cylinder = regime == TinRegime::TallMould;
    for (idx, tin) in placements.iter().enumerate() {
        let r = idx / 4;
        let c = idx % 4;
        let b_name = CString::new(format!("tin_r{r}_c{c}"))?;
        let j_name = CString::new(format!("tin_r{r}_c{c}_free"))?;
        let g_name = CString::new(format!("tin_r{r}_c{c}_col"))?;
        let size = if cylinder {
            [0.018, tin.half_height_m, 0.0]
        } else {
            [0.038, 0.024, tin.half_height_m]
        };
        spec.add_free_tin(
            c"world",
            [b_name.as_c_str(), j_name.as_c_str(), g_name.as_c_str()],
            tin.local_xyz,
            cylinder,
            size,
            TIN_MASS_KG,
            [tin_friction, 0.005, 0.0005],
        )?;
    }
    spec.compile()
}

fn local_in_tray(tray_pos: &[f64], tray_rot: &[f64], world_pos: &[f64]) -> [f64; 3] {
    let dx = world_pos[0] - tray_pos[0];
    let dy = world_pos[1] - tray_pos[1];
    let dz = world_pos[2] - tray_pos[2];
    // tray_rot is row-major 3x3; R^T * d multiplies columns of R with d.
    [
        tray_rot[0] * dx + tray_rot[3] * dy + tray_rot[6] * dz,
        tray_rot[1] * dx + tray_rot[4] * dy + tray_rot[7] * dz,
        tray_rot[2] * dx + tray_rot[5] * dy + tray_rot[8] * dz,
    ]
}

impl LooseTinEngine {
    pub fn load(
        xml_path: &Path,
        setup: &Setup,
        robot: &RobotSpec,
        regime: TinRegime,
        tin_friction: f64,
    ) -> Result<Self> {
        let mut core = WorldCore::from_model(compile_loose_tin(xml_path, regime, tin_friction)?)?;

        let arm = Arm::bind(&core.model, robot, |kind, name| id(&core.model, kind, name))?;
        let gainprm = core.model.actuator_gainprm();
        let gains = std::array::from_fn(|i| gainprm[arm.actuators[i] * 10]);

        let max_pos = arm.positions.iter().copied().max().unwrap_or(0);
        ensure!(
            setup.initial_state.len() > 1 + max_pos,
            "Spanner setup initial state is too short for arm joints"
        );
        let home_q = std::array::from_fn(|i| setup.initial_state[1 + arm.positions[i]]);

        let grasp_site = id(&core.model, Object::Site, "cell_grasp")?;
        let tool_body = id(&core.model, Object::Body, "cell_gripper")?;
        let jaw_body = id(&core.model, Object::Body, "cell_upper_jaw")?;
        let tray_body = id(&core.model, Object::Body, "mbco_tray")?;
        let tray_jnt = id(&core.model, Object::Joint, "mbco_tray_free")?;
        let tray_qpos = core.model.jnt_qposadr()[tray_jnt] as usize;
        let tray_dof = core.model.jnt_dofadr()[tray_jnt] as usize;
        let clamp_jnt = id(&core.model, Object::Joint, "clamp_opening")?;
        let clamp_qpos = core.model.jnt_qposadr()[clamp_jnt] as usize;
        let clamp_act = id(&core.model, Object::Actuator, "clamp_servo")?;
        let source_site = id(&core.model, Object::Site, "source_tray_center")?;
        let oven_site = id(&core.model, Object::Site, "mbco_slot_3")?;

        let placements = tin_layout(regime);
        let mut tin_bodies = [0usize; TIN_COUNT];
        let mut tin_qpos = [0usize; TIN_COUNT];
        let mut tin_geom_mask = vec![false; core.model.ngeom()];
        for idx in 0..TIN_COUNT {
            let r = idx / 4;
            let c = idx % 4;
            tin_bodies[idx] = id(&core.model, Object::Body, &format!("tin_r{r}_c{c}"))?;
            let jid = id(&core.model, Object::Joint, &format!("tin_r{r}_c{c}_free"))?;
            tin_qpos[idx] = core.model.jnt_qposadr()[jid] as usize;
            let gid = id(&core.model, Object::Geom, &format!("tin_r{r}_c{c}_col"))?;
            tin_geom_mask[gid] = true;
        }

        let mut rim_geom_mask = vec![false; core.model.ngeom()];
        for rim in [
            "mbco4_tray_front_rim_col",
            "mbco4_tray_rear_rim_col",
            "mbco4_tray_left_rim_col",
            "mbco4_tray_right_rim_col",
        ] {
            let gid = id(&core.model, Object::Geom, rim)?;
            rim_geom_mask[gid] = true;
        }

        core.model.forward(&mut core.live);
        let src = point(core.live.site_xpos(), source_site);
        let ovn = point(core.live.site_xpos(), oven_site);

        let mut engine = Self {
            core,
            arm,
            gains,
            home_q,
            grasp_site,
            tool_body,
            jaw_body,
            tray_body,
            tray_qpos,
            tray_dof,
            clamp_qpos,
            clamp_act,
            source_pos: [src.x, src.y, src.z],
            oven_pos: [ovn.x, ovn.y, ovn.z],
            tin_bodies,
            tin_qpos,
            tin_geom_mask,
            rim_geom_mask,
            placements,
        };
        engine.reset_initial();
        Ok(engine)
    }

    pub fn reset_initial(&mut self) {
        self.core.stages.clear();
        self.core.model.reset(&mut self.core.live);
        self.arm.set_joints(&mut self.core.live, &self.home_q);
        {
            let qpos = self.core.live.qpos_mut();
            qpos[self.clamp_qpos] = SPANNER_OPEN_JAW_M;
            qpos[self.tray_qpos..self.tray_qpos + 3].copy_from_slice(&self.source_pos);
            qpos[self.tray_qpos + 3..self.tray_qpos + 7].copy_from_slice(&[1.0, 0.0, 0.0, 0.0]);
            for (idx, tin) in self.placements.iter().enumerate() {
                let adr = self.tin_qpos[idx];
                qpos[adr] = self.source_pos[0] + tin.local_xyz[0];
                qpos[adr + 1] = self.source_pos[1] + tin.local_xyz[1];
                qpos[adr + 2] = self.source_pos[2] + tin.local_xyz[2];
                qpos[adr + 3..adr + 7].copy_from_slice(&[1.0, 0.0, 0.0, 0.0]);
            }
        }
        for v in self.core.live.qvel_mut() {
            *v = 0.0;
        }
        self.core.model.forward(&mut self.core.live);
    }

    pub fn home_q(&self) -> [f64; 6] {
        self.home_q
    }

    pub fn source_pos(&self) -> [f64; 3] {
        self.source_pos
    }

    pub fn oven_pos(&self) -> [f64; 3] {
        self.oven_pos
    }

    pub fn fk(&mut self, q: [f64; 6]) -> [f64; 3] {
        self.core.fk_site(&self.arm, self.grasp_site, q)
    }

    pub fn solve_ik(&mut self, target: [f64; 3], seed: [f64; 6]) -> Result<[f64; 6]> {
        solve_world_ik(
            &self.core.model,
            &mut self.core.ik,
            &self.arm,
            self.grasp_site,
            target,
            seed,
            &IK,
            "loose-tin",
        )
    }

    pub fn tin_locals(&self) -> [[f64; 3]; TIN_COUNT] {
        let tray_pos = &self.core.live.xpos()[self.tray_body * 3..self.tray_body * 3 + 3];
        let tray_rot = &self.core.live.xmat()[self.tray_body * 9..self.tray_body * 9 + 9];
        std::array::from_fn(|i| {
            let bid = self.tin_bodies[i];
            let tp = &self.core.live.xpos()[bid * 3..bid * 3 + 3];
            local_in_tray(tray_pos, tray_rot, tp)
        })
    }

    pub fn step_with_control(
        &mut self,
        ctrl: LooseTinControl,
        tin_local_0: &[[f64; 3]; TIN_COUNT],
    ) -> Result<LooseTinStepStats> {
        let payload = ctrl.carrying.then(|| {
            carried_tray_payload(
                &self.core.live,
                self.grasp_site,
                self.tool_body,
                CARRIED_TRAY_OFFSET,
                CARRIED_TRAY_MASS_KG,
            )
        });
        servo::command(
            &self.core.model,
            &mut self.core.live,
            &self.arm,
            &self.gains,
            &ctrl.q_cmd,
            None,
            payload,
        );
        self.core.live.ctrl_mut()[self.clamp_act] =
            ctrl.jaw_m.clamp(SPANNER_CLOSED_JAW_M, SPANNER_OPEN_JAW_M);

        self.core
            .model
            .step(&mut self.core.live, &mut self.core.stages);
        ensure!(
            self.core.live.valid(),
            "Loose-tin MuJoCo step became nonfinite"
        );
        self.core
            .model
            .forward_after_step(&mut self.core.live, &mut self.core.stages);

        let tray_vel_xy = [
            self.core.live.qvel()[self.tray_dof],
            self.core.live.qvel()[self.tray_dof + 1],
        ];
        let tray_pos = &self.core.live.xpos()[self.tray_body * 3..self.tray_body * 3 + 3];
        let tray_rot = &self.core.live.xmat()[self.tray_body * 9..self.tray_body * 9 + 9];
        let tray_tilt_deg = tray_rot[8].clamp(-1.0, 1.0).acos().to_degrees();

        let tray_z = [tray_rot[2], tray_rot[5], tray_rot[8]];
        let mut step_max_slip_mm = 0.0_f64;
        let mut step_max_tin_tilt_deg = 0.0_f64;
        let mut tipped_count = 0usize;
        let mut ejected_count = 0usize;

        for (idx, loc0) in tin_local_0.iter().enumerate() {
            let bid = self.tin_bodies[idx];
            let tp = &self.core.live.xpos()[bid * 3..bid * 3 + 3];
            let loc = local_in_tray(tray_pos, tray_rot, tp);
            let slip_mm = ((loc[0] - loc0[0]).powi(2) + (loc[1] - loc0[1]).powi(2)).sqrt() * 1000.0;
            step_max_slip_mm = step_max_slip_mm.max(slip_mm);

            let tin_rot = &self.core.live.xmat()[bid * 9..bid * 9 + 9];
            let dot = (tin_rot[2] * tray_z[0] + tin_rot[5] * tray_z[1] + tin_rot[8] * tray_z[2])
                .clamp(-1.0, 1.0);
            let tilt_deg = dot.acos().to_degrees();
            step_max_tin_tilt_deg = step_max_tin_tilt_deg.max(tilt_deg);
            if tilt_deg > 35.0 {
                tipped_count += 1;
            }
            if loc[0].abs() > 0.21 || loc[1].abs() > 0.16 || loc[2] < -0.02 {
                ejected_count += 1;
            }
        }

        let mut hit_rim = false;
        for con in self.core.live.contacts() {
            if con.geom1 < 0 || con.geom2 < 0 {
                continue;
            }
            let g1 = con.geom1 as usize;
            let g2 = con.geom2 as usize;
            if (self.tin_geom_mask[g1] && self.rim_geom_mask[g2])
                || (self.tin_geom_mask[g2] && self.rim_geom_mask[g1])
            {
                hit_rim = true;
                break;
            }
        }

        let dx = tray_pos[0] - self.oven_pos[0];
        let dy = tray_pos[1] - self.oven_pos[1];
        let dz = tray_pos[2] - (self.oven_pos[2] + 0.0005);
        let tray_err_mm = (dx * dx + dy * dy + dz * dz).sqrt() * 1000.0;

        Ok(LooseTinStepStats {
            tray_vel_xy,
            tray_tilt_deg,
            step_max_slip_mm,
            step_max_tin_tilt_deg,
            hit_rim,
            tipped_count,
            ejected_count,
            tray_err_mm,
        })
    }

    pub fn measure(&self) -> LooseTinMeasurement {
        LooseTinMeasurement {
            joints: self.arm.joints(&self.core.live),
            clamp_m: self.core.live.qpos()[self.clamp_qpos],
            tool: pose(&self.core.live, self.tool_body),
            jaw: pose(&self.core.live, self.jaw_body),
            tray: pose(&self.core.live, self.tray_body),
            tins: std::array::from_fn(|i| pose(&self.core.live, self.tin_bodies[i])),
        }
    }

    pub fn contact_pairs(&self) -> Result<Vec<ContactPair>> {
        self.core.contact_pairs()
    }
}

impl super::HasWorldCore for LooseTinEngine {
    fn world_core(&self) -> &WorldCore {
        &self.core
    }

    fn world_core_mut(&mut self) -> &mut WorldCore {
        &mut self.core
    }
}
