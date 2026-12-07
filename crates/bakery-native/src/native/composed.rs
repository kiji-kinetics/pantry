//! What a composed workcell (Plan 107 Phase 5) adds to the transfer world:
//! several carrier bodies, an articulated oven door with its servo, box
//! obstacles, and the probes of the planner.
use anyhow::{Context, Result};
use std::collections::BTreeMap;

use super::transfer::{Composed, DoorJoint, Engine};
use super::{Contact, Point, point, pose, required};
use crate::artifact::IngredientLoad;
use crate::assets::Assets;
use crate::compose::{self, Composition, DOOR_JOINT, DOOR_SERVO, Presentation, WorkcellLayout};
use crate::mj::Object;

/// The tray's pose in the grasp: its centre from the grasp site, with the
/// tool's axes on the world's (`GRASP_OFFSET` of the transfer controller).
const TRAY_FROM_GRASP: [f64; 3] = [0.25, 0., 0.001];
/// The orientation of a tray that the forks carry or that rests at a site.
pub const TRAY_QUAT: [f64; 4] = [
    std::f64::consts::FRAC_1_SQRT_2,
    0.,
    0.,
    -std::f64::consts::FRAC_1_SQRT_2,
];
/// The jaw opening that a new cell starts with (`initialize_pose`).
const START_JAW_M: f64 = 0.035;

/// Where a probe puts the carrier that the operation handles.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ProbeTray {
    /// Out of the world: the forks slide below it, or it is released.
    Hidden,
    /// Where it is now: the empty tool must stay clear of it.
    Live,
    /// In the grasp of the tool.
    Carried,
}

impl Engine {
    /// The world of a layout: its composition compiled and checked, with
    /// each door and carrier at its start. No carrier is admitted.
    pub fn open_composed(
        assets: &Assets,
        layout: &WorkcellLayout,
        ingredients: IngredientLoad,
        clamp_force_n: f64,
        timestep: f64,
    ) -> Result<Self> {
        compose::require_kind(layout, compose::LayoutKind::Transfer)?;
        let Composition {
            spec,
            robot,
            carriers,
            door,
            ..
        } = compose::compose(assets, layout)?;
        let mut engine = Self::compose(spec, assets.robot_spec(&robot)?, ingredients, &carriers)?;
        compose::check_model(&engine.model)?;
        // The clamp limit recomputes the model's constants at its initial
        // pose: it comes before the start state of the world.
        engine.configure_clamp(clamp_force_n);
        engine.set_timestep(timestep);
        let lookup = |kind, name: &str| required(&engine.model, kind, name, "composed");
        let door = match door {
            None => None,
            Some(target) => {
                let joint = lookup(Object::Joint, DOOR_JOINT)?;
                Some(DoorJoint {
                    qpos: engine.model.jnt_qposadr()[joint] as usize,
                    dof: engine.model.jnt_dofadr()[joint] as usize,
                    actuator: lookup(Object::Actuator, DOOR_SERVO)?,
                    target,
                })
            }
        };
        let geometry = &engine.names.geometry;
        let obstacles = (0..geometry.len())
            .filter(|&id| geometry[id].starts_with("obstacle_"))
            .collect();
        let moving = (0..geometry.len())
            .filter(|&id| {
                geometry[id].starts_with("clamp_")
                    || (geometry[id].contains("__") && geometry[id].ends_with("__collision"))
            })
            .collect();
        if let Some(door) = &door {
            engine.live.qpos_mut()[door.qpos] = door.target;
        }
        engine.composed = Some(Composed {
            door,
            obstacles,
            moving,
        });
        engine.live.qpos_mut()[engine.clamp_qpos] = START_JAW_M;
        for index in 0..engine.carriers.len() {
            engine.active = index;
            engine.park_tray();
        }
        engine.active = 0;
        engine.model.forward(&mut engine.live);
        Ok(engine)
    }

    pub fn is_composed(&self) -> bool {
        self.composed.is_some()
    }

    pub fn carrier_count(&self) -> usize {
        self.carriers.len()
    }

