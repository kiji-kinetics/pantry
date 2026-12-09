//! The robot transfer world: an arm with a clamp gripper, a free tray, a
//! table, a rack or an oven, and in a persistent cell a free reference body.
use anyhow::{Context, Result, ensure};
use std::path::Path;

use super::{GeomNames, Point, point, pose, required, restore_state};
use crate::artifact::{BakeryTask, ContactPair, IngredientLoad, Layout, Sample};
use crate::ik::{self, Orientation};
use crate::limits::{Ratings, Reading};
use crate::mj::{self, Data, Model, Object, Spec, Stages};
use crate::robot::RobotSpec;
use crate::servo::{self, Arm, Payload};

pub const OPEN_JAW_M: f64 = 0.025;
pub const SPANNER_OPEN_JAW_M: f64 = 0.045;
pub const SPANNER_CLOSED_JAW_M: f64 = -0.015;
pub const SPANNER_MAX_CLAMP_N: f64 = 15.5;
/// Where a cell keeps its carrier body while no carrier is admitted: below the
/// floor, clear of every fixture, with its collisions disabled.
pub const PARKED_TRAY: [f64; 7] = [0., 0., -10., 1., 0., 0., 0.];

/// The solver limits of the transfer world.
const IK: ik::Limits = ik::Limits {
    iterations: 350,
    tolerance: 1e-5,
    damping: 1e-5,
};

/// A penetrating contact. Its names borrow the engine's geometry table.
pub struct Contact<'a> {
    pub first: &'a str,
    pub second: &'a str,
    pub involves_arm: bool,
    pub first_is_tray: bool,
    pub second_is_tray: bool,
}

/// One carrier body of the world: a tray with a free joint.
pub(super) struct Carrier {
    pub(super) body: usize,
    pub(super) qpos: usize,
    pub(super) dof: usize,
    // The tray's geometry with the collision masks it was compiled with.
    pub(super) geoms: Vec<(usize, i32, i32)>,
    pub(super) parked: bool,
}

/// The hinge of an articulated oven door and its position servo.
pub(super) struct DoorJoint {
    pub(super) qpos: usize,
    pub(super) dof: usize,
    pub(super) actuator: usize,
    /// The angle that the servo holds, in radians.
    pub(super) target: f64,
}

/// What a composed workcell adds to the transfer world (`native/composed.rs`).
pub(super) struct Composed {
    pub(super) door: Option<DoorJoint>,
    /// The box obstacles of the layout, by geometry id.
    pub(super) obstacles: Vec<usize>,
    /// The geometry of the arm and the tool.
    pub(super) moving: Vec<usize>,
}

pub struct Engine {
    pub(super) model: Model,
    pub(super) live: Data,
    pub(super) ik: Data,
    pub(super) probe: Data,
    pub(super) arm: Arm,
    pub(super) grasp: usize,
    /// The carrier bodies. A baked scene has one; a composed workcell has
    /// one for each carrier slot. An operation handles the active one.
    pub(super) carriers: Vec<Carrier>,
    pub(super) active: usize,
    pub(super) composed: Option<Composed>,
    tool: usize,
    jaw: usize,
    pub(super) clamp_qpos: usize,
    clamp_actuator: usize,
    is_spanner: bool,
    oven_shelf: u8,
    oven_supports: [String; 2],
    oven_guides: [String; 2],
    reference: Option<usize>,
    pub(super) names: GeomNames,
    /// For each geometry: the robot owns it.
    arm_geoms: Vec<bool>,
    pub(super) stages: Stages,
    /// Solver steps computed so far: integration steps, inverse-kinematics
    /// iterations and probe poses. An operation's budget counts them.
    pub(super) work: u64,
    ratings: Ratings,
    /// The force clamp of each arm actuator, in N·m.
    clamps: [f64; 6],
}

fn id(model: &Model, kind: Object, name: &str) -> Result<usize> {
    required(model, kind, name, "model")
}

