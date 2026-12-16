//! Runtime composition of a workcell from curated component packs (Plan 107
//! Phase 5; D5, D18, D19). A `WorkcellLayout` (`workcell_layout.v1`) names
//! each part by the id and the digest of a pack of the pinned manifest, and
//! gives the poses, the box obstacles and the carrier slots. This module is
//! the port of `workcell.py` (`compose_cell`, `add_oven`, `attach_robot`) and
//! of `pour_over_station.py` (`compose_pour_over`) to the `mjSpec` API: no
//! Python step and no baked scene. A layout holds no MJCF and no mesh path.
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, f64::consts::FRAC_1_SQRT_2, path::Path};

use crate::{
    artifact::digest,
    assets::{Assets, Fixture, Geometry},
    intent::Intent,
    mj::{self, ContactModel, Model, Object, Spec},
    packs::{
        GripperParameters, Manifest, ModelParameters, Pack, PackKind, PackRef, RobotParameters,
    },
    robot::{Robot, RobotSpec},
    servo,
};

pub const SCHEMA: &str = "workcell_layout.v1";
/// The most box obstacles and carrier slots of one layout.
pub const MAX_OBSTACLES: usize = 8;
pub const MAX_CARRIER_SLOTS: u8 = 6;
/// The floor of a cell: a part or an obstacle stays inside it.
const FLOOR_HALF_M: [f64; 2] = [2.5, 2.];
const CEILING_M: f64 = 2.5;
/// The smallest and the largest half extent of a box obstacle. A box that is
/// thinner than the planner's probe spacing could pass between two probes.
const OBSTACLE_HALF_M: [f64; 2] = [0.02, 1.];
/// The rails of a rack: the fixture's own height, and the heights a layout
/// may give.
const RAIL_HEIGHT_M: f64 = 0.79;
const RAIL_HEIGHT_RANGE_M: [f64; 2] = [0.45, 1.05];
/// The limits of a compiled composition.
const MAX_BODIES: usize = 96;
const MAX_GEOMS: usize = 400;
const MAX_MASS_KG: f64 = 2000.;
/// The velocity gains of the arm servos (`SERVO_KV` of `prepare.py`); the
/// position gains are `servo::GAINS`.
const SERVO_KV: [f64; 6] = [100., 100., 60., 15., 10., 5.];
/// The motor of an articulated oven door: a position servo on its hinge.
const DOOR_KP: f64 = 60.;
const DOOR_KV: f64 = 12.;
const DOOR_EFFORT_NM: f64 = 20.;
pub const DOOR_JOINT: &str = "mbco_door_hinge";
pub const DOOR_SERVO: &str = "mbco_door_servo";
/// The hinge range of the MBCO-5E door, in degrees (1.919862 rad).
const DOOR_RANGE_DEG: [f64; 2] = [0., 110.];
/// The legacy fork-clamp contact model of the tray and the oven
/// (`_apply_legacy_fork_contact_defaults`).
const FORK_CONTACT: ContactModel = ContactModel {
    condim: 3,
    friction: [0.4, 0.005, 0.0001],
    solref: [0.02, 1.],
    solimp: [0.9, 0.95, 0.001, 0.5, 2.],
};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum LayoutKind {
    Transfer,
    PourOver,
}

/// A part: one pack of the pinned manifest.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Part {
    pub pack: PackRef,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct RobotPlacement {
    pub pack: PackRef,
    /// The pedestal's position on the floor of the cell frame, in metres.
    pub base: [f64; 2],
    /// The arm's rotation about the vertical axis, in degrees.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub yaw_deg: f64,
}

/// A default is left out of the layout's text, so that a layout with it and
/// a layout without it have one model hash.
fn is_zero(value: &f64) -> bool {
    *value == 0.
}

fn is_fixture_rail(value: &f64) -> bool {
    *value == RAIL_HEIGHT_M
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Table {
    /// The centre of the table top on the floor.
    pub position: [f64; 2],
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Rack {
    pub position: [f64; 2],
    #[serde(
        default = "default_rail_height",
        skip_serializing_if = "is_fixture_rail"
    )]
    pub rail_height_m: f64,
}

