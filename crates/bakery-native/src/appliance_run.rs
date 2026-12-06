//! Appliance commands execute through the same Rust entry point on native and Wasm.
//! All controller dispatch, gates, displays, and actuation come from verified
//! `assets/bakery-mujoco/appliances.json` descriptors (Plan 107 Track B Phase 3).
use crate::{
    appliance_descriptors::{
        ApplianceDescriptor, ApplianceFamily, HandlingGateDescriptor, MotorModeDescriptor,
        PlanetaryAttachmentsDescriptor,
    },
    appliance_espresso::{CupPosition, DoseSlot, Espresso, Group, Outlet, PortafilterPosition},
    appliance_fixture::Fixture,
    appliance_motors::{MotorController, MotorState},
    appliance_pastry::{PastryBench, PastryState},
    appliance_services::{Dishwasher, RackPosition, Scale, WashPart, WashPhase},
    appliance_thermal::{Cooling, Hob, HobState, IceMaker, Oven, OvenState, Refrigerator},
    appliances::{
        Contents, Hand, HeldPart, Name, Program, Vessel, apply_pose_wrench, load_engine, range,
        rotation_error,
    },
    artifact::{ExecutionIdentity, digest},
    assets::Assets,
    native::{ApplianceEngine, ApplianceModelState, FlexMeshSample},
};
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum MixerPart {
    Bowl,
    Beater,
    Whip,
}
impl MixerPart {
    fn label(self) -> &'static str {
        match self {
            Self::Bowl => "bowl",
            Self::Beater => "beater",
            Self::Whip => "whip",
        }
    }
    fn body(self, spec: &PlanetaryAttachmentsDescriptor) -> &str {
        match self {
            Self::Bowl => &spec.bowl_body,
            Self::Beater => &spec.beater_body,
            Self::Whip => &spec.whip_body,
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Controller {
    Espresso {
        espresso: Espresso,
    },
    Motor {
        motor: MotorController,
        vessel: Vessel,
    },
    Milk {
        motor: MotorController,
        vessel: Vessel,
        program: Option<Program>,
        jug_c: f64,
        heater_w: f64,
        input_j: f64,
        loss_j: f64,
        exchange_j: f64,
    },
    Hob {
        hob: Hob,
    },
    Oven {
        oven: Oven,
    },
    Refrigerator {
        refrigerator: Refrigerator,
    },
    IceMaker {
        ice_maker: IceMaker,
    },
    Scale {
        scale: Scale,
    },
    Dishwasher {
        dishwasher: Dishwasher,
    },
    Pastry {
        pastry: PastryBench,
    },
    Fixture {
        fixture: Fixture,
    },
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Checkpoint {
    pub schema_version: u8,
    pub execution: ExecutionIdentity,
    pub appliance: Name,
    pub model_hash: String,
    pub controller: Controller,
    pub contents: Contents,
    pub hand: Hand,
    pub attachment_holds: BTreeMap<MixerPart, ([f64; 3], [f64; 4])>,
    pub state: Vec<f64>,
    pub parameters: ApplianceModelState,
}
pub enum Initial {
    Fresh { appliance: Name, contents: Contents },
    Continue { checkpoint: Box<Checkpoint> },
}
/// How a request opens its appliance: fresh, or from the continuation
/// envelope (`checkpoint.rs`) of an earlier recording of this engine.
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Opening {
    Fresh {
        appliance: Name,
        contents: Contents,
    },
    Continue {
        checkpoint: Box<crate::checkpoint::Envelope>,
    },
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub schema_version: u8,
    pub run_id: String,
    pub attempt_id: String,
    pub initial: Opening,
    pub actions: Vec<Action>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum StorageSlot {
    Oven { level: u8 },
    Refrigerator { right: bool, level: u8 },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RequiredState {
    Ready,
    Complete,
    Stable,
    Stopped,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Action {
    Inspect,
    MoveCup {
        outlet: Outlet,
        position: CupPosition,
    },
    EmptyCup {
        outlet: Outlet,
    },
    ServeCup {
        outlet: Outlet,
    },
    SetShotDose {
        group: Group,
        slot: DoseSlot,
        duration_s: f64,
    },
    SetHotWaterDose {
        duration_s: f64,
    },
    StopHotWater,
    StopShot {
        group: Group,
    },
    SteamWand {
        group: Group,
        angle_degrees: f64,
    },
    Portafilter {
        group: Group,
        position: PortafilterPosition,
    },
    Steam {
        group: Group,
        open: bool,
    },
    WaterSupply {
        available: bool,
    },
    Require {
        state: RequiredState,
    },
    MoveToSlot {
        slot: StorageSlot,
    },
    Advance {
        seconds: f64,
    },
    Start {
        program: Program,
    },
    Stop,
    Reset,
    Resume,
    Cooldown,
    SetContents {
        contents: Contents,
    },
    RemoveContents,
    Door {
        open: bool,
        right: bool,
    },
    Lid {
        open: bool,
    },
    Guard {
        open: bool,
    },
    BowlLift {
        raised: bool,
    },
    Rack {
        extended: bool,
    },
    Grasp,
    GraspAttachment {
        part: MixerPart,
    },
    MoveAttachment {
        part: MixerPart,
        position: [f64; 3],
        quaternion: [f64; 4],
    },
    ReleaseAttachment {
        part: MixerPart,
    },
    EngageAttachment {
        part: MixerPart,
        parking: bool,
    },
    MoveToAttachment {
        part: MixerPart,
        parking: bool,
    },
    Move {
        position: [f64; 3],
        quaternion: [f64; 4],
    },
    Release,
    Engage,
    Tare,
    Zero,
    PrepareWash,
    DrainBlocked {
        blocked: bool,
    },
    LoadPart {
        part: WashPart,
    },
    UnloadPart {
        part: WashPart,
    },
    GraspPart {
        part: WashPart,
    },
    GrindDial {
        radians: f64,
    },
    Purge {
        active: bool,
    },
    BenchFlour {
        dusted: bool,
    },
    SetActuator {
        name: String,
        target: f64,
    },
}
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Event {
    Accepted {
        index: usize,
        time_s: f64,
        action: Action,
    },
    Rejected {
        index: usize,
        time_s: f64,
        action: Action,
        message: String,
    },
}
#[derive(Serialize)]
pub struct Display {
    name: String,
    text: String,
    lamp: bool,
    pose: [f64; 7],
    width: f64,
    height: f64,
    color: [f64; 3],
}
fn clock_text(seconds: f64) -> String {
    let seconds = seconds.max(0.).ceil() as u64;
    format!("{:02}:{:02}", seconds / 60, seconds % 60)
}
#[derive(Serialize)]
#[serde(deny_unknown_fields)]
pub struct Sample {
    pub time_s: f64,
    pub contents: Contents,
    pub bodies: BTreeMap<String, [f64; 7]>,
    pub controller: serde_json::Value,
    pub displays: Vec<Display>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub flex_meshes: Vec<FlexMeshSample>,
}
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Outcome {
    Completed,
    Rejected { action: usize, message: String },
}
#[derive(Serialize)]
#[serde(deny_unknown_fields)]
pub struct Recording {
    pub kind: &'static str,
    pub schema_version: u8,
    pub run_id: String,
    pub attempt_id: String,
    pub appliance: Name,
    pub execution: ExecutionIdentity,
    pub model_hash: String,
    pub outcome: Outcome,
    pub events: Vec<Event>,
    pub samples: Vec<Sample>,
    /// The checkpoint to continue from, sealed with its digest.
    pub continuation: crate::checkpoint::Envelope,
    pub transferred: Vec<crate::appliances::Batch>,
}

pub(crate) struct Lab {
    name: Name,
    descriptor: ApplianceDescriptor,
    engine: ApplianceEngine,
    controller: Controller,
    contents: Contents,
    hand: Hand,
    attachment_holds: BTreeMap<MixerPart, ([f64; 3], [f64; 4])>,
    model_hash: String,
}
impl Lab {
    pub(crate) fn timestep(&self) -> f64 {
        self.engine.timestep()
    }
    pub(crate) fn open(assets: &Assets, initial: Initial) -> Result<Self> {
        let name = match &initial {
            Initial::Fresh { appliance, .. } => appliance.clone(),
            Initial::Continue { checkpoint } => checkpoint.appliance.clone(),
        };
        let descriptor = assets.appliances().get(name.as_str())?.clone();
        let root = assets.root();
        let mut engine = load_engine(root, &name)?;
        let model_hash = digest(&std::fs::read(
            root.join("assets/bakery-mujoco")
                .join(name.folder())
                .join("native.xml"),
        )?);
        match initial {
            Initial::Fresh { contents, .. } => {
                contents.apply(&descriptor, &mut engine)?;
                let controller = match descriptor.family {
                    ApplianceFamily::Espresso => Controller::Espresso {
                        espresso: Espresso::new(descriptor.require_espresso()?),
                    },
                    ApplianceFamily::Motor => Controller::Motor {
                        motor: MotorController::new(descriptor.require_motor()?, &mut engine)?,
                        vessel: Vessel::initial(),
                    },
                    ApplianceFamily::Milk => Controller::Milk {
                        motor: MotorController::new(descriptor.require_motor()?, &mut engine)?,
                        vessel: Vessel::initial(),
                        program: None,
                        jug_c: 20.,
                        heater_w: 0.,
                        input_j: 0.,
                        loss_j: 0.,
                        exchange_j: 0.,
                    },
                    ApplianceFamily::Hob => Controller::Hob { hob: Hob::new() },
                    ApplianceFamily::Oven => Controller::Oven { oven: Oven::new() },
                    ApplianceFamily::Refrigerator => Controller::Refrigerator {
                        refrigerator: Refrigerator::new(),
                    },
                    ApplianceFamily::IceMaker => Controller::IceMaker {
                        ice_maker: IceMaker::new(descriptor.require_ice_maker()?),
                    },
                    ApplianceFamily::Scale => Controller::Scale {
                        scale: Scale::new(),
                    },
                    ApplianceFamily::Dishwasher => Controller::Dishwasher {
                        dishwasher: Dishwasher::new(),
                    },
                    ApplianceFamily::Pastry => Controller::Pastry {
                        pastry: PastryBench::new(),
                    },
                    ApplianceFamily::Fixture => Controller::Fixture {
                        fixture: Fixture::new(descriptor.require_fixture()?),
                    },
                };
                Ok(Self {
                    name,
                    descriptor,
                    engine,
                    controller,
                    contents,
                    hand: Hand::Released,
                    attachment_holds: BTreeMap::new(),
                    model_hash,
                })
            }
            Initial::Continue { checkpoint } => {
                ensure!(
                    checkpoint.schema_version == 1
                        && checkpoint.execution == ExecutionIdentity::current()
                        && checkpoint.model_hash == model_hash,
                    "Continuation belongs to another model or controller build"
                );
                checkpoint.contents.validate(&descriptor)?;
                validate_controller(&descriptor, &checkpoint.controller)?;
                validate_hand(&descriptor, &checkpoint.hand, &checkpoint.controller)?;
                ensure!(
                    checkpoint.attachment_holds.is_empty()
                        || has_planetary_attachments(&descriptor),
                    "Attachment holds require a mixer"
                );
                for (position, quaternion) in checkpoint.attachment_holds.values() {
                    validate_pose(position, quaternion)?;
                }
                engine.restore_model(&checkpoint.parameters)?;
                engine.restore_state(&checkpoint.state)?;
                Ok(Self {
                    name,
                    descriptor,
                    engine,
                    controller: checkpoint.controller,
                    contents: checkpoint.contents,
                    hand: checkpoint.hand,
                    attachment_holds: checkpoint.attachment_holds,
                    model_hash,
                })
            }
        }
    }
    fn busy(&self) -> Result<bool> {
        Ok(match &self.controller {
            Controller::Espresso { espresso } => espresso.busy(),
            Controller::Motor { motor, .. } | Controller::Milk { motor, .. } => {
                motor.busy(self.descriptor.require_motor()?, &self.engine)?
            }
            Controller::Hob { hob } => matches!(hob.state, HobState::Running { .. }),
            Controller::Oven { oven } => matches!(oven.state, OvenState::Baking { .. }),
            Controller::Dishwasher { dishwasher } => dishwasher.active(),
            Controller::Pastry { pastry } => pastry.busy(),
            Controller::Refrigerator { .. }
            | Controller::IceMaker { .. }
            | Controller::Scale { .. }
            | Controller::Fixture { .. } => false,
        })
    }
    pub(crate) fn command(&mut self, action: &Action) -> Result<()> {
        match action {
            Action::Inspect => {}
            Action::MoveCup { outlet, position } => {
                let Controller::Espresso { espresso } = &mut self.controller else {
                    bail!("Cup controls require the espresso machine")
                };
                espresso.move_cup(self.descriptor.require_espresso()?, *outlet, *position)?;
            }
            Action::EmptyCup { outlet } => {
                let Controller::Espresso { espresso } = &mut self.controller else {
                    bail!("Cup controls require the espresso machine")
                };
                espresso.empty_cup(
                    self.descriptor.require_espresso()?,
                    *outlet,
                    &mut self.engine,
                )?;
            }
            Action::ServeCup { outlet } => {
                let Controller::Espresso { espresso } = &mut self.controller else {
                    bail!("Serving requires an espresso machine")
                };
                espresso.serve_cup(
                    self.descriptor.require_espresso()?,
                    *outlet,
                    &mut self.engine,
                )?;
            }
            Action::SetShotDose {
                group,
                slot,
                duration_s,
            } => {
                let Controller::Espresso { espresso } = &mut self.controller else {
                    bail!("Dose controls require the espresso machine")
                };
                espresso.set_shot_dose(
                    self.descriptor.require_espresso()?,
                    *group,
                    *slot,
                    *duration_s,
                )?;
            }
            Action::SetHotWaterDose { duration_s } => {
                let Controller::Espresso { espresso } = &mut self.controller else {
                    bail!("Dose controls require the espresso machine")
                };
                espresso.set_hot_water_dose(*duration_s)?;
            }
            Action::StopHotWater => {
                let Controller::Espresso { espresso } = &mut self.controller else {
                    bail!("Hot-water controls require the espresso machine")
                };
                espresso.stop_hot_water(self.descriptor.require_espresso()?, &mut self.engine)?;
            }
            Action::StopShot { group } => {
                let Controller::Espresso { espresso } = &mut self.controller else {
                    bail!("Shot controls require the espresso machine")
                };
                espresso.stop_shot(
                    self.descriptor.require_espresso()?,
                    *group,
                    &mut self.engine,
                )?;
            }
            Action::SteamWand {
                group,
                angle_degrees,
            } => {
                let Controller::Espresso { espresso } = &mut self.controller else {
                    bail!("Wand controls require the espresso machine")
                };
                espresso.wand(
                    self.descriptor.require_espresso()?,
                    *group,
                    *angle_degrees,
                    &mut self.engine,
                )?;
            }
            Action::Portafilter { group, position } => {
                ensure!(
                    matches!(self.hand, Hand::Released),
                    "Release the held portafilter before guided locking"
                );
                let Controller::Espresso { espresso } = &mut self.controller else {
                    bail!("Portafilter controls require the espresso machine")
                };
                espresso.portafilter(
                    self.descriptor.require_espresso()?,
                    *group,
                    *position,
                    &mut self.engine,
                )?;
            }
            Action::Steam { group, open } => {
                let Controller::Espresso { espresso } = &mut self.controller else {
                    bail!("Steam controls require the espresso machine")
                };
                espresso.steam(
                    self.descriptor.require_espresso()?,
                    *group,
                    *open,
                    &mut self.engine,
                )?;
            }
            Action::WaterSupply { available } => {
                let Controller::Espresso { espresso } = &mut self.controller else {
                    bail!("Water-supply controls require the espresso machine")
                };
                espresso.water(
                    self.descriptor.require_espresso()?,
                    *available,
                    &mut self.engine,
                )?;
            }
            Action::Require { state } => {
                let accepted = match state {
                    RequiredState::Stopped => !self.busy()?,
                    RequiredState::Stable => {
                        matches!(&self.controller, Controller::Scale { scale } if scale.state == crate::appliance_services::Reading::Stable)
                    }
                    RequiredState::Ready => match &self.controller {
                        Controller::Espresso { espresso } => espresso.ready(),
                        Controller::Oven { oven } => matches!(oven.state, OvenState::Ready { .. }),
                        Controller::Dishwasher { dishwasher } => {
                            dishwasher.phase == WashPhase::Ready
                        }
                        Controller::Pastry { pastry } => {
                            pastry.bench_floured
                                && !matches!(pastry.state, PastryState::Fault { .. })
                        }
                        Controller::Fixture { .. } => true,
                        _ => false,
                    },
                    RequiredState::Complete => match &self.controller {
                        Controller::Espresso { espresso } => espresso.complete(),
                        Controller::Motor { motor, .. } | Controller::Milk { motor, .. } => {
                            matches!(motor.state, MotorState::Complete)
                        }
                        Controller::Hob { hob } => matches!(hob.state, HobState::Complete),
                        Controller::Oven { oven } => matches!(oven.state, OvenState::Complete),
                        Controller::Dishwasher { dishwasher } => {
                            dishwasher.phase == WashPhase::Complete
                        }
                        Controller::Pastry { pastry } => {
                            matches!(pastry.state, PastryState::Complete)
                        }
                        _ => false,
                    },
                };
                ensure!(
                    accepted,
                    "The appliance has not reached the required {:?} state",
                    state
                );
            }
            Action::MoveToSlot { slot } => {
                self.require_handling()?;
                ensure!(
                    matches!(self.hand, Hand::Holding { .. }),
                    "Grasp the carrier before placement"
                );
                let (site, half) = match (self.descriptor.family, slot) {
                    (ApplianceFamily::Oven, StorageSlot::Oven { level }) => {
                        let oven = self.descriptor.require_oven()?;
                        ensure!(
                            *level >= 1 && usize::from(*level) <= oven.slots.len(),
                            "Select oven slot 1–{}",
                            oven.slots.len()
                        );
                        (oven.slots[usize::from(*level) - 1].clone(), oven.slot_half)
                    }
                    (ApplianceFamily::Refrigerator, StorageSlot::Refrigerator { right, level }) => {
                        let fridge = self.descriptor.require_refrigerator()?;
                        let found = fridge
                            .storage_slots
                            .iter()
                            .find(|s| s.right == *right && s.level == *level)
                            .context("Select a valid refrigerator shelf")?;
                        let door = fridge
                            .doors
                            .get(found.door_index)
                            .context("Refrigerator slot references missing door")?;
                        ensure!(
                            self.engine.joint(&door.joint)?.0 >= door.handling_open_rad,
                            "Open the selected compartment before placement"
                        );
                        (found.site.clone(), found.half)
                    }
                    _ => bail!("Storage slot does not belong to this appliance"),
                };
                let target = self.engine.site(&site)?;
                if self.engine.has_body("storage_occupant") {
                    let (low, high) = self.engine.collision_bounds("storage_occupant")?;
                    ensure!(
                        !(0..3).all(|axis| target[axis] - half[axis] < high[axis]
                            && target[axis] + half[axis] > low[axis]),
                        "The selected storage slot is occupied"
                    );
                }
                if let Hand::Holding {
                    position,
                    quaternion,
                    ..
                } = &mut self.hand
                {
                    *position = target;
                    *quaternion = [1., 0., 0., 0.];
                }
            }
            Action::Advance { .. } => bail!("Advance is executed by the step loop"),
            Action::Start { program } => {
                ensure!(
                    self.attachment_holds.is_empty(),
                    "Release or couple held attachments before starting"
                );
                if matches!(
                    program,
                    Program::EspressoShot { .. } | Program::EspressoShotPreset { .. }
                ) {
                    ensure!(
                        matches!(self.hand, Hand::Released),
                        "Release the held portafilter before dispensing"
                    );
                }
                program.validate(&self.descriptor)?;
                match &mut self.controller {
                    Controller::Espresso { espresso } => espresso.start(
                        self.descriptor.require_espresso()?,
                        program,
                        &mut self.engine,
                    )?,
                    Controller::Motor { motor, vessel } => {
                        motor.start(
                            &self.descriptor,
                            program,
                            &self.engine,
                            vessel,
                            &self.contents,
                        )?;
                    }
                    Controller::Milk {
                        motor,
                        vessel,
                        program: active,
                        ..
                    } => {
                        motor.start(
                            &self.descriptor,
                            program,
                            &self.engine,
                            vessel,
                            &self.contents,
                        )?;
                        *active = Some(program.clone());
                    }
                    Controller::Hob { hob } => hob.start(&self.descriptor, program)?,
                    Controller::Oven { oven } => {
                        oven.start(&self.descriptor, program, &self.engine)?
                    }
                    Controller::Refrigerator { refrigerator } => {
                        refrigerator.cooling = Cooling::Holding
                    }
                    Controller::IceMaker { ice_maker } => {
                        ice_maker.start(self.descriptor.require_ice_maker()?, &mut self.engine)?
                    }
                    Controller::Scale { .. } => {}
                    Controller::Dishwasher { dishwasher } => dishwasher.start(&self.engine)?,
                    Controller::Pastry { pastry } => {
                        pastry.start(program, &self.contents, &mut self.engine)?
                    }
                    Controller::Fixture { .. } => {
                        bail!("Program does not belong to this appliance")
                    }
                }
            }
            Action::Stop => match &mut self.controller {
                Controller::Espresso { espresso } => {
                    espresso.stop(self.descriptor.require_espresso()?, &mut self.engine)?
                }
                Controller::Motor { motor, .. } | Controller::Milk { motor, .. } => {
                    motor.stop(self.descriptor.require_motor()?, &mut self.engine)?
                }
                Controller::Hob { hob } => {
                    if matches!(hob.state, HobState::Running { .. }) {
                        hob.state = HobState::Off;
                    }
                    hob.heater_w = 0.;
                }
                Controller::Oven { oven } => oven.stop(false),
                Controller::Refrigerator { refrigerator } => {
                    refrigerator.cooling = Cooling::Off;
                    refrigerator.cooling_w = 0.;
                }
                Controller::IceMaker { ice_maker } => {
                    ice_maker.stop(self.descriptor.require_ice_maker()?, &mut self.engine)?
                }
                Controller::Scale { .. } | Controller::Fixture { .. } => {}
                Controller::Dishwasher { dishwasher } => {
                    dishwasher.transition(WashPhase::Off);
                    dishwasher.heater_w = 0.;
                    dishwasher.spray(&mut self.engine)?;
                }
                Controller::Pastry { pastry } => pastry.stop(&mut self.engine)?,
            },
            Action::Reset => match &mut self.controller {
                Controller::Motor { motor, vessel } | Controller::Milk { motor, vessel, .. } => {
                    motor.reset(&self.descriptor, &self.engine, vessel)?
                }
                Controller::Hob { hob } => hob.reset(&self.contents)?,
                Controller::Pastry { pastry } => pastry.reset(&mut self.engine)?,
                _ => bail!("This appliance has no reset command"),
            },
            Action::Resume => match &mut self.controller {
                Controller::Motor { motor, vessel } => {
                    motor.resume(&self.descriptor, &self.engine, vessel)?
                }
                Controller::Oven { oven } => {
                    oven.resume(self.descriptor.require_oven()?, &self.engine)?
                }
                _ => bail!("This appliance has no paused program"),
            },
            Action::Cooldown => {
                let Controller::Oven { oven } = &mut self.controller else {
                    bail!("Cooldown requires the oven")
                };
                oven.stop(true);
            }
            Action::SetContents { contents } => {
                ensure!(
                    !self.busy()? && matches!(self.contents, Contents::Empty),
                    "Stop and empty the appliance before receiving a batch"
                );
                contents.apply(&self.descriptor, &mut self.engine)?;
                if self.descriptor.family == ApplianceFamily::Pastry
                    && matches!(contents, Contents::Loaded { .. })
                {
                    self.engine.reset_flex("pastry_sheet")?;
                }
                self.contents = contents.clone();
            }
            Action::RemoveContents => {
                ensure!(!self.busy()?, "Stop before transferring contents");
                Contents::Empty.apply(&self.descriptor, &mut self.engine)?;
                self.contents = Contents::Empty;
            }
            Action::Door { open, right } => match &mut self.controller {
                Controller::Refrigerator { refrigerator } => refrigerator.door(
                    self.descriptor.require_refrigerator()?,
                    &mut self.engine,
                    *right,
                    *open,
                )?,
                Controller::IceMaker { ice_maker } => ice_maker.door(
                    self.descriptor.require_ice_maker()?,
                    &mut self.engine,
                    *open,
                )?,
                Controller::Oven { .. } => {
                    let oven = self.descriptor.require_oven()?;
                    self.engine.control(
                        &oven.door_demo_actuator,
                        if *open { oven.door_demo_open_rad } else { 0. },
                    )?;
                    if let Some(handle) = &oven.handle_actuator {
                        self.engine
                            .control(&handle.name, if *open { handle.open_target } else { 0. })?;
                    }
                }
                Controller::Dishwasher { .. } => self.engine.control(
                    "ucl_door_fixture",
                    if *open {
                        std::f64::consts::FRAC_PI_2
                    } else {
                        0.
                    },
                )?,
                Controller::Fixture { fixture } => {
                    let matched = fixture.set_by_role(
                        self.descriptor.require_fixture()?,
                        &["door", "drawer"],
                        *open,
                        &mut self.engine,
                    )?;
                    ensure!(matched, "This appliance has no selectable door");
                }
                _ => {
                    let Some(door) = &self.descriptor.door else {
                        bail!("This appliance has no selectable door");
                    };
                    self.engine
                        .control(&door.actuator, if *open { door.open_target } else { 0. })?;
                }
            },
            Action::Lid { open } => {
                if let Some(lid) = &self.descriptor.lid {
                    if let Some(secondary) = &lid.secondary_actuator {
                        let secondary_target = lid.secondary_open_target.unwrap_or(0.);
                        self.engine
                            .control(secondary, if *open { secondary_target } else { 0. })?;
                    }
                    self.engine
                        .control(&lid.actuator, if *open { lid.open_target } else { 0. })?;
                } else if let Controller::Fixture { fixture } = &mut self.controller {
                    let matched = fixture.set_by_role(
                        self.descriptor.require_fixture()?,
                        &["lid"],
                        *open,
                        &mut self.engine,
                    )?;
                    ensure!(matched, "This appliance has no removable lid");
                } else {
                    bail!("This appliance has no removable lid");
                }
            }
            Action::Guard { open } => {
                let motor = self
                    .descriptor
                    .motor
                    .as_ref()
                    .context("Guard requires a planetary mixer")?;
                if let Some(pa) = &motor.planetary_attachments {
                    self.engine.control(
                        &pa.guard_actuator,
                        if *open { pa.guard_open_rad } else { 0. },
                    )?;
                } else if let Some(guard) = &motor.guard_control {
                    self.engine
                        .control(&guard.actuator, if *open { guard.open_target } else { 0. })?;
                } else {
                    bail!("Guard requires a planetary mixer");
                }
            }
            Action::BowlLift { raised } => {
                let motor = self
                    .descriptor
                    .motor
                    .as_ref()
                    .context("Bowl lift requires a planetary mixer")?;
                if let Some(pa) = &motor.planetary_attachments {
                    self.engine
                        .control(&pa.lift_actuator, if *raised { 0. } else { pa.lift_down_m })?;
                } else if let Some(lift) = &motor.lift_control {
                    self.engine.control(
                        &lift.actuator,
                        if *raised { 0. } else { lift.lowered_target },
                    )?;
                } else {
                    bail!("Bowl lift requires a planetary mixer");
                }
            }
            Action::Rack { extended } => match &mut self.controller {
                Controller::Dishwasher { dishwasher } => {
                    ensure!(
                        matches!(self.hand, Hand::Released),
                        "Release the held part before moving the rack"
                    );
                    dishwasher.rack_target = if *extended {
                        RackPosition::Extended
                    } else {
                        RackPosition::Inserted
                    };
                }
                Controller::Espresso { espresso } => {
                    let Some(drip_tray) = &self.descriptor.require_espresso()?.drip_tray_actuator
                    else {
                        bail!("Rack command requires the dishwasher");
                    };
                    ensure!(
                        !espresso.busy(),
                        "Stop dispensing before sliding the drip tray"
                    );
                    self.engine.control(
                        &drip_tray.name,
                        if *extended { drip_tray.extended_m } else { 0. },
                    )?;
                }
                _ => bail!("Rack command requires the dishwasher"),
            },
            Action::MoveAttachment {
                part,
                position,
                quaternion,
            } => {
                self.require_mixer_access()?;
                ensure!(
                    self.attachment_holds.contains_key(part),
                    "Grasp this attachment first"
                );
                validate_pose(position, quaternion)?;
                self.attachment_holds
                    .insert(*part, (*position, *quaternion));
            }
            Action::ReleaseAttachment { part } => {
                let pa = self.require_mixer_access()?.clone();
                self.attachment_holds.remove(part);
                self.engine.apply_force(part.body(&pa), [0.; 6])?;
            }
            Action::GraspAttachment { part } => {
                let pa = self.require_mixer_access()?.clone();
                ensure!(
                    !self.attachment_holds.contains_key(part),
                    "The attachment is already held"
                );
                let (position, quaternion) = self.engine.body_pose(part.body(&pa))?;
                self.engine
                    .set_coupling(&format!("mix_{}_coupling", part.label()), false)?;
                if !matches!(part, MixerPart::Bowl) {
                    self.engine
                        .set_coupling(&format!("mix_{}_parking", part.label()), false)?;
                }
                self.attachment_holds.insert(*part, (position, quaternion));
            }
            Action::MoveToAttachment { part, parking } => {
                self.require_mixer_access()?;
                ensure!(
                    self.attachment_holds.contains_key(part),
                    "Grasp this attachment first"
                );
                let (position, quaternion) = self.attachment_target(*part, *parking)?;
                self.attachment_holds.insert(*part, (position, quaternion));
            }
            Action::EngageAttachment { part, parking } => {
                let pa = self.require_mixer_access()?.clone();
                let (target, orientation) = self.attachment_target(*part, *parking)?;
                let body = part.body(&pa);
                let (position, quaternion) = self.engine.body_pose(body)?;
                let distance = position
                    .iter()
                    .zip(target)
                    .map(|(a, b)| (a - b).powi(2))
                    .sum::<f64>()
                    .sqrt();
                let angle = rotation_error(orientation, quaternion)
                    .iter()
                    .map(|v| v * v)
                    .sum::<f64>()
                    .sqrt();
                let speed = self
                    .engine
                    .body_velocity(body)?
                    .iter()
                    .map(|v| v * v)
                    .sum::<f64>()
                    .sqrt();
                ensure!(
                    distance <= 0.003 && angle <= 0.03 && speed <= 0.04,
                    "Align and settle the attachment before coupling"
                );
                if !parking && !matches!(part, MixerPart::Bowl) {
                    let other = if matches!(part, MixerPart::Beater) {
                        "whip"
                    } else {
                        "beater"
                    };
                    ensure!(
                        !self.engine.coupling(&format!("mix_{other}_coupling"))?,
                        "Remove the installed tool first"
                    );
                }
                let suffix = if *parking { "parking" } else { "coupling" };
                self.engine
                    .set_coupling(&format!("mix_{}_{suffix}", part.label()), true)?;
                self.engine.apply_force(body, [0.; 6])?;
                self.attachment_holds.remove(part);
            }
            Action::Grasp => {
                self.require_handling()?;
                ensure!(
                    !has_planetary_attachments(&self.descriptor),
                    "Select a planetary attachment"
                );
                ensure!(
                    !matches!(
                        self.hand,
                        Hand::Holding {
                            part: HeldPart::Washer { .. },
                            ..
                        }
                    ),
                    "Release the held part before grasping"
                );
                let body = self.descriptor.require_port()?.body.as_str();
                let (position, quaternion) = self.engine.body_pose(body)?;
                match &mut self.controller {
                    Controller::Motor { vessel, .. } | Controller::Milk { vessel, .. } => {
                        vessel.coupled = false
                    }
                    Controller::Espresso { espresso } => {
                        espresso.filters[0].target = PortafilterPosition::Locked
                    }
                    _ => {}
                }
                self.hand = Hand::Holding {
                    part: HeldPart::Vessel,
                    position,
                    quaternion,
                };
            }
            Action::Move {
                position,
                quaternion,
            } => {
                self.require_handling()?;
                validate_pose(position, quaternion)?;
                let Hand::Holding {
                    position: held,
                    quaternion: orientation,
                    ..
                } = &mut self.hand
                else {
                    bail!("Grasp before moving the vessel")
                };
                *held = *position;
                *orientation = *quaternion;
            }
            Action::Release => self.release()?,
            Action::Engage => {
                self.require_handling()?;
                let (Controller::Motor { vessel, .. } | Controller::Milk { vessel, .. }) =
                    &mut self.controller
                else {
                    bail!("This vessel has no drive coupling")
                };
                let (distance, angle, speed) = vessel.errors(&self.descriptor, &self.engine)?;
                let Some(foot) = self.descriptor.foot_geom.as_deref() else {
                    bail!("Use planetary part couplings");
                };
                let body = self.descriptor.require_port()?.body.as_str();
                ensure!(
                    distance <= 0.003
                        && angle <= 0.03
                        && speed <= 0.04
                        && self.engine.support_force(foot)?
                            >= self.engine.body_mass(body)? * 9.81 * 0.5,
                    "Align, support and settle the vessel before coupling"
                );
                self.hand = Hand::Released;
                vessel.coupled = true;
            }
            Action::Tare => {
                let Controller::Scale { scale } = &mut self.controller else {
                    bail!("Tare requires the scale")
                };
                scale.tare()?;
            }
            Action::Zero => {
                let Controller::Scale { scale } = &mut self.controller else {
                    bail!("Zero requires the scale")
                };
                scale.zero()?;
            }
            Action::PrepareWash => {
                let Controller::Dishwasher { dishwasher } = &mut self.controller else {
                    bail!("Prepare requires the dishwasher")
                };
                dishwasher.prepare(&self.engine)?;
            }
            Action::DrainBlocked { blocked } => {
                let Controller::Dishwasher { dishwasher } = &mut self.controller else {
                    bail!("Drain fault requires the dishwasher")
                };
                dishwasher.drain_blocked = *blocked;
            }
            Action::LoadPart { part } => {
                let Controller::Dishwasher { dishwasher } = &mut self.controller else {
                    bail!("Rack loading requires the dishwasher")
                };
                dishwasher.load(&self.engine, *part)?;
                self.release()?;
                self.engine.apply_force(part.body(), [0.; 6])?;
            }
            Action::UnloadPart { part } => {
                let Controller::Dishwasher { dishwasher } = &mut self.controller else {
                    bail!("Rack unloading requires the dishwasher")
                };
                dishwasher.unload(&self.engine, *part)?;
            }
            Action::GraspPart { part } => {
                let Controller::Dishwasher { dishwasher } = &mut self.controller else {
                    bail!("Part handling requires the dishwasher")
                };
                dishwasher.require_access(&self.engine)?;
                ensure!(
                    matches!(self.hand, Hand::Released) && !dishwasher.parts[part.index()].loaded,
                    "Release the held part and unload rack custody before grasping"
                );
                let (position, quaternion) = self.engine.body_pose(part.body())?;
                self.hand = Hand::Holding {
                    part: HeldPart::Washer { part: *part },
                    position,
                    quaternion,
                };
            }
            Action::GrindDial { radians } => {
                ensure!(!self.busy()?, "Stop the grinder before adjusting the dial");
                let grinder = self
                    .descriptor
                    .motor
                    .as_ref()
                    .and_then(|m| m.grinder.as_ref())
                    .context("Grind dial requires a burr grinder")?;
                range(
                    *radians,
                    grinder.dial_range_rad[0],
                    grinder.dial_range_rad[1],
                )?;
                self.engine.control(&grinder.dial_actuator, *radians)?;
                if let Some(scale) = &grinder.dial_scale_actuator {
                    self.engine.control(
                        &scale.name,
                        (*radians / scale.divisor)
                            .clamp(scale.clamp_range[0], scale.clamp_range[1]),
                    )?;
                }
            }
            Action::Purge { active } => {
                let grinder = self
                    .descriptor
                    .motor
                    .as_ref()
                    .and_then(|m| m.grinder.as_ref())
                    .context("Purge requires a burr grinder")?;
                if let Some(actuator) = &grinder.purge_actuator {
                    let target = grinder.purge_target.unwrap_or(0.);
                    self.engine
                        .control(actuator, if *active { target } else { 0. })?;
                }
            }
            Action::BenchFlour { dusted } => {
                let Controller::Pastry { pastry } = &mut self.controller else {
                    bail!("Bench flour control requires the pastry bench")
                };
                pastry.set_bench_flour(*dusted, &mut self.engine)?;
            }
            Action::SetActuator { name, target } => {
                let Controller::Fixture { fixture } = &mut self.controller else {
                    bail!("SetActuator requires an articulated fixture appliance")
                };
                fixture.set_actuator(
                    self.descriptor.require_fixture()?,
                    name,
                    *target,
                    &mut self.engine,
                )?;
            }
        }
        self.engine.forward();
        Ok(())
    }
    fn require_mixer_access(&self) -> Result<&PlanetaryAttachmentsDescriptor> {
        let pa = self
            .descriptor
            .motor
            .as_ref()
            .and_then(|m| m.planetary_attachments.as_ref())
            .context("Select a planetary mixer")?;
        ensure!(!self.busy()?, "Stop the drive before handling attachments");
        ensure!(
            self.engine.joint(&pa.guard_joint)?.0.abs() >= pa.guard_open_rad.abs() - 0.05,
            "Fully open the guard"
        );
        ensure!(
            self.engine.joint(&pa.lift_joint)?.0 <= pa.lift_down_m + 0.003,
            "Lower the bowl before handling attachments"
        );
        Ok(pa)
    }
    fn attachment_target(&self, part: MixerPart, parking: bool) -> Result<([f64; 3], [f64; 4])> {
        ensure!(
            !parking || !matches!(part, MixerPart::Bowl),
            "The bowl rests on a bench"
        );
        if parking {
            return self.engine.body_pose(&format!("mix_{}_rack", part.label()));
        }
        let pa = self
            .descriptor
            .motor
            .as_ref()
            .and_then(|m| m.planetary_attachments.as_ref())
            .context("Select a planetary mixer")?;
        if matches!(part, MixerPart::Bowl) {
            Ok((
                self.engine.site("mix_bowl_mount")?,
                self.engine
                    .body_pose(&format!("{}_bowl_lift", pa.prefix))?
                    .1,
            ))
        } else {
            self.engine.body_pose(&format!("{}_tool_axis", pa.prefix))
        }
    }
    /// Opens the hand; the part that it held keeps no force from it.
    fn release(&mut self) -> Result<()> {
        if let Hand::Holding { part, .. } = std::mem::replace(&mut self.hand, Hand::Released) {
            let body = part.body(&self.descriptor)?;
            self.engine.apply_force(body, [0.; 6])?;
        }
        Ok(())
    }
    fn require_handling(&self) -> Result<()> {
        ensure!(!self.busy()?, "Stop heating and mixing before handling");
        if let Some(gate) = &self.descriptor.handling_gate {
            match gate {
                HandlingGateDescriptor::JointMax {
                    joint,
                    limit,
                    message,
                } => ensure!(self.engine.joint(joint)?.0 <= *limit, "{message}"),
                HandlingGateDescriptor::JointMin {
                    joint,
                    limit,
                    message,
                } => ensure!(self.engine.joint(joint)?.0 >= *limit, "{message}"),
            }
            return Ok(());
        }
        match self.descriptor.family {
            ApplianceFamily::Hob | ApplianceFamily::Milk | ApplianceFamily::Pastry => {}
            ApplianceFamily::Motor => {
                if has_planetary_attachments(&self.descriptor) {
                    self.require_mixer_access()?;
                }
            }
            ApplianceFamily::Espresso => {
                let espresso_desc = self.descriptor.require_espresso()?;
                ensure!(
                    espresso_desc.free_portafilter.is_some(),
                    "This command does not handle this appliance's vessel"
                );
                if let Controller::Espresso { espresso } = &self.controller {
                    ensure!(
                        espresso.brew_pressure_bar[0] < 0.2,
                        "Wait for group pressure to decay before handling"
                    );
                }
            }
            ApplianceFamily::Oven => {
                let oven = self.descriptor.require_oven()?;
                ensure!(
                    self.engine.joint(&oven.door_hinge)?.0 >= oven.handling_open_rad,
                    "Open the oven before handling"
                );
            }
            ApplianceFamily::Refrigerator => {
                let fridge = self.descriptor.require_refrigerator()?;
                let mut any_open = false;
                for door in &fridge.doors {
                    if self.engine.joint(&door.joint)?.0 >= door.handling_open_rad {
                        any_open = true;
                        break;
                    }
                }
                ensure!(any_open, "Open a refrigerator door before handling");
            }
            ApplianceFamily::IceMaker => {
                let im = self.descriptor.require_ice_maker()?;
                ensure!(
                    self.engine.joint(&im.door_hinge)?.0 >= im.handling_open_rad,
                    "Open the ice bin door before handling the scoop"
                );
            }
            ApplianceFamily::Dishwasher => {
                let Controller::Dishwasher { dishwasher } = &self.controller else {
                    unreachable!()
                };
                dishwasher.require_access(&self.engine)?;
            }
            ApplianceFamily::Fixture => {
                ensure!(
                    self.descriptor.port.is_some(),
                    "This command does not handle this appliance's vessel"
                );
            }
            ApplianceFamily::Scale => {
                bail!("This command does not handle this appliance's vessel")
            }
        }
        Ok(())
    }
    pub(crate) fn step(&mut self) -> Result<()> {
        match &mut self.controller {
            Controller::Espresso { espresso } => espresso.before_step(
                self.descriptor.require_espresso()?,
                &self.hand,
                &mut self.engine,
            )?,
            Controller::Dishwasher { dishwasher } => dishwasher.move_rack(&mut self.engine)?,
            Controller::Pastry { pastry } => pastry.before_step(&mut self.engine)?,
            Controller::Motor { motor, vessel } | Controller::Milk { motor, vessel, .. } => {
                if self.descriptor.has_socket_vessel {
                    vessel.apply(&self.hand, &self.descriptor, &mut self.engine)?;
                }
                motor.before_step(&self.descriptor, &mut self.engine, vessel, &self.contents)?;
            }
            _ => {}
        }
        if let Hand::Holding {
            part,
            position,
            quaternion,
        } = self.hand
            && !self.descriptor.has_socket_vessel
        {
            let body = part.body(&self.descriptor)?.to_owned();
            apply_pose_wrench(&mut self.engine, &body, position, quaternion)?;
        }
        if !self.attachment_holds.is_empty() {
            let pa = self
                .descriptor
                .motor
                .as_ref()
                .and_then(|m| m.planetary_attachments.as_ref())
                .context("Attachment holds require planetary attachments")?
                .clone();
            for (part, (position, quaternion)) in &self.attachment_holds {
                apply_pose_wrench(&mut self.engine, part.body(&pa), *position, *quaternion)?;
            }
        }
        self.engine.step()?;
        let dt = self.engine.timestep();
        match &mut self.controller {
            Controller::Espresso { espresso } => espresso.step(
                self.descriptor.require_espresso()?,
                &mut self.engine,
                &mut self.contents,
            )?,
            Controller::Motor { motor, vessel } => {
                motor.after_step(
                    &self.descriptor,
                    &mut self.engine,
                    vessel,
                    &mut self.contents,
                )?;
            }
            Controller::Milk {
                motor,
                vessel,
                program,
                jug_c,
                heater_w,
                input_j,
                loss_j,
                exchange_j,
            } => {
                let was_running = matches!(motor.state, MotorState::Running { .. });
                motor.after_step(
                    &self.descriptor,
                    &mut self.engine,
                    vessel,
                    &mut self.contents,
                )?;
                let running = matches!(motor.state, MotorState::Running { .. });
                let MotorModeDescriptor::Milk {
                    heater_w: rated_heater_w,
                    efficiency,
                    jug_loss_w_k,
                    jug_capacity_j_k,
                    exchange_conductance_w_k,
                    ..
                } = self.descriptor.require_motor()?.mode
                else {
                    bail!("Milk controller requires milk motor descriptor");
                };
                *heater_w = if running && matches!(program, Some(Program::HeatedMix { .. })) {
                    rated_heater_w
                } else {
                    0.
                };
                let input = *heater_w * efficiency;
                let loss = jug_loss_w_k * (*jug_c - 20.);
                *jug_c += (input - loss) * dt / jug_capacity_j_k;
                *input_j += input * dt;
                *loss_j += loss * dt;
                *exchange_j += self.contents.exchange(
                    jug_c,
                    jug_capacity_j_k,
                    exchange_conductance_w_k,
                    dt,
                )?;
                if let Some(Program::HeatedMix { target_c }) = program {
                    if was_running
                        && matches!(motor.state, MotorState::Complete)
                        && !self
                            .contents
                            .batch()
                            .is_some_and(|batch| batch.temperature() >= *target_c)
                    {
                        motor.state = MotorState::Fault {
                            reason: "Heating did not reach the target before the time limit".into(),
                        };
                        motor.disable(self.descriptor.require_motor()?, &mut self.engine)?;
                    }
                    if running
                        && self
                            .contents
                            .batch()
                            .is_some_and(|batch| batch.temperature() >= *target_c)
                    {
                        motor.state = MotorState::Complete;
                        *heater_w = 0.;
                        motor.disable(self.descriptor.require_motor()?, &mut self.engine)?;
                    }
                }
            }
            Controller::Hob { hob } => {
                hob.step(
                    self.descriptor.require_hob()?,
                    &self.engine,
                    &mut self.contents,
                )?;
            }
            Controller::Oven { oven } => {
                oven.step(
                    self.descriptor.require_oven()?,
                    &self.engine,
                    &mut self.contents,
                )?;
            }
            Controller::Refrigerator { refrigerator } => {
                refrigerator.step(
                    self.descriptor.require_refrigerator()?,
                    &mut self.engine,
                    &mut self.contents,
                )?;
            }
            Controller::IceMaker { ice_maker } => {
                ice_maker.step(
                    self.descriptor.require_ice_maker()?,
                    &mut self.engine,
                    &mut self.contents,
                )?;
            }
            Controller::Scale { scale } => scale.step(&self.engine)?,
            Controller::Dishwasher { dishwasher } => {
                dishwasher.step(&mut self.engine, &mut self.contents)?
            }
            Controller::Pastry { pastry } => {
                pastry.after_step(&mut self.engine, &mut self.contents)?
            }
            Controller::Fixture { fixture } => {
                fixture.step(self.descriptor.require_fixture()?, &self.engine)?
            }
        }
        if self.descriptor.ambient_cooling {
            if let Contents::Loaded { batch } = &mut self.contents {
                let heat = (20. - batch.temperature())
                    * batch.capacity()
                    * -(-0.6 * dt / batch.capacity()).exp_m1();
                batch.add_heat(heat)?;
            }
        }
        Ok(())
    }
    pub(crate) fn snapshot(&self) -> Checkpoint {
        Checkpoint {
            schema_version: 1,
            execution: ExecutionIdentity::current(),
            appliance: self.name.clone(),
            model_hash: self.model_hash.clone(),
            controller: self.controller.clone(),
            contents: self.contents.clone(),
            hand: self.hand.clone(),
            attachment_holds: self.attachment_holds.clone(),
            state: self.engine.state(),
            parameters: self.engine.model_state(),
        }
    }
    fn displays(&self) -> Result<Vec<Display>> {
        let mut values: Vec<(&str, String)> = Vec::new();
        let mut color = self.descriptor.display_color;
        let wants = |field: &str| {
            self.descriptor
                .live_displays
                .iter()
                .any(|entry| entry == field)
        };
        match &self.controller {
            Controller::Oven { oven } => {
                let remaining = match oven.state {
                    OvenState::Baking { remaining_s, .. }
                    | OvenState::Paused { remaining_s, .. } => remaining_s,
                    _ => 0.,
                };
                if wants("temperature") {
                    values.push(("temperature", format!("{:.0}", oven.chamber_c)));
                }
                if wants("timer") {
                    values.push(("timer", clock_text(remaining)));
                }
                if wants("program") {
                    values.push((
                        "program",
                        if matches!(
                            oven.state,
                            OvenState::Off | OvenState::Cooling | OvenState::Complete
                        ) {
                            "OFF"
                        } else {
                            "1"
                        }
                        .into(),
                    ));
                }
            }
            Controller::Motor { motor, .. } => {
                if wants("timer") {
                    let text = match motor.state {
                        MotorState::Running { remaining_s, .. } => clock_text(remaining_s),
                        MotorState::Paused { remaining_s, .. } => {
                            color = [0.9, 0.48, 0.035];
                            clock_text(remaining_s)
                        }
                        MotorState::Fault { .. } => {
                            color = [0.95, 0.09, 0.025];
                            "Err".into()
                        }
                        _ => clock_text(0.),
                    };
                    values.push(("timer", text));
                }
            }
            Controller::Milk { motor, jug_c, .. } => {
                if wants("temperature") {
                    let text = if matches!(motor.state, MotorState::Fault { .. }) {
                        "Err".into()
                    } else {
                        format!(
                            "{:.0}",
                            match &self.contents {
                                Contents::Loaded { batch } => batch.temperature(),
                                Contents::Empty => *jug_c,
                            }
                        )
                    };
                    values.push(("temperature", text));
                }
            }
            Controller::Refrigerator { refrigerator } => {
                if wants("temperature") {
                    values.push((
                        "temperature",
                        if matches!(refrigerator.cooling, Cooling::Off) {
                            "OFF".into()
                        } else {
                            format!("{:04.1}", refrigerator.cabinet_c)
                        },
                    ));
                }
            }
            Controller::Hob { hob } => {
                if wants("setting") {
                    let text = match &hob.state {
                        HobState::Running {
                            program: Program::HobPower { percent, .. },
                            ..
                        } => format!("{percent:.0}"),
                        HobState::Running {
                            program: Program::HobTemperature { target_c, .. },
                            ..
                        } => format!("{target_c:.0}"),
                        HobState::Fault { .. } => "Err".into(),
                        _ => "OFF".into(),
                    };
                    values.push(("setting", text));
                }
            }
            Controller::Scale { scale } => {
                use crate::appliance_services::Reading;
                let grams = scale.grams();
                if wants("weight") {
                    values.push((
                        "weight",
                        if scale.state == Reading::Overload {
                            "Err".into()
                        } else {
                            format!("{grams:.1}")
                        },
                    ));
                }
                if wants("unit") {
                    values.push(("unit", "g".into()));
                }
                if wants("zero") {
                    values.push((
                        "zero",
                        if scale.state == Reading::Stable && grams == 0. {
                            "0"
                        } else {
                            " "
                        }
                        .into(),
                    ));
                }
                if scale.state != Reading::Stable {
                    color = [0.3, 0.03, 0.01];
                }
            }
            Controller::Espresso { espresso } => {
                if self.descriptor.require_espresso()?.has_live_timers {
                    values.push(("left_timer", espresso.timer_text(Group::Left)));
                    values.push(("right_timer", espresso.timer_text(Group::Right)));
                }
            }
            Controller::Dishwasher { dishwasher } => {
                if wants("temperature") {
                    values.push((
                        "temperature",
                        match dishwasher.phase {
                            WashPhase::Off => "OFF".into(),
                            WashPhase::DoorFault | WashPhase::RackFault | WashPhase::DrainFault => {
                                "Err".into()
                            }
                            _ => format!("{:02.0}:{:02.0}", dishwasher.tank_c, dishwasher.boiler_c),
                        },
                    ));
                }
            }
            Controller::IceMaker { .. } | Controller::Fixture { .. } => {}
            Controller::Pastry { pastry } => {
                if wants("gauge") {
                    let text = match &pastry.state {
                        PastryState::Fault { .. } => {
                            color = [0.95, 0.09, 0.025];
                            "Err".into()
                        }
                        PastryState::PressingDough { .. } => {
                            format!("{:.1}mm", pastry.dough_block_height_mm)
                        }
                        PastryState::Draping { .. } => {
                            format!("{:.0}N", pastry.rim_crimp_force_n.max(1.0))
                        }
                        _ => format!("{:.1}mm", pastry.sheet_thickness_mm),
                    };
                    values.push(("gauge", text));
                }
            }
        }
        let mut displays = Vec::new();
        for (name, text) in values {
            let (p, q) = self.engine.body_pose(&format!("live_{name}"))?;
            let size = self.engine.geom_size(&format!("live_{name}_back"))?;
            displays.push(Display {
                name: name.into(),
                text,
                lamp: false,
                pose: [p[0], p[1], p[2], q[0], q[1], q[2], q[3]],
                width: size[0] * 2.,
                height: size[1] * 2.,
                color,
            });
        }
        for lamp_name in &self.descriptor.live_lamps {
            let active = match (&self.controller, lamp_name.as_str()) {
                (Controller::Hob { hob }, "live_power_lamp") => {
                    matches!(hob.state, HobState::Running { .. })
                }
                (Controller::Hob { hob }, "live_hold_lamp" | "live_temperature_mode") => matches!(
                    hob.state,
                    HobState::Running {
                        program: Program::HobTemperature { .. },
                        ..
                    }
                ),
                (Controller::Scale { scale }, _) => {
                    scale.state == crate::appliance_services::Reading::Stable
                }
                (Controller::Pastry { pastry }, "live_flour_lamp") => pastry.bench_floured,
                _ => false,
            };
            let (p, q) = self.engine.geom_pose(lamp_name)?;
            let size = self.engine.geom_size(lamp_name)?;
            displays.push(Display {
                name: lamp_name.clone(),
                text: String::new(),
                lamp: true,
                pose: [p[0], p[1], p[2], q[0], q[1], q[2], q[3]],
                width: size[0] * 2.,
                height: size[1].max(size[0]) * 2.,
                color: if active { color } else { [0.02, 0.02, 0.02] },
            });
        }
        Ok(displays)
    }
    pub(crate) fn sample(&self) -> Result<Sample> {
        let mut controller = serde_json::to_value(&self.controller)?;
        if let Some(scale) = controller
            .get_mut("scale")
            .and_then(serde_json::Value::as_object_mut)
        {
            scale.insert(
                "grams".into(),
                serde_json::json!(match &self.controller {
                    Controller::Scale { scale } => scale.grams(),
                    _ => unreachable!(),
                }),
            );
        }
        Ok(Sample {
            time_s: self.engine.time(),
            contents: self.contents.clone(),
            bodies: self.engine.body_poses()?,
            controller,
            displays: self.displays()?,
            flex_meshes: self.engine.flex_meshes()?,
        })
    }
}

fn has_planetary_attachments(descriptor: &ApplianceDescriptor) -> bool {
    descriptor
        .motor
        .as_ref()
        .is_some_and(|motor| motor.planetary_attachments.is_some())
}

fn validate_pose(position: &[f64; 3], quaternion: &[f64; 4]) -> Result<()> {
    ensure!(
        position.iter().all(|x| x.is_finite() && x.abs() <= 5.)
            && quaternion.iter().all(|x| x.is_finite())
            && (quaternion.iter().map(|x| x * x).sum::<f64>() - 1.).abs() < 1e-6,
        "Supply a bounded position and unit quaternion"
    );
    Ok(())
}
/// A restored hand holds a part of its lab at a bounded pose. A mixer holds
/// only attachments, only the dishwasher holds a wash part, and a held vessel
/// is not coupled to its drive.
fn validate_hand(
    descriptor: &ApplianceDescriptor,
    hand: &Hand,
    controller: &Controller,
) -> Result<()> {
    let Hand::Holding {
        part,
        position,
        quaternion,
    } = hand
    else {
        return Ok(());
    };
    validate_pose(position, quaternion)?;
    match part {
        HeldPart::Vessel => ensure!(
            !has_planetary_attachments(descriptor) && descriptor.port.is_some(),
            "A mixer holds only its attachments"
        ),
        HeldPart::Washer { .. } => ensure!(
            descriptor.family == ApplianceFamily::Dishwasher,
            "Only the dishwasher holds a wash part"
        ),
    }
    if let Controller::Motor { vessel, .. } | Controller::Milk { vessel, .. } = controller {
        ensure!(!vessel.coupled, "A held vessel cannot be coupled");
    }
    Ok(())
}
fn validate_controller(descriptor: &ApplianceDescriptor, controller: &Controller) -> Result<()> {
    ensure!(
        matches!(
            (descriptor.family, controller),
            (ApplianceFamily::Motor, Controller::Motor { .. })
                | (ApplianceFamily::Milk, Controller::Milk { .. })
                | (ApplianceFamily::Hob, Controller::Hob { .. })
                | (ApplianceFamily::Oven, Controller::Oven { .. })
                | (
                    ApplianceFamily::Refrigerator,
                    Controller::Refrigerator { .. }
                )
                | (ApplianceFamily::IceMaker, Controller::IceMaker { .. })
                | (ApplianceFamily::Scale, Controller::Scale { .. })
                | (ApplianceFamily::Dishwasher, Controller::Dishwasher { .. })
                | (ApplianceFamily::Pastry, Controller::Pastry { .. })
                | (ApplianceFamily::Espresso, Controller::Espresso { .. })
                | (ApplianceFamily::Fixture, Controller::Fixture { .. })
        ),
        "Controller does not belong to the selected appliance"
    );
    if let Controller::Pastry { pastry } = controller {
        pastry.validate()?;
    }
    if let Controller::Espresso { espresso } = controller {
        let spec = descriptor.require_espresso()?;
        ensure!(
            espresso.model.as_str() == spec.wire_alias
                || espresso.model.as_str() == descriptor.name,
            "Espresso model does not match checkpoint appliance"
        );
        espresso.validate(spec)?;
    }
    if let Controller::Dishwasher { dishwasher } = controller {
        range(dishwasher.rack_setpoint_m, -0.52, 0.)?;
    }
    if let Controller::Fixture { fixture } = controller {
        fixture.validate(descriptor.require_fixture()?)?;
    }
    Ok(())
}

pub fn run(assets: &Assets, request: Request) -> Result<Recording> {
    ensure!(
        request.schema_version == 1,
        "Unsupported appliance request version"
    );
    for identity in [&request.run_id, &request.attempt_id] {
        ensure!(
            !identity.is_empty()
                && identity.len() <= 128
                && identity
                    .bytes()
                    .all(|x| x.is_ascii_alphanumeric() || x == b'-'),
            "Supply a bounded run and attempt identity"
        );
    }
    ensure!(
        !request.actions.is_empty() && request.actions.len() <= 256,
        "Use 1–256 appliance actions"
    );
    let mut seconds = 0.;
    for action in &request.actions {
        if let Action::Advance { seconds: duration } = action {
            range(*duration, 0.0005, 600.)?;
            seconds += duration;
        }
    }
    ensure!(
        seconds <= 600.,
        "Each browser job advances at most 600 simulation seconds"
    );
    let initial = match request.initial {
        Opening::Fresh {
            appliance,
            contents,
        } => Initial::Fresh {
            appliance,
            contents,
        },
        Opening::Continue { checkpoint } => Initial::Continue {
            checkpoint: Box::new(checkpoint.open(crate::checkpoint::Kind::ApplianceCheckpoint)?),
        },
    };
    let mut lab = Lab::open(assets, initial)?;
    ensure!(
        seconds / lab.engine.timestep() <= 1_200_000.,
        "The job exceeds its native step budget"
    );
    let mut samples = vec![lab.sample()?];
    let mut events = Vec::new();
    let mut transferred = Vec::new();
    let mut outcome = Outcome::Completed;
    let mut next_sample = lab.engine.time() + 0.2;
    for (index, action) in request.actions.into_iter().enumerate() {
        let previous_contents = lab.contents.clone();
        if let Action::Advance { seconds } = action {
            let count = seconds / lab.engine.timestep();
            ensure!(
                count >= 1. && (count - count.round()).abs() < 1e-6,
                "Advance must contain a whole number of native steps"
            );
            let steps = count.round() as usize;
            for _ in 0..steps {
                lab.step()?;
                if lab.engine.time() + 1e-9 >= next_sample {
                    samples.push(lab.sample()?);
                    next_sample += 0.2;
                }
            }
        } else if let Err(error) = lab.command(&action) {
            let message = error.to_string();
            outcome = Outcome::Rejected {
                action: index,
                message: message.clone(),
            };
            events.push(Event::Rejected {
                index,
                time_s: lab.engine.time(),
                action,
                message,
            });
            break;
        }
        if matches!(action, Action::RemoveContents) {
            if let Contents::Loaded { batch } = previous_contents {
                transferred.push(batch);
            }
        }
        events.push(Event::Accepted {
            index,
            time_s: lab.engine.time(),
            action,
        });
    }
    let final_sample = lab.sample()?;
    if samples
        .last()
        .is_some_and(|sample| sample.time_s == final_sample.time_s)
    {
        samples.pop();
    }
    samples.push(final_sample);
    Ok(Recording {
        kind: "bakery-appliance-recording",
        schema_version: 1,
        run_id: request.run_id,
        attempt_id: request.attempt_id,
        appliance: lab.name.clone(),
        execution: ExecutionIdentity::current(),
        model_hash: lab.model_hash.clone(),
        outcome,
        events,
        samples,
        continuation: crate::checkpoint::Envelope::seal(
            crate::checkpoint::Kind::ApplianceCheckpoint,
            &lab.snapshot(),
        )?,
        transferred,
    })
}
