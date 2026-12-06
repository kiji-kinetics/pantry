//! Coupled two-arm FAIRINO FR10 + shared Maruzen MBCO-4ME convection oven
//! world in MuJoCo 4.0.0 (`two_arm_workcell.py`). Both 6-DOF FR10 arms, both
//! overhead rim spanner grippers, and both free-joint 400 × 300 mm baking
//! trays share one collision space for exact inter-arm, tray-to-tray, and
//! oven-door clearance and contact auditing.
use anyhow::{Result, ensure};
use std::path::Path;

use super::{GeomNames, WorldCore, carried_tray_payload, point, pose, required, solve_world_ik};
use crate::artifact::ContactPair;
use crate::ik;
use crate::mj::{Data, Model, Object};
use crate::native::transfer::{SPANNER_CLOSED_JAW_M, SPANNER_OPEN_JAW_M};
use crate::servo::{self, Arm};

/// Carried tray + pastry load (0.85 kg tray + 1.00 kg batter/financiers).
const CARRIED_TRAY_MASS_KG: f64 = 1.85;
/// Tray CoM offset from `cell_grasp` in tool frame.
const CARRIED_TRAY_OFFSET: [f64; 3] = [0.0, 0.005, 0.003];

/// Damped least-squares IK limits matching `two_arm_workcell.py`.
const IK: ik::Limits = ik::Limits {
    iterations: 300,
    tolerance: 1e-5,
    damping: 1e-4,
};

/// One FR10 arm + overhead spanner gripper inside the coupled two-arm model.
struct ArmHandles {
    arm: Arm,
    gains: [f64; 6],
    jaw_qpos: usize,
    jaw_act: usize,
    grasp_site: usize,
    tool_body: usize,
    jaw_body: usize,
    geom_ids: Vec<usize>,
    geom_mask: Vec<bool>,
}

/// Control inputs applied to both arms before one 2 ms physics step.
#[derive(Clone, Copy, Debug)]
pub struct TwoArmControl {
    pub q1_cmd: [f64; 6],
    pub jaw1_m: f64,
    pub carry1: bool,
    pub q2_cmd: [f64; 6],
    pub jaw2_m: f64,
    pub carry2: bool,
}

/// Step-level collision and clearance audit for the coupled cell.
#[derive(Clone, Copy, Debug, Default)]
pub struct TwoArmAudit {
    pub arm_to_arm_contacts: usize,
    pub tray_to_tray_contacts: usize,
    pub door_contacts: usize,
    pub max_inter_arm_contact_n: f64,
    pub min_arm_to_arm_mm: Option<f64>,
    pub min_cobot1_to_door_mm: Option<f64>,
    pub min_cobot2_to_door_mm: Option<f64>,
    pub min_tray_to_tray_mm: Option<f64>,
}

/// Measured state of both arms and both free trays at one physics step.
#[derive(Clone, Debug)]
pub struct TwoArmMeasurement {
    pub cobot1_joints: [f64; 6],
    pub cobot2_joints: [f64; 6],
    pub cobot1_clamp_m: f64,
    pub cobot2_clamp_m: f64,
    pub cobot1_tool: [f64; 7],
    pub cobot1_jaw: [f64; 7],
    pub cobot2_tool: [f64; 7],
    pub cobot2_jaw: [f64; 7],
    pub cobot2_grasp_xyz: [f64; 3],
    pub tray_fresh: [f64; 7],
    pub tray_baked: [f64; 7],
}

pub struct TwoArmEngine {
    pub(crate) core: WorldCore,
    c1: ArmHandles,
    c2: ArmHandles,
    tray_fresh_body: usize,
    tray_baked_body: usize,
    tray_fresh_geoms: Vec<usize>,
    tray_baked_geoms: Vec<usize>,
    door_geoms: Vec<usize>,
    c1_group_geoms: Vec<usize>,
    c2_group_geoms: Vec<usize>,
    tf_mask: Vec<bool>,
    tb_mask: Vec<bool>,
    door_mask: Vec<bool>,
}

fn id(model: &Model, kind: Object, name: &str) -> Result<usize> {
    required(model, kind, name, "two-arm")
}

fn bind_arm(model: &Model, names: &GeomNames, prefix: &str) -> Result<ArmHandles> {
    let arm = Arm::bind_names(
        model,
        |index| {
            let joint = format!("{prefix}fairino-fr10__j{}", index + 1);
            let actuator = format!("{joint}__servo");
            (joint, actuator)
        },
        |kind, name| id(model, kind, name),
    )?;
    let gainprm = model.actuator_gainprm();
    let gains = std::array::from_fn(|i| gainprm[arm.actuators[i] * 10]);
    let jaw_jnt = id(model, Object::Joint, &format!("{prefix}clamp_opening"))?;
    let jaw_qpos = model.jnt_qposadr()[jaw_jnt] as usize;
    let jaw_act = id(model, Object::Actuator, &format!("{prefix}clamp_servo"))?;
    let grasp_site = id(model, Object::Site, &format!("{prefix}cell_grasp"))?;
    let tool_body = id(model, Object::Body, &format!("{prefix}cell_gripper"))?;
    let jaw_body = id(model, Object::Body, &format!("{prefix}cell_upper_jaw"))?;
    let contype = model.geom_contype();
    let mut geom_ids = Vec::new();
    let mut geom_mask = vec![false; model.ngeom()];
    for (g, name) in names.geometry.iter().enumerate() {
        if name.starts_with(prefix) && contype[g] != 0 {
            geom_ids.push(g);
            geom_mask[g] = true;
        }
    }
    Ok(ArmHandles {
        arm,
        gains,
        jaw_qpos,
        jaw_act,
        grasp_site,
        tool_body,
        jaw_body,
        geom_ids,
        geom_mask,
    })
}