    /// The carrier slot that the next operation or boundary change handles.
    pub fn select_carrier(&mut self, index: usize) -> Result<()> {
        anyhow::ensure!(index < self.carriers.len(), "No such carrier slot");
        self.active = index;
        Ok(())
    }

    pub fn active_carrier(&self) -> usize {
        self.active
    }

    /// The pose and the spatial velocity of a carrier slot's body.
    pub fn carrier(&self, index: usize) -> ([f64; 7], [f64; 6]) {
        (self.carrier_pose(index), self.carrier_speed(index))
    }

    /// The geometry in contact with a carrier slot's body, by name.
    pub fn carrier_contacts(&self, index: usize) -> Vec<String> {
        let Some(carrier) = self.carriers.get(index) else {
            return Vec::new();
        };
        let body = self.model.geom_bodyid();
        let mut touching = Vec::new();
        for (first, second) in super::GeomNames::penetrating(&self.live) {
            let on = (
                body[first] == carrier.body as i32,
                body[second] == carrier.body as i32,
            );
            if on.0 && !on.1 {
                touching.push(self.names.geometry[second].clone());
            } else if on.1 && !on.0 {
                touching.push(self.names.geometry[first].clone());
            }
        }
        touching.sort();
        touching.dedup();
        touching
    }

    /// The angle and the speed of the articulated door, in rad and rad/s.
    pub fn door(&self) -> Option<(f64, f64)> {
        let door = self.composed.as_ref()?.door.as_ref()?;
        Some((self.live.qpos()[door.qpos], self.live.qvel()[door.dof]))
    }

    /// The angle that the door servo holds.
    pub fn door_target(&self) -> Option<f64> {
        Some(self.composed.as_ref()?.door.as_ref()?.target)
    }

    pub fn set_door_target(&mut self, target: f64) {
        if let Some(door) = self.composed.as_mut().and_then(|c| c.door.as_mut()) {
            door.target = target;
        }
    }

    /// The grasp site of the arm at `angles`.
    pub fn grasp_at(&mut self, angles: &[f64; 6]) -> Point {
        self.work += 1;
        self.arm.set_joints(&mut self.ik, angles);
        self.model.kinematics(&mut self.ik);
        point(self.ik.site_xpos(), self.grasp)
    }