/// Writes the cell's ingredient load, its table contact and, for a
/// persistent cell, its reference body into a fixture before compilation.
/// `contents` names the ingredient geometry of each carrier.
fn prepare(
    spec: &mut Spec,
    ingredients: IngredientLoad,
    persistent: bool,
    contents: &[String],
) -> Result<()> {
    for name in contents {
        let mut contents = spec
            .named_geom(name)?
            .context("Fixture has no ingredient geometry")?;
        contents.set_mass(ingredients.mass_kg);
        if ingredients.mass_kg == 0. {
            contents.set_collisions(0, 0);
        }
        // Tray local Y points forward; local X points toward negative lateral.
        let position = contents.position();
        position[0] = -f64::from(ingredients.lateral_mm) / 1000.;
        position[1] = f64::from(ingredients.forward_mm) / 1000.;
    }
    // Every world has one table (Refactor 16, step 5). The tray overhangs the
    // table's edge. With the default contact it sinks 0.18 mm there, tilts,
    // and creeps down that slope at 1 µm/s. A steel top does not yield: give
    // it the stiffest contact a 2 ms step supports, taking priority over the
    // tray's.
    let table_top_z = {
        let mut top = spec
            .geom(c"table_top")
            .context("Fixture has no table top")?;
        let z = top.position()[2];
        top.set_contact(1, [0.004, 1.], [0.99, 0.999, 0.001, 0.5, 2.]);
        z
    };
    if persistent {
        let table = spec
            .body_position(c"cell_table")
            .map(|table| *table)
            .context("Fixture has no source table for a reference body")?;
        // A 40 mm block resting on the table beyond the tray's far edge.
        // Every table_top box has half-height 0.02 m, so the top sits at table_top_z + 0.02 m.
        spec.add_free_box(
            c"world",
            [
                c"cell_reference",
                c"cell_reference_free",
                c"cell_reference_block",
            ],
            [table[0] + 0.22, table[1], table_top_z + 0.04],
            [0.02, 0.02, 0.02],
            0.2,
        )
        .context("Fixture has no source table for a reference body")?;
    }
    Ok(())
}

/// The fixture with the cell's layout, ingredient load and table, compiled.
fn compile(
    path: &Path,
    layout: Layout,
    ingredients: IngredientLoad,
    persistent: bool,
) -> Result<Model> {
    let mut spec = Spec::parse(path)?;
    if layout != Layout::Fixed {
        let rack = spec
            .body_position(c"cell_rack")
            .context("Fixture has no named rack body")?;
        let offset = layout.offset();
        rack[0] += offset[0];
        rack[1] += offset[1];
    }
    prepare(
        &mut spec,
        ingredients,
        persistent,
        &["cold_contents".to_owned()],
    )?;
    spec.compile()
}

impl Engine {
    pub fn load(
        path: &Path,
        layout: Layout,
        robot: &RobotSpec,
        ingredients: IngredientLoad,
        oven_shelf: Option<u8>,
    ) -> Result<Self> {
        Self::compile(path, layout, robot, ingredients, oven_shelf, false)
    }

    /// The same fixture for a persistent cell: it adds a free reference body
    /// on the source table that no operation touches.
    pub fn load_persistent(
        path: &Path,
        layout: Layout,
        robot: &RobotSpec,
        ingredients: IngredientLoad,
        oven_shelf: Option<u8>,
    ) -> Result<Self> {
        Self::compile(path, layout, robot, ingredients, oven_shelf, true)
    }

    fn compile(
        path: &Path,
        layout: Layout,
        robot: &RobotSpec,
        ingredients: IngredientLoad,
        oven_shelf: Option<u8>,
        persistent: bool,
    ) -> Result<Self> {
        ingredients.validate()?;
        let model = compile(path, layout, ingredients, persistent)?;
        Self::bind(model, robot, oven_shelf, persistent, &[String::new()])
    }