fn payload_for(data: &Data, handle: &ArmHandles, carrying: bool) -> Option<crate::servo::Payload> {
    carrying.then(|| {
        carried_tray_payload(
            data,
            handle.grasp_site,
            handle.tool_body,
            CARRIED_TRAY_OFFSET,
            CARRIED_TRAY_MASS_KG,
        )
    })
}

fn min_group_distance_mm(
    model: &Model,
    data: &Data,
    group_a: &[usize],
    group_b: &[usize],
    distmax: f64,
) -> f64 {
    let mut best = distmax;
    for &ga in group_a {
        for &gb in group_b {
            let d = model.geom_distance(data, ga, gb, best);
            if d < best {
                best = d;
            }
        }
    }
    best * 1000.0
}

impl TwoArmEngine {
    pub fn load(path: &Path) -> Result<Self> {
        let model = Model::load(path, "the coupled two-arm oven model")?;
        let core = WorldCore::from_model(model)?;

        let c1 = bind_arm(&core.model, &core.names, "cobot1_")?;
        let c2 = bind_arm(&core.model, &core.names, "cobot2_")?;

        let tray_fresh_body = id(&core.model, Object::Body, "tray_fresh_mbco_tray")?;
        let tray_baked_body = id(&core.model, Object::Body, "tray_baked_mbco_tray")?;

        let contype = core.model.geom_contype();
        let ngeom = core.model.ngeom();
        let mut tray_fresh_geoms = Vec::new();
        let mut tray_baked_geoms = Vec::new();
        let mut door_geoms = Vec::new();
        let mut tf_mask = vec![false; ngeom];
        let mut tb_mask = vec![false; ngeom];
        let mut door_mask = vec![false; ngeom];

        for (g, name) in core.names.geometry.iter().enumerate() {
            if name.starts_with("tray_fresh_") && contype[g] != 0 {
                tray_fresh_geoms.push(g);
                tf_mask[g] = true;
            } else if name.starts_with("tray_baked_") && contype[g] != 0 {
                tray_baked_geoms.push(g);
                tb_mask[g] = true;
            }
            if name.contains("mbco4_door") || name.contains("mbco4_handle") {
                door_geoms.push(g);
                door_mask[g] = true;
            }
        }

        let mut c1_group_geoms = c1.geom_ids.clone();
        c1_group_geoms.extend_from_slice(&tray_fresh_geoms);
        let mut c2_group_geoms = c2.geom_ids.clone();
        c2_group_geoms.extend_from_slice(&tray_baked_geoms);

        Ok(Self {
            core,
            c1,
            c2,
            tray_fresh_body,
            tray_baked_body,
            tray_fresh_geoms,
            tray_baked_geoms,
            door_geoms,
            c1_group_geoms,
            c2_group_geoms,
            tf_mask,
            tb_mask,
            door_mask,
        })
    }

    pub fn fk_arm(&mut self, arm_index: usize, q: [f64; 6]) -> [f64; 3] {
        let handle = if arm_index == 0 { &self.c1 } else { &self.c2 };
        self.core.fk_site(&handle.arm, handle.grasp_site, q)
    }

    pub fn solve_ik_arm(
        &mut self,
        arm_index: usize,
        target: [f64; 3],
        seed: [f64; 6],
    ) -> Result<[f64; 6]> {
        let handle = if arm_index == 0 { &self.c1 } else { &self.c2 };
        let label = if arm_index == 0 { "cobot1" } else { "cobot2" };
        solve_world_ik(
            &self.core.model,
            &mut self.core.ik,
            &handle.arm,
            handle.grasp_site,
            target,
            seed,
            &IK,
            label,
        )
    }