    /// The contacts of the world as it is now, with the arm at `angles`,
    /// the jaw open or closed, the handled carrier as `tray` says and the
    /// door at `door` (the angle that a planned door move ends at).
    pub fn probe_pose(
        &mut self,
        angles: &[f64; 6],
        closed: bool,
        tray: ProbeTray,
        door: Option<f64>,
    ) -> Vec<Contact<'_>> {
        self.work += 1;
        let open_jaw = self.open_jaw_m();
        self.probe.qpos_mut().copy_from_slice(self.live.qpos());
        self.arm.set_joints(&mut self.probe, angles);
        self.probe.qpos_mut()[self.clamp_qpos] = if closed { 0. } else { open_jaw };
        if let (Some(angle), Some(joint)) =
            (door, self.composed.as_ref().and_then(|c| c.door.as_ref()))
        {
            self.probe.qpos_mut()[joint.qpos] = angle;
        }
        if let Some(carrier) = self.carriers.get(self.active) {
            let at = match tray {
                ProbeTray::Live => None,
                ProbeTray::Hidden => Some(super::PARKED_TRAY),
                ProbeTray::Carried => {
                    self.model.kinematics(&mut self.probe);
                    let grasp = point(self.probe.site_xpos(), self.grasp);
                    Some([
                        grasp.x + TRAY_FROM_GRASP[0],
                        grasp.y + TRAY_FROM_GRASP[1],
                        grasp.z + TRAY_FROM_GRASP[2],
                        TRAY_QUAT[0],
                        TRAY_QUAT[1],
                        TRAY_QUAT[2],
                        TRAY_QUAT[3],
                    ])
                }
            };
            if let Some(at) = at {
                self.probe.qpos_mut()[carrier.qpos..carrier.qpos + 7].copy_from_slice(&at);
            }
        }
        self.model.forward(&mut self.probe);
        self.contacts(&self.probe)
    }

    /// The smallest distance, up to `margin`, between a box obstacle and
    /// the arm, the tool or (with `carried`) the handled carrier, at the
    /// pose of the last probe.
    pub fn probe_clearance(&self, carried: bool, margin: f64) -> f64 {
        let Some(composed) = &self.composed else {
            return margin;
        };
        let (centre, bound) = (self.probe.geom_xpos(), self.model.geom_rbound());
        let tray = self
            .carriers
            .get(self.active)
            .filter(|_| carried)
            .map(|carrier| carrier.geoms.as_slice())
            .unwrap_or_default();
        let mut nearest = margin;
        let moving = composed
            .moving
            .iter()
            .copied()
            .chain(tray.iter().map(|(id, _, _)| *id));
        for geom in moving {
            for &obstacle in &composed.obstacles {
                // Two bounding spheres farther apart than the margin cannot
                // hold a nearer pair of points.
                let apart = (point(centre, geom) - point(centre, obstacle)).norm()
                    - bound[geom]
                    - bound[obstacle];
                if apart >= nearest {
                    continue;
                }
                nearest =
                    nearest.min(
                        self.model
                            .geom_distance(&self.probe, geom, obstacle, nearest),
                    );
            }
        }
        nearest
    }

    /// The deepest penetration, at the pose of the last probe, between the
    /// handled carrier and a geometry that is no part of the tool.
    pub fn probe_tray_depth(&self) -> f64 {
        let Some(carrier) = self.carriers.get(self.active) else {
            return 0.;
        };
        let body = self.model.geom_bodyid();
        let mut deepest = 0_f64;
        for contact in self.probe.contacts() {
            let (first, second) = (contact.geom1 as usize, contact.geom2 as usize);
            let on = (
                body[first] == carrier.body as i32,
                body[second] == carrier.body as i32,
            );
            let other = match on {
                (true, false) => second,
                (false, true) => first,
                _ => continue,
            };
            if !self.names.geometry[other].starts_with("clamp_") {
                deepest = deepest.max(-contact.dist);
            }
        }
        deepest
    }

    /// What the baked setup file gave a recording and the scene, read from
    /// this world.
    pub fn presentation(&self, assets: &Assets, layout: &WorkcellLayout) -> Result<Presentation> {
        let robot = assets.robot_spec(self.ratings().robot())?;
        let body = |name: &str| required(&self.model, Object::Body, name, "composed");
        let robot_base = pose(&self.live, body(&robot.descriptor.base_body)?);
        let oven_pose = match &layout.oven {
            Some(_) => Some(pose(&self.live, body("mbco_oven")?)),
            None => None,
        };
        let bodies = [
            ("tool", "cell_gripper"),
            ("jaw", "cell_upper_jaw"),
            ("tray", "mbco_tray"),
        ];
        let colliding: Vec<usize> = self.carriers.first().map_or_else(Vec::new, |carrier| {
            carrier
                .geoms
                .iter()
                .filter(|(_, contype, conaffinity)| (contype | conaffinity) != 0)
                .map(|(id, _, _)| *id)
                .collect()
        });
        let mut sites = BTreeMap::new();
        for site in crate::intent::Site::all(layout) {
            let at = self
                .site(&site.model_site())
                .with_context(|| format!("The composition has no site {site}"))?;
            sites.insert(
                site.to_string(),
                [
                    at.x,
                    at.y,
                    at.z,
                    TRAY_QUAT[0],
                    TRAY_QUAT[1],
                    TRAY_QUAT[2],
                    TRAY_QUAT[3],
                ],
            );
        }
        Ok(Presentation {
            robot_base,
            fixture: compose::fixture_of(assets, layout, oven_pose)?,
            geometry: compose::geometry_snapshot(&self.model, &self.live, &bodies, &colliding)?,
            sites,
        })
    }
}