    /// The world of a composed workcell (`compose.rs`): the same fixture
    /// edits, then one carrier body for each slot of the layout.
    pub(super) fn compose(
        mut spec: Spec,
        robot: &RobotSpec,
        ingredients: IngredientLoad,
        carriers: &[String],
    ) -> Result<Self> {
        ingredients.validate()?;
        let contents: Vec<String> = carriers
            .iter()
            .map(|prefix| format!("{prefix}cold_contents"))
            .collect();
        prepare(&mut spec, ingredients, true, &contents)?;
        Self::bind(spec.compile()?, robot, None, true, carriers)
    }

    /// Binds the named objects of a compiled world. `carriers` gives the
    /// name prefix of each carrier body.
    fn bind(
        model: Model,
        robot: &RobotSpec,
        oven_shelf: Option<u8>,
        persistent: bool,
        carriers: &[String],
    ) -> Result<Self> {
        let names = GeomNames::read(&model);
        let arm_geoms = names
            .geometry
            .iter()
            .map(|name| robot.descriptor.slug.owns_geometry(name))
            .collect();
        let (live, ik, probe) = (model.make_data()?, model.make_data()?, model.make_data()?);
        let lookup = |kind, name: &str| id(&model, kind, name);
        let arm = Arm::bind(&model, robot, lookup)?;
        let mut bodies = Vec::with_capacity(carriers.len());
        for prefix in carriers {
            let body = lookup(Object::Body, &format!("{prefix}mbco_tray"))?;
            let joint = lookup(Object::Joint, &format!("{prefix}mbco_tray_free"))?;
            ensure!(
                model.jnt_type()[joint] == mj::JOINT_FREE,
                "Tray must have a free joint"
            );
            bodies.push(Carrier {
                body,
                qpos: model.jnt_qposadr()[joint] as usize,
                dof: model.jnt_dofadr()[joint] as usize,
                geoms: (0..model.ngeom())
                    .filter(|&id| model.geom_bodyid()[id] == body as i32)
                    .map(|id| (id, model.geom_contype()[id], model.geom_conaffinity()[id]))
                    .collect(),
                parked: false,
            });
        }
        let clamp = lookup(Object::Joint, "clamp_opening")?;
        let ratings = robot.ratings.clone();
        let range = model.actuator_forcerange();
        let clamps = std::array::from_fn(|index| range[arm.actuators[index] * 2 + 1]);
        ratings.check(&clamps)?;
        let is_spanner = names
            .geometry
            .iter()
            .any(|name| name == "clamp_spanner_jaw_front_pad_col");
        let shelf = oven_shelf.unwrap_or(if is_spanner { 2 } else { 3 });
        let (oven_supports, oven_guides) = if is_spanner {
            (
                [
                    format!("mbco4_rail_{shelf}_left_ledge_col"),
                    format!("mbco4_rail_{shelf}_right_ledge_col"),
                ],
                [
                    format!("mbco4_rail_{shelf}_left_guide_col"),
                    format!("mbco4_rail_{shelf}_right_guide_col"),
                ],
            )
        } else {
            (
                [
                    format!("mbco_rail_{shelf}_left"),
                    format!("mbco_rail_{shelf}_right"),
                ],
                [String::new(), String::new()],
            )
        };
        Ok(Self {
            grasp: lookup(Object::Site, "cell_grasp")?,
            tool: lookup(Object::Body, "cell_gripper")?,
            jaw: lookup(Object::Body, "cell_upper_jaw")?,
            clamp_qpos: model.jnt_qposadr()[clamp] as usize,
            clamp_actuator: lookup(Object::Actuator, "clamp_servo")?,
            is_spanner,
            oven_shelf: shelf,
            oven_supports,
            oven_guides,
            reference: if persistent {
                Some(lookup(Object::Body, "cell_reference")?)
            } else {
                None
            },
            carriers: bodies,
            active: 0,
            composed: None,
            arm,
            names,
            arm_geoms,
            stages: Stages::default(),
            work: 0,
            ratings,
            clamps,
            live,
            ik,
            probe,
            model,
        })
    }