fn default_rail_height() -> f64 {
    RAIL_HEIGHT_M
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Door {
    /// The door is part of the oven body, at this angle.
    Fixed { angle_deg: f64 },
    /// The door keeps its hinge and has a position servo; it starts at
    /// this angle.
    Articulated { angle_deg: f64 },
}

impl Door {
    pub fn angle_rad(self) -> f64 {
        match self {
            Self::Fixed { angle_deg } | Self::Articulated { angle_deg } => angle_deg.to_radians(),
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Oven {
    pub pack: PackRef,
    /// The centre of the oven on the floor. Its mouth faces −x.
    pub position: [f64; 2],
    pub door: Door,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Obstacle {
    pub id: String,
    pub center: [f64; 3],
    pub half_size: [f64; 3],
    #[serde(default, skip_serializing_if = "is_zero")]
    pub yaw_deg: f64,
}

/// The layout of one composed workcell, in the Z-up cell frame: +x is the
/// direction in which the forks enter a carrier.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct WorkcellLayout {
    pub schema: String,
    pub kind: LayoutKind,
    pub robot: RobotPlacement,
    pub gripper: Part,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fixture: Option<Part>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub table: Option<Table>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rack: Option<Rack>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub oven: Option<Oven>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub carrier: Option<Part>,
    #[serde(default)]
    pub carrier_slots: u8,
    #[serde(default)]
    pub obstacles: Vec<Obstacle>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub station: Option<Part>,
    /// The intents of each skill that a workflow dispatches to this cell.
    #[serde(default)]
    pub skills: BTreeMap<String, Vec<Intent>>,
}

fn finite(values: &[f64]) -> bool {
    values.iter().all(|value| value.is_finite())
}

fn on_floor(position: &[f64; 2], margin: [f64; 2]) -> bool {
    finite(position)
        && position[0].abs() + margin[0] <= FLOOR_HALF_M[0]
        && position[1].abs() + margin[1] <= FLOOR_HALF_M[1]
}

fn name_ok(name: &str, longest: usize) -> bool {
    !name.is_empty()
        && name.len() <= longest
        && name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
}

/// The rotation about the vertical axis as a quaternion.
fn yaw_quat(degrees: f64) -> [f64; 4] {
    let half = degrees.to_radians() / 2.;
    [half.cos(), 0., 0., half.sin()]
}

impl WorkcellLayout {
    /// Checks every value of the layout that needs no model file. A layout
    /// that fails is refused before any file is read.
    pub fn validate(&self) -> Result<()> {
        ensure!(self.schema == SCHEMA, "Unsupported workcell layout schema");
        ensure!(
            on_floor(&self.robot.base, [0.2, 0.2])
                && self.robot.base.iter().all(|value| value.abs() <= 1.)
                && self.robot.yaw_deg.is_finite()
                && self.robot.yaw_deg.abs() <= 180.,
            "The robot base stays within 1 m of the cell origin, with a yaw of ±180°"
        );
        ensure!(
            self.skills.len() <= 16
                && self
                    .skills
                    .iter()
                    .all(|(skill, intents)| name_ok(skill, 64) && (1..=4).contains(&intents.len())),
            "A layout has at most 16 skills of 1–4 intents, with kebab-case names"
        );
        match self.kind {
            LayoutKind::Transfer => {
                ensure!(
                    self.station.is_none()
                        && self.fixture.is_some()
                        && self.table.is_some()
                        && self.carrier.is_some(),
                    "A transfer workcell has a fixture, a table and a carrier, and no station"
                );
                ensure!(
                    self.carrier_slots <= MAX_CARRIER_SLOTS,
                    "A workcell has at most {MAX_CARRIER_SLOTS} carrier slots"
                );
                let table = self.table.as_ref().context("A table")?;
                ensure!(
                    on_floor(&table.position, [0.32, 0.26]),
                    "The table stays on the floor of the cell"
                );
                if let Some(rack) = &self.rack {
                    ensure!(
                        on_floor(&rack.position, [0.34, 0.26])
                            && rack.rail_height_m.is_finite()
                            && (RAIL_HEIGHT_RANGE_M[0]..=RAIL_HEIGHT_RANGE_M[1])
                                .contains(&rack.rail_height_m),
                        "The rack stays on the floor, with rails at {}–{} m",
                        RAIL_HEIGHT_RANGE_M[0],
                        RAIL_HEIGHT_RANGE_M[1]
                    );
                }
                if let Some(oven) = &self.oven {
                    let angle = match oven.door {
                        Door::Fixed { angle_deg } | Door::Articulated { angle_deg } => angle_deg,
                    };
                    ensure!(
                        on_floor(&oven.position, [0.45, 0.45])
                            && angle.is_finite()
                            && (DOOR_RANGE_DEG[0]..=DOOR_RANGE_DEG[1]).contains(&angle),
                        "The oven stays on the floor, with a door angle of {}–{}°",
                        DOOR_RANGE_DEG[0],
                        DOOR_RANGE_DEG[1]
                    );
                }
                ensure!(
                    self.obstacles.len() <= MAX_OBSTACLES,
                    "A workcell has at most {MAX_OBSTACLES} box obstacles"
                );
                let mut ids = std::collections::BTreeSet::new();
                for obstacle in &self.obstacles {
                    ensure!(
                        name_ok(&obstacle.id, 32) && ids.insert(obstacle.id.as_str()),
                        "Each obstacle has its own kebab-case id of at most 32 characters"
                    );
                    let [hx, hy, hz] = obstacle.half_size;
                    // A turned box needs its diagonal on the floor.
                    let reach = if obstacle.yaw_deg == 0. {
                        [hx, hy]
                    } else {
                        [hx.hypot(hy); 2]
                    };
                    ensure!(
                        finite(&obstacle.half_size)
                            && obstacle.half_size.iter().all(|half| {
                                (OBSTACLE_HALF_M[0]..=OBSTACLE_HALF_M[1]).contains(half)
                            })
                            && finite(&obstacle.center)
                            && obstacle.yaw_deg.is_finite()
                            && obstacle.yaw_deg.abs() <= 180.
                            && on_floor(&[obstacle.center[0], obstacle.center[1]], reach)
                            && obstacle.center[2] - hz >= 0.
                            && obstacle.center[2] + hz <= CEILING_M,
                        "Obstacle {} is outside the bounds of the cell: half sizes of \
                         {}–{} m, on a floor of ±{} m by ±{} m, below {} m",
                        obstacle.id,
                        OBSTACLE_HALF_M[0],
                        OBSTACLE_HALF_M[1],
                        FLOOR_HALF_M[0],
                        FLOOR_HALF_M[1],
                        CEILING_M
                    );
                }
            }
            LayoutKind::PourOver => {
                ensure!(
                    self.station.is_some()
                        && self.fixture.is_none()
                        && self.table.is_none()
                        && self.rack.is_none()
                        && self.oven.is_none()
                        && self.carrier.is_none()
                        && self.carrier_slots == 0
                        && self.obstacles.is_empty(),
                    "A pour-over workcell has a station and no transfer part"
                );
            }
        }
        for intents in self.skills.values() {
            crate::intent::validate(self, intents)?;
        }
        Ok(())
    }

    /// The oven's articulated door, if the layout has one.
    pub fn articulated_door(&self) -> Option<f64> {
        match self.oven.as_ref()?.door {
            Door::Articulated { .. } => Some(self.oven.as_ref()?.door.angle_rad()),
            Door::Fixed { .. } => None,
        }
    }

    /// The layout as JSON with sorted keys and no default yaw or rail
    /// height: the text that the model hash covers.
    pub fn canonical(&self) -> Result<String> {
        Ok(serde_json::to_string(&serde_json::to_value(self)?)?)
    }
}

/// The curated packs that a layout uses, each checked against the manifest.
struct Parts<'a> {
    robot: &'a Pack,
    gripper: &'a Pack,
    fixture: Option<&'a Pack>,
    oven: Option<&'a Pack>,
    carrier: Option<&'a Pack>,
    station: Option<&'a Pack>,
}

impl<'a> Parts<'a> {
    fn resolve(manifest: &'a Manifest, layout: &WorkcellLayout) -> Result<Self> {
        let part = |part: &Option<Part>, kind| -> Result<Option<&'a Pack>> {
            part.as_ref()
                .map(|part| manifest.resolve(&part.pack, kind))
                .transpose()
        };
        Ok(Self {
            robot: manifest.resolve(&layout.robot.pack, PackKind::Robot)?,
            gripper: manifest.resolve(&layout.gripper.pack, PackKind::Gripper)?,
            fixture: part(&layout.fixture, PackKind::Fixture)?,
            oven: layout
                .oven
                .as_ref()
                .map(|oven| manifest.resolve(&oven.pack, PackKind::Appliance))
                .transpose()?,
            carrier: part(&layout.carrier, PackKind::Carrier)?,
            station: part(&layout.station, PackKind::Station)?,
        })
    }

    fn all(&self) -> impl Iterator<Item = &'a Pack> {
        [Some(self.robot), Some(self.gripper)]
            .into_iter()
            .chain([self.fixture, self.oven, self.carrier, self.station])
            .flatten()
    }
}

/// A composition before compilation, with what the engine binds by name.
pub struct Composition {
    pub spec: Spec,
    pub robot: Robot,
    /// The name prefix of each carrier slot's bodies, joints and geometry.
    pub carriers: Vec<String>,
    /// The start angle of an articulated door, in radians.
    pub door: Option<f64>,
    pub model_hash: String,
}

/// The name prefix of carrier slot `index` (from zero). The first slot has
/// the names of the baked scenes.
pub fn carrier_prefix(index: usize) -> String {
    if index == 0 {
        String::new()
    } else {
        format!("carrier{}_", index + 1)
    }
}

/// Parses the model file of a pack from the bytes whose SHA-256 the pack
/// records. A model with an include is parsed from its path, after the same
/// check of each of its files.
fn parse_part(root: &Path, pack: &Pack, model: &str) -> Result<Spec> {
    let bytes = pack.read(root, model)?;
    let text = std::str::from_utf8(&bytes).context("A model file is UTF-8")?;
    if text.contains("<include") {
        for file in &pack.files {
            if file.path.ends_with(".xml") && file.path != model {
                pack.read(root, &file.path)?;
            }
        }
        return Spec::parse(&root.join(model));
    }
    let directory = Path::new(model).parent().context("A model has a folder")?;
    Spec::parse_string(text, &root.join(directory))
}

/// The model hash of a composed cell: the digests of the packs it uses and
/// its canonical layout, with the skill table.
fn model_hash(parts: &Parts, layout: &WorkcellLayout) -> Result<String> {
    let mut used: Vec<String> = parts
        .all()
        .map(|pack| format!("{}={}", pack.id, pack.digest))
        .collect();
    used.sort();
    Ok(digest(
        format!(
            "composed-cell-v1:mujoco-4.0.0:{}:{}",
            used.join(","),
            layout.canonical()?
        )
        .as_bytes(),
    ))
}

/// The robot of a layout: the slug of its robot pack.
pub fn robot_of(layout: &WorkcellLayout) -> Result<Robot> {
    let pack = Manifest::pinned()?.resolve(&layout.robot.pack, PackKind::Robot)?;
    Ok(pack.parameters::<RobotParameters>()?.slug)
}

/// The model hash of a layout, with each pack checked against the pinned
/// manifest. No model file is read.
pub fn layout_hash(layout: &WorkcellLayout) -> Result<String> {
    layout.validate()?;
    model_hash(&Parts::resolve(Manifest::pinned()?, layout)?, layout)
}

/// Mounts the arm on the `robot_mount` site with bounded joint servos and a
/// nominal flange site (`attach_robot` of `workcell.py`).
fn attach_robot(root: &Path, cell: &mut Spec, pack: &Pack, robot: &RobotSpec) -> Result<()> {
    let parameters: RobotParameters = pack.parameters()?;
    let mut arm = parse_part(root, pack, &parameters.model)?;
    arm.name_defaults("robot_defaults")?;
    arm.discard_visual_meshes()?;
    arm.named_body(&parameters.flange_body)?
        .context("The robot model has no flange body")?
        .add_site("cell_nominal_flange", parameters.flange_offset, 0.008, 3)?;
    let effort = robot.ratings.effort();
    for index in 0..6 {
        let joint = robot.qualified_joint(index);
        let _hinge = arm
            .named_joint(&joint)?
            .with_context(|| format!("The robot model has no joint {joint}"))?;
        // Preserve each robot.xml's canonical per-joint damping, armature, and frictionloss.
        arm.add_position_servo(
            &format!("{joint}__servo"),
            &joint,
            servo::GAINS[index],
            SERVO_KV[index],
            Some(effort[index]),
        )?;
    }
    cell.attach_at_site(arm, "robot_mount", "")
}

fn place_robot(cell: &mut Spec, placement: &RobotPlacement) -> Result<()> {
    let mut pedestal = cell
        .named_body("cell_pedestal")?
        .context("The fixture has no pedestal")?;
    let position = pedestal.position();
    position[0] = placement.base[0];
    position[1] = placement.base[1];
    if placement.yaw_deg != 0. {
        *pedestal.quat() = yaw_quat(placement.yaw_deg);
    }
    Ok(())
}

fn attach_gripper(
    root: &Path,
    cell: &mut Spec,
    pack: &Pack,
    robot: &Robot,
    tool: &str,
    defaults: &str,
) -> Result<()> {
    let parameters: GripperParameters = pack.parameters()?;
    ensure!(
        parameters.tool == tool && parameters.robots.contains(robot),
        "Gripper {} does not fit this robot and workcell",
        pack.id
    );
    let mut gripper = parse_part(root, pack, &parameters.model)?;
    gripper.name_defaults(defaults)?;
    cell.attach_at_site(gripper, "cell_nominal_flange", "")
}

/// The fixed-open or articulated oven on its stand (`add_oven`).
fn add_oven(root: &Path, cell: &mut Spec, pack: &Pack, oven: &Oven) -> Result<()> {
    let parameters: ModelParameters = pack.parameters()?;
    let mut model = parse_part(root, pack, &parameters.model)?;
    model.discard_visual_meshes()?;
    model.set_contact_model(&FORK_CONTACT);
    model.name_defaults("oven_defaults")?;
    model.delete_sensors()?;
    model.delete(Object::Joint, "mbco_handle_turn")?;
    if let Door::Fixed { .. } = oven.door {
        model.delete(Object::Joint, DOOR_JOINT)?;
        let half = oven.door.angle_rad() / 2.;
        *model
            .named_body("mbco_door")?
            .context("The oven has no door body")?
            .quat() = [half.cos(), 0., 0., -half.sin()];
    }
    let [x, y] = oven.position;
    cell.attach_at_pose(
        model,
        [x, y, 0.444],
        [FRAC_1_SQRT_2, 0., 0., -FRAC_1_SQRT_2],
        "",
    )?;
    cell.world()?.add_box(
        "oven_stand",
        [x, y, 0.222],
        [0.40, 0.45, 0.222],
        [0.55, 0.62, 0.64, 1.],
    )?;
    if let Door::Articulated { .. } = oven.door {
        cell.add_position_servo(
            DOOR_SERVO,
            DOOR_JOINT,
            DOOR_KP,
            DOOR_KV,
            Some(DOOR_EFFORT_NM),
        )?;
    }
    Ok(())
}

/// The table, the optional rack and the optional oven of a transfer
/// workcell (`compose_cell` with the combined fixture).
fn place_fixtures(
    root: &Path,
    cell: &mut Spec,
    parts: &Parts,
    layout: &WorkcellLayout,
) -> Result<()> {
    let table = layout.table.as_ref().context("A table")?;
    let [x, y] = table.position;
    let body = cell
        .body_position(c"cell_table")
        .context("The fixture has no table")?;
    // The tray overhangs the front edge of the table by the fixture's own
    // distance: both sites move with the table.
    let offset = [x - body[0], y - body[1]];
    body[0] = x;
    body[1] = y;
    for site in ["source_tray_center", "lift_tray_center"] {
        let position = cell
            .site_position(site)?
            .with_context(|| format!("The fixture has no site {site}"))?;
        position[0] += offset[0];
        position[1] += offset[1];
    }
    match &layout.rack {
        None => cell.delete(Object::Body, "cell_rack")?,
        Some(rack) => {
            let body = cell
                .body_position(c"cell_rack")
                .context("The fixture has no rack")?;
            body[0] = rack.position[0];
            body[1] = rack.position[1];
            // An open receiving rack: no upper rail and no back stop.
            for name in ["rack_upper_left", "rack_upper_right", "rack_back_stop"] {
                cell.delete(Object::Geom, name)?;
            }
            let rails = rack.rail_height_m;
            let post = if rails == RAIL_HEIGHT_M {
                0.39
            } else {
                (rails - 0.01) / 2.
            };
            for index in 1..=4 {
                let mut geom = cell
                    .named_geom(&format!("rack_post_{index}"))?
                    .context("The rack has four posts")?;
                geom.position()[2] = post;
                geom.size()[2] = post;
            }
            if rails != RAIL_HEIGHT_M {
                for name in ["rack_rail_left", "rack_rail_right"] {
                    cell.named_geom(name)?
                        .context("The rack has two rails")?
                        .position()[2] = rails;
                }
                cell.site_position("rack_tray_center")?
                    .context("The rack has a tray site")?[2] = rails + 0.011;
            }
        }
    }
    if let (Some(oven), Some(pack)) = (&layout.oven, parts.oven) {
        add_oven(root, cell, pack, oven)?;
    }
    Ok(())
}

fn add_carriers(root: &Path, cell: &mut Spec, pack: &Pack, slots: u8) -> Result<Vec<String>> {
    let parameters: ModelParameters = pack.parameters()?;
    let mut prefixes = Vec::new();
    for index in 0..usize::from(slots) {
        let prefix = carrier_prefix(index);
        let mut tray = parse_part(root, pack, &parameters.model)?;
        tray.set_contact_model(&FORK_CONTACT);
        tray.name_defaults("tray_defaults")?;
        let mut contents = tray
            .named_body("mbco_tray")?
            .context("The carrier has no tray body")?
            .add_box(
                "cold_contents",
                [0., 0., 0.02],
                [0.12, 0.20, 0.015],
                [0.84, 0.57, 0.22, 1.],
            )?;
        contents.set_mass(1.);
        contents.set_friction([0.5, 0.005, 0.0001]);
        cell.attach_at_pose(tray, [0.; 3], [1., 0., 0., 0.], &prefix)?;
        prefixes.push(prefix);
    }
    Ok(prefixes)
}

fn add_obstacles(cell: &mut Spec, obstacles: &[Obstacle]) -> Result<()> {
    for obstacle in obstacles {
        let mut world = cell.world()?;
        let frame = world.add_frame(obstacle.center, yaw_quat(obstacle.yaw_deg))?;
        world
            .add_box(
                &format!("obstacle_{}", obstacle.id),
                [0.; 3],
                obstacle.half_size,
                [0.8, 0.45, 0.1, 1.],
            )?
            .set_frame(&frame)?;
    }
    Ok(())
}

/// Composes the workcell of a layout. Each part comes from a pack of the
/// pinned manifest, by id and digest; any other layout is refused before a
/// file is read.
pub fn compose(assets: &Assets, layout: &WorkcellLayout) -> Result<Composition> {
    layout.validate()?;
    let parts = Parts::resolve(Manifest::pinned()?, layout)?;
    let robot_parameters: RobotParameters = parts.robot.parameters()?;
    let robot = assets.robot_spec(&robot_parameters.slug)?;
    let root = assets.root();
    // A file that is not present names the model pack that the browser
    // worker must mount.
    for pack in parts.all() {
        for file in &pack.files {
            crate::assets::require(&root.join(&file.path))?;
        }
    }
    let model_hash = model_hash(&parts, layout)?;
    let (spec, carriers) = match layout.kind {
        LayoutKind::Transfer => {
            let fixture = parts.fixture.context("A fixture pack")?;
            let model: ModelParameters = fixture.parameters()?;
            let mut cell = parse_part(root, fixture, &model.model)?;
            // Smooth friction cones avoid direction changes while offset trays settle.
            cell.set_elliptic_cone();
            place_robot(&mut cell, &layout.robot)?;
            place_fixtures(root, &mut cell, &parts, layout)?;
            attach_robot(root, &mut cell, parts.robot, robot)?;
            attach_gripper(
                root,
                &mut cell,
                parts.gripper,
                &robot_parameters.slug,
                "fork-clamp",
                "gripper_defaults",
            )?;
            let carriers = add_carriers(
                root,
                &mut cell,
                parts.carrier.context("A carrier pack")?,
                layout.carrier_slots,
            )?;
            add_obstacles(&mut cell, &layout.obstacles)?;
            (cell, carriers)
        }
        LayoutKind::PourOver => {
            ensure!(
                robot.descriptor.pour_over_supported,
                "Robot {} does not have a pour-over station fixture",
                robot_parameters.slug
            );
            let station = parts.station.context("A station pack")?;
            let model: ModelParameters = station.parameters()?;
            let mut cell = parse_part(root, station, &model.model)?;
            place_robot(&mut cell, &layout.robot)?;
            attach_robot(root, &mut cell, parts.robot, robot)?;
            attach_gripper(
                root,
                &mut cell,
                parts.gripper,
                &robot_parameters.slug,
                "kettle-fingers",
                "po_gripper_defaults",
            )?;
            (cell, Vec::new())
        }
    };
    Ok(Composition {
        spec,
        robot: robot_parameters.slug,
        carriers,
        door: layout.articulated_door(),
        model_hash,
    })
}

/// Checks a compiled composition: its total mass, the inertia of each body
/// and its body and geometry counts.
pub fn check_model(model: &Model) -> Result<()> {
    ensure!(
        model.nbody() <= MAX_BODIES && model.ngeom() <= MAX_GEOMS,
        "A composed workcell has at most {MAX_BODIES} bodies and {MAX_GEOMS} geometries"
    );
    let (mass, inertia) = (model.body_mass(), model.body_inertia());
    let total: f64 = mass.iter().sum();
    ensure!(
        total.is_finite() && total > 0. && total <= MAX_MASS_KG,
        "A composed workcell has a mass above 0 and at most {MAX_MASS_KG} kg"
    );
    for body in 1..model.nbody() {
        let principal = &inertia[body * 3..body * 3 + 3];
        ensure!(
            mass[body].is_finite() && mass[body] >= 0. && finite(principal),
            "A body of the composed workcell has no finite mass and inertia"
        );
        // A body that moves has a positive inertia about each axis. A
        // welded body and a load body of zero mass have none.
        ensure!(
            mass[body] == 0. || principal.iter().all(|value| *value > 0.),
            "A body of the composed workcell has mass and no positive inertia"
        );
    }
    Ok(())
}

/// What the baked setup file gave the recordings and the scene, read from
/// the compiled composition: the pose of the robot base, the fixture and
/// the display geometry.
#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Presentation {
    pub robot_base: [f64; 7],
    pub fixture: Fixture,
    pub geometry: Vec<Geometry>,
    /// Where a carrier rests at each named site, as a tray pose.
    pub sites: BTreeMap<String, [f64; 7]>,
}