    pub fn step_with_control(
        &mut self,
        ctrl: TwoArmControl,
        audit_distances: bool,
    ) -> Result<TwoArmAudit> {
        let p1 = payload_for(&self.core.live, &self.c1, ctrl.carry1);
        let p2 = payload_for(&self.core.live, &self.c2, ctrl.carry2);
        servo::command(
            &self.core.model,
            &mut self.core.live,
            &self.c1.arm,
            &self.c1.gains,
            &ctrl.q1_cmd,
            None,
            p1,
        );
        servo::command(
            &self.core.model,
            &mut self.core.live,
            &self.c2.arm,
            &self.c2.gains,
            &ctrl.q2_cmd,
            None,
            p2,
        );
        {
            let c = self.core.live.ctrl_mut();
            c[self.c1.jaw_act] = ctrl.jaw1_m.clamp(SPANNER_CLOSED_JAW_M, SPANNER_OPEN_JAW_M);
            c[self.c2.jaw_act] = ctrl.jaw2_m.clamp(SPANNER_CLOSED_JAW_M, SPANNER_OPEN_JAW_M);
        }
        self.core
            .model
            .step(&mut self.core.live, &mut self.core.stages);
        ensure!(
            self.core.live.valid(),
            "Two-arm MuJoCo step became nonfinite"
        );
        self.core
            .model
            .forward_after_step(&mut self.core.live, &mut self.core.stages);

        let mut audit = TwoArmAudit::default();
        for (idx, con) in self.core.live.contacts().iter().enumerate() {
            if con.dist >= 0.0 || con.geom1 < 0 || con.geom2 < 0 {
                continue;
            }
            let g1 = con.geom1 as usize;
            let g2 = con.geom2 as usize;
            let g1_side1 = self.c1.geom_mask[g1] || self.tf_mask[g1];
            let g2_side2 = self.c2.geom_mask[g2] || self.tb_mask[g2];
            let g2_side1 = self.c1.geom_mask[g2] || self.tf_mask[g2];
            let g1_side2 = self.c2.geom_mask[g1] || self.tb_mask[g1];
            if (g1_side1 && g2_side2) || (g2_side1 && g1_side2) {
                let force = self.core.model.contact_force(&self.core.live, idx);
                let fn_mag =
                    (force[0] * force[0] + force[1] * force[1] + force[2] * force[2]).sqrt();
                audit.max_inter_arm_contact_n = audit.max_inter_arm_contact_n.max(fn_mag);
                if (self.tf_mask[g1] && self.tb_mask[g2]) || (self.tf_mask[g2] && self.tb_mask[g1])
                {
                    audit.tray_to_tray_contacts += 1;
                } else {
                    audit.arm_to_arm_contacts += 1;
                }
            }
            let any_arm_or_tray_1 = self.c1.geom_mask[g1]
                || self.c2.geom_mask[g1]
                || self.tf_mask[g1]
                || self.tb_mask[g1];
            let any_arm_or_tray_2 = self.c1.geom_mask[g2]
                || self.c2.geom_mask[g2]
                || self.tf_mask[g2]
                || self.tb_mask[g2];
            if (any_arm_or_tray_1 && self.door_mask[g2])
                || (any_arm_or_tray_2 && self.door_mask[g1])
            {
                audit.door_contacts += 1;
            }
        }

        if audit_distances {
            const DISTMAX: f64 = 0.50;
            audit.min_arm_to_arm_mm = Some(min_group_distance_mm(
                &self.core.model,
                &self.core.live,
                &self.c1_group_geoms,
                &self.c2_group_geoms,
                DISTMAX,
            ));
            audit.min_cobot1_to_door_mm = Some(min_group_distance_mm(
                &self.core.model,
                &self.core.live,
                &self.c1_group_geoms,
                &self.door_geoms,
                DISTMAX,
            ));
            audit.min_cobot2_to_door_mm = Some(min_group_distance_mm(
                &self.core.model,
                &self.core.live,
                &self.c2_group_geoms,
                &self.door_geoms,
                DISTMAX,
            ));
            audit.min_tray_to_tray_mm = Some(min_group_distance_mm(
                &self.core.model,
                &self.core.live,
                &self.tray_fresh_geoms,
                &self.tray_baked_geoms,
                DISTMAX,
            ));
        }

        Ok(audit)
    }

    pub fn measure(&self) -> TwoArmMeasurement {
        let g2 = point(self.core.live.site_xpos(), self.c2.grasp_site);
        TwoArmMeasurement {
            cobot1_joints: self.c1.arm.joints(&self.core.live),
            cobot2_joints: self.c2.arm.joints(&self.core.live),
            cobot1_clamp_m: self.core.live.qpos()[self.c1.jaw_qpos],
            cobot2_clamp_m: self.core.live.qpos()[self.c2.jaw_qpos],
            cobot1_tool: pose(&self.core.live, self.c1.tool_body),
            cobot1_jaw: pose(&self.core.live, self.c1.jaw_body),
            cobot2_tool: pose(&self.core.live, self.c2.tool_body),
            cobot2_jaw: pose(&self.core.live, self.c2.jaw_body),
            cobot2_grasp_xyz: [g2.x, g2.y, g2.z],
            tray_fresh: pose(&self.core.live, self.tray_fresh_body),
            tray_baked: pose(&self.core.live, self.tray_baked_body),
        }
    }

    pub fn contact_pairs(&self) -> Result<Vec<ContactPair>> {
        self.core.contact_pairs()
    }
}

impl super::HasWorldCore for TwoArmEngine {
    fn world_core(&self) -> &WorldCore {
        &self.core
    }

    fn world_core_mut(&mut self) -> &mut WorldCore {
        &mut self.core
    }
}