    pub fn is_spanner(&self) -> bool {
        self.is_spanner
    }
    pub fn oven_shelf(&self) -> u8 {
        self.oven_shelf
    }
    pub fn is_default_oven_shelf(&self) -> bool {
        self.oven_shelf == if self.is_spanner { 2 } else { 3 }
    }
    pub fn oven_slot_point(&self) -> Result<Point> {
        if self.is_spanner {
            if self.oven_shelf == 2 {
                self.site("mbco_slot_3")
            } else {
                Ok(self.site(&format!("mbco4_rail{}_site", self.oven_shelf))?
                    + Point::new(0., 0., 0.0005))
            }
        } else {
            self.site(&format!("mbco_slot_{}", self.oven_shelf))
        }
    }
    pub fn task_destination_point(&self, task: BakeryTask) -> Result<Point> {
        match task {
            BakeryTask::Rack => self.site("rack_tray_center"),
            BakeryTask::Oven => self.oven_slot_point(),
            BakeryTask::Unload => self.site("source_tray_center"),
        }
    }
    pub fn oven_supports(&self) -> [&str; 2] {
        [
            self.oven_supports[0].as_str(),
            self.oven_supports[1].as_str(),
        ]
    }
    pub fn oven_guides(&self) -> [&str; 2] {
        [self.oven_guides[0].as_str(), self.oven_guides[1].as_str()]
    }
    pub fn open_jaw_m(&self) -> f64 {
        if self.is_spanner {
            SPANNER_OPEN_JAW_M
        } else {
            OPEN_JAW_M
        }
    }
    pub fn closed_jaw_m(&self) -> f64 {
        if self.is_spanner {
            SPANNER_CLOSED_JAW_M
        } else {
            -0.005
        }
    }
    pub fn timestep(&self) -> f64 {
        self.model.timestep()
    }
    pub fn set_timestep(&mut self, timestep: f64) {
        self.stages.clear();
        self.model.set_timestep(timestep);
    }
    pub fn time(&self) -> f64 {
        self.live.time()
    }
    pub fn limits(&self) -> &[(f64, f64); 6] {
        &self.arm.limits
    }

    /// The solver steps this engine has computed since it was made.
    pub fn work(&self) -> u64 {
        self.work
    }

    pub fn state(&self) -> Vec<f64> {
        self.model.state(&self.live)
    }

    pub fn restore(&mut self, state: &[f64]) -> Result<()> {
        let carriers = &self.carriers;
        restore_state(&self.model, &mut self.live, state, "", |data| {
            for carrier in carriers {
                let quat = &data.qpos()[carrier.qpos + 3..carrier.qpos + 7];
                ensure!(
                    (quat.iter().map(|v| v * v).sum::<f64>() - 1.).abs() < 1e-6,
                    "Invalid tray quaternion"
                );
            }
            Ok(())
        })
    }

    pub fn site(&self, name: &str) -> Result<Point> {
        let site = id(&self.model, Object::Site, name)?;
        Ok(point(self.live.site_xpos(), site))
    }

    pub fn set_start(&mut self, angles: &[f64; 6]) {
        self.arm.set_joints(&mut self.live, angles);
        self.model.forward(&mut self.live);
    }

    pub fn set_jaw(&mut self, opening: f64) {
        self.live.qpos_mut()[self.clamp_qpos] = opening;
        self.model.forward(&mut self.live);
    }

    /// The body of the carrier that an operation handles, if the world has
    /// a carrier.
    pub(super) fn tray(&self) -> Option<usize> {
        self.carriers.get(self.active).map(|carrier| carrier.body)
    }

    pub(super) fn write_carrier(&mut self, index: usize, pose: &[f64; 7]) {
        let Some(carrier) = self.carriers.get(index) else {
            return;
        };
        self.live.qpos_mut()[carrier.qpos..carrier.qpos + 7].copy_from_slice(pose);
        self.live.qvel_mut()[carrier.dof..carrier.dof + 6].fill(0.);
    }