fn shape_of(geom_type: i32) -> Option<&'static str> {
    match geom_type {
        mj::GEOM_BOX => Some("box"),
        mj::GEOM_CYLINDER => Some("cylinder"),
        mj::GEOM_CAPSULE => Some("capsule"),
        _ => None,
    }
}

/// The display geometry of a transfer world (`geometry_snapshot`): each
/// primitive that collides and is no part of the arm. A primitive of the
/// tool, the jaw or the first carrier has the pose in its body; any other
/// has its world pose.
pub fn geometry_snapshot(
    model: &Model,
    data: &mj::Data,
    bodies: &[(&str, &str)],
    colliding: &[usize],
) -> Result<Vec<Geometry>> {
    let mut named = BTreeMap::new();
    for (key, name) in bodies {
        if let Some(id) = model.id(Object::Body, name)? {
            named.insert(id, *key);
        }
    }
    let mut geometry = Vec::new();
    for id in 0..model.ngeom() {
        let name = model.name(Object::Geom, id).unwrap_or_default();
        // The arm has its own display model. The other carrier slots have
        // the geometry of the first, and the reference block of a
        // persistent cell is no part of a scene.
        if name.contains("__")
            || name == "cell_floor"
            || name == "cell_reference_block"
            || name.starts_with("carrier")
        {
            continue;
        }
        // A parked carrier has no collision mask now: `colliding` names the
        // geometry that it has when it is admitted.
        if model.geom_contype()[id] == 0
            && model.geom_conaffinity()[id] == 0
            && !colliding.contains(&id)
        {
            continue;
        }
        let shape = shape_of(model.geom_type()[id])
            .with_context(|| format!("Unsupported replay geometry: {name}"))?;
        let body = named
            .get(&(model.geom_bodyid()[id] as usize))
            .copied()
            .unwrap_or("world");
        let mut pose = [0.; 7];
        if body == "world" {
            pose[..3].copy_from_slice(&data.geom_xpos()[id * 3..id * 3 + 3]);
            let matrix: [f64; 9] = data.geom_xmat()[id * 9..id * 9 + 9]
                .try_into()
                .context("A rotation matrix")?;
            pose[3..].copy_from_slice(&mj::mat_to_quat(&matrix));
        } else {
            pose[..3].copy_from_slice(&model.geom_pos()[id * 3..id * 3 + 3]);
            pose[3..].copy_from_slice(&model.geom_quat()[id * 4..id * 4 + 4]);
        }
        let rgba = &model.geom_rgba()[id * 4..id * 4 + 4];
        geometry.push(Geometry {
            name: name.to_owned(),
            body: body.to_owned(),
            shape: shape.to_owned(),
            size: model.geom_size()[id * 3..id * 3 + 3]
                .try_into()
                .context("A geometry size")?,
            pose,
            rgba: std::array::from_fn(|index| f64::from(rgba[index])),
        });
    }
    Ok(geometry)
}

/// The fixture of a composed transfer workcell, as a recording names it.
pub fn fixture_of(
    assets: &Assets,
    layout: &WorkcellLayout,
    oven_pose: Option<[f64; 7]>,
) -> Result<Fixture> {
    let (Some(oven), Some(pose)) = (&layout.oven, oven_pose) else {
        return Ok(Fixture::Rack);
    };
    let pack = Manifest::pinned()?.resolve(&oven.pack, PackKind::Appliance)?;
    let glb = pack
        .parameters
        .get("glb")
        .and_then(serde_json::Value::as_str)
        .context("The oven pack names its display model")?;
    let glb_sha256 = assets
        .manifest_file(glb)
        .context("The asset list does not sign the oven's display model")?
        .to_owned();
    let door_angle = oven.door.angle_rad();
    Ok(if layout.rack.is_some() {
        Fixture::OvenAndRack {
            pose,
            door_angle,
            glb_sha256,
        }
    } else {
        Fixture::MaruzenOven {
            pose,
            door_angle,
            glb_sha256,
        }
    })
}

/// Refuses a part that the layout kind does not use.
pub fn require_kind(layout: &WorkcellLayout, kind: LayoutKind) -> Result<()> {
    if layout.kind != kind {
        bail!("The workcell layout is of another kind");
    }
    Ok(())
}