    /// Writes the collision masks of a carrier's geometry: the masks it was
    /// compiled with, or none.
    fn mask_carrier(&mut self, index: usize, enabled: bool) {
        self.stages.clear();
        let Some(carrier) = self.carriers.get(index) else {
            return;
        };
        for &(id, contype, conaffinity) in &carrier.geoms {
            self.model.geom_contype_mut()[id] = if enabled { contype } else { 0 };
            self.model.geom_conaffinity_mut()[id] = if enabled { conaffinity } else { 0 };
        }
    }

    fn collide_tray(&mut self, enabled: bool) {
        if let Some(carrier) = self.carriers.get_mut(self.active) {
            carrier.parked = !enabled;
        }
        self.mask_carrier(self.active, enabled);
    }

    /// Makes the carrier body inactive: no collisions, held at its parking
    /// pose after every step. Nothing else in the world is written.
    pub fn park_tray(&mut self) {
        self.collide_tray(false);
        self.write_carrier(self.active, &PARKED_TRAY);
        self.model.forward(&mut self.live);
    }

    /// Makes the carrier body active at `pose`, at rest, with the collisions
    /// it was compiled with. Nothing else in the world is written.
    pub fn place_tray(&mut self, pose: &[f64; 7]) {
        self.collide_tray(true);

        self.write_carrier(self.active, pose);
        self.model.forward(&mut self.live);
    }

    /// The reference body's pose and spatial velocity, in a persistent cell.
    pub fn reference(&self) -> Option<([f64; 7], [f64; 6])> {
        let body = self.reference?;
        let velocity = self.model.body_velocity(&self.live, body);
        Some((pose(&self.live, body), velocity))
    }

    pub fn joints(&self) -> [f64; 6] {
        self.arm.joints(&self.live)
    }

    /// The fastest arm joint, in rad/s.
    pub fn arm_speed(&self) -> f64 {
        self.arm.speed(&self.live)
    }

    pub fn ratings(&self) -> &Ratings {
        &self.ratings
    }

    /// The force clamp of each arm actuator, in N·m.
    pub fn clamps(&self) -> &[f64; 6] {
        &self.clamps
    }

    /// The arm's limits at the last completed step. `carrying` asks for the
    /// grip's position on the tray while the tray hangs free: no geometry
    /// but the tool's touches it.
    pub fn reading(&self, carrying: bool) -> Reading<'_> {
        let (qvel, force) = (self.live.qvel(), self.live.actuator_force());
        let body = self.model.geom_bodyid();
        let owner = |geom: i32| body[geom as usize] as usize;
        let tray = self.tray();
        let held = |geom: i32| {
            let owner = owner(geom);
            owner == self.tool || owner == self.jaw || Some(owner) == tray
        };
        let mut penetration = 0_f64;
        let mut deepest = None;
        let mut supported = false;
        for contact in self
            .live
            .contacts()
            .iter()
            .filter(|contact| contact.dist < 0.)
        {
            let (first, second) = (contact.geom1, contact.geom2);
            if (held(first) || held(second)) && -contact.dist > penetration {
                penetration = -contact.dist;
                deepest = Some([first, second]);
            }
            let on_tray = (Some(owner(first)) == tray, Some(owner(second)) == tray);
            supported |= (on_tray.0 && !held(second)) || (on_tray.1 && !held(first));
        }
        let carried = tray.filter(|_| carrying && !supported).map(|tray| {
            // The grasp site in the tray's frame. The tray's rotation matrix
            // is row-major, so its transpose maps a world vector into the
            // tray. A tray that turns about the grip keeps this point; a
            // tray that slides in the grip moves it.
            let rotation = &self.live.xmat()[tray * 9..tray * 9 + 9];
            let offset = self.grasp_site() - point(self.live.xpos(), tray);
            std::array::from_fn(|axis| {
                (0..3)
                    .map(|row| rotation[row * 3 + axis] * offset[row])
                    .sum()
            })
        });
        Reading {
            speeds: std::array::from_fn(|index| qvel[self.arm.velocities[index]].abs()),
            clamped: std::array::from_fn(|index| {
                force[self.arm.actuators[index]].abs() >= self.clamps[index] - 1e-9
            }),
            penetration,
            deepest: deepest
                .map(|pair| pair.map(|geom| self.names.geometry[geom as usize].as_str())),
            carried,
        }
    }

    pub fn jaw_opening(&self) -> f64 {
        self.live.qpos()[self.clamp_qpos]
    }

    pub fn tray_speed(&self) -> [f64; 6] {
        self.carrier_speed(self.active)
    }

    pub(super) fn carrier_speed(&self, index: usize) -> [f64; 6] {
        self.carriers.get(index).map_or([0.; 6], |carrier| {
            std::array::from_fn(|axis| self.live.qvel()[carrier.dof + axis])
        })
    }

    pub(super) fn carrier_pose(&self, index: usize) -> [f64; 7] {
        self.carriers
            .get(index)
            .map_or(PARKED_TRAY, |carrier| pose(&self.live, carrier.body))
    }

    pub fn sample(&self, step: usize) -> Sample {
        let composed = self.composed.as_ref();
        Sample {
            step,
            joints: self.joints(),
            tray: self.carrier_pose(self.active),
            tool: pose(&self.live, self.tool),
            jaw: pose(&self.live, self.jaw),
            // A composed workcell records each carrier slot and its door.
            carriers: if composed.is_some() {
                (0..self.carriers.len())
                    .map(|index| self.carrier_pose(index))
                    .collect()
            } else {
                Vec::new()
            },
            door: composed
                .and_then(|composed| composed.door.as_ref())
                .map(|door| self.live.qpos()[door.qpos]),
        }
    }

    pub fn solve_ik(&mut self, target: Point, seed: [f64; 6]) -> Option<[f64; 6]> {
        ik::solve(
            &self.model,
            &mut self.ik,
            &self.arm,
            self.grasp,
            target,
            Orientation::World,
            seed,
            &IK,
            &mut self.work,
        )
    }

    pub fn probe_contacts(&mut self, angles: &[f64; 6], closed: bool) -> Vec<Contact<'_>> {
        self.work += 1;
        self.model.reset(&mut self.probe);
        let open_jaw = self.open_jaw_m();
        let qpos = self.probe.qpos_mut();
        if let Some(carrier) = self.carriers.get(self.active) {
            for index in 0..3 {
                qpos[carrier.qpos + index] = if index == 2 { -10. } else { 0. };
            }
        }
        qpos[self.clamp_qpos] = if closed { 0. } else { open_jaw };
        self.arm.set_joints(&mut self.probe, angles);
        self.model.forward(&mut self.probe);
        self.contacts(&self.probe)
    }

    // probe_contacts sets this candidate pose before the gravity check.
    pub fn probe_supports_load(&self, carrying: bool) -> bool {
        let (model, probe) = (&self.model, &self.probe);
        let nv = model.nv();
        let mut jacobian = vec![0.; 3 * nv];
        let tray = self.tray().filter(|_| carrying);
        if let Some(tray) = tray {
            let site = probe.site_xpos();
            let mut center = [0.; 3];
            for axis in 0..3 {
                center[axis] = site[self.grasp * 3 + axis];
            }
            if self.is_spanner {
                center[1] += 0.005;
                center[2] -= 0.011;
            } else {
                center[0] += 0.25;
                center[2] += 0.001;
            }
            // The grasp offset locates the tray origin. Apply its actual inertial
            // offset in the live tray orientation when estimating carried weight.
            let (xmat, ipos) = (self.live.xmat(), model.body_ipos());
            for axis in 0..3 {
                for local in 0..3 {
                    center[axis] += xmat[tray * 9 + axis * 3 + local] * ipos[tray * 3 + local];
                }
            }
            model.jac_point(probe, &center, self.tool, &mut jacobian);
        }
        let mass = tray.map_or(0., |tray| model.body_mass()[tray]);
        let gravity = model.gravity();
        let range = model.actuator_forcerange();
        for index in 0..6 {
            let dof = self.arm.velocities[index];
            let mut torque = probe.qfrc_bias()[dof];
            if tray.is_some() {
                for axis in 0..3 {
                    torque -= jacobian[axis * nv + dof] * mass * gravity[axis];
                }
            }
            let actuator = self.arm.actuators[index];
            if torque < range[actuator * 2] || torque > range[actuator * 2 + 1] {
                return false;
            }
        }
        true
    }

    pub fn live_contacts(&self) -> Vec<Contact<'_>> {
        self.contacts(&self.live)
    }

    /// Pair identity is independent of MuJoCo's contact array ordering. Forces
    /// are normal magnitudes in newtons, summed across the pair's contact points.
    pub fn contact_pairs(&self) -> Result<Vec<ContactPair>> {
        self.names.pairs(&self.model, &self.live)
    }

    pub(super) fn contacts<'a>(&'a self, data: &Data) -> Vec<Contact<'a>> {
        let body = self.model.geom_bodyid();
        let tray = self.tray().map(|tray| tray as i32);
        GeomNames::penetrating(data)
            .map(|(first, second)| Contact {
                involves_arm: self.arm_geoms[first] || self.arm_geoms[second],
                first: &self.names.geometry[first],
                second: &self.names.geometry[second],
                first_is_tray: Some(body[first]) == tray,
                second_is_tray: Some(body[second]) == tray,
            })
            .collect()
    }

    /// The grasp site, by the id that the engine looked up at compilation.
    pub fn grasp_site(&self) -> Point {
        point(self.live.site_xpos(), self.grasp)
    }

    pub fn disable_grip(&mut self) {
        self.stages.clear();
        for id in 0..self.model.ngeom() {
            if self.names.geometry[id].starts_with("clamp_") {
                self.model.geom_contype_mut()[id] = 0;
                self.model.geom_conaffinity_mut()[id] = 0;
            }
        }
    }

    pub fn configure_clamp(&mut self, clamp_force_n: f64) {
        self.stages.clear();
        let limit = if self.is_spanner {
            clamp_force_n.min(SPANNER_MAX_CLAMP_N)
        } else {
            clamp_force_n
        };
        let range = self.model.actuator_forcerange_mut();
        range[self.clamp_actuator * 2] = -limit;
        range[self.clamp_actuator * 2 + 1] = limit;
        // `mj_setConst` reads the collision masks of each body from its
        // geometry. A parked carrier has none: it gets the masks it was
        // compiled with for the call, so that it collides again when a
        // later admission gives them back to its geometry.
        let parked: Vec<usize> = (0..self.carriers.len())
            .filter(|index| self.carriers[*index].parked)
            .collect();
        for &index in &parked {
            self.mask_carrier(index, true);
        }
        self.model.set_const(&mut self.live);
        for index in parked {
            self.mask_carrier(index, false);
        }
    }

    pub fn step(&mut self, angles: &[f64; 6], compensate: bool, jaw: f64) -> Result<()> {
        self.work += 1;
        let payload = self.tray().filter(|_| compensate).map(|tray| Payload {
            body: self.tool,
            point: std::array::from_fn(|axis| self.live.xipos()[tray * 3 + axis]),
            mass: self.model.body_mass()[tray],
        });
        servo::command(
            &self.model,
            &mut self.live,
            &self.arm,
            &servo::GAINS,
            angles,
            None,
            payload,
        );
        self.live.ctrl_mut()[self.clamp_actuator] = jaw;
        if let Some(door) = self.composed.as_ref().and_then(|c| c.door.as_ref()) {
            self.live.ctrl_mut()[door.actuator] = door.target;
        }
        self.model.step(&mut self.live, &mut self.stages);
        for index in 0..self.carriers.len() {
            if self.carriers[index].parked {
                self.write_carrier(index, &PARKED_TRAY);
            }
        }
        servo::settle(
            &self.model,
            &mut self.live,
            &mut self.stages,
            "MuJoCo warning or nonfinite state",
        )
    }
}
