//! Live cells as a factory host addresses them: one command in, one reply
//! out. A cell stays resident between commands, so yielding to the host never
//! replans an operation or rebuilds a world.
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

use crate::{
    artifact::{BakeryTask, Case, IngredientLoad, Layout, Outcome, Segment},
    assets::Assets,
    cell::{
        ActionResult, Bounded, Cell, CellCheckpoint, CellDefinition, CellFixture, CellMotion,
        CellParams, CellRecording, HoldOffer, Observation, Slot,
    },
    compose::{Presentation, WorkcellLayout},
    intent::{Intent, Site},
    program::{self, Programs},
    robot::Robot,
};

/// A cell definition in the field order the command line writes.
#[derive(Serialize)]
#[serde(untagged)]
pub enum Defined {
    Robot(CellDefinition),
    Espresso(crate::espresso_cell::Definition),
    PourOver(crate::pour_over_cell::Definition),
    Gantry(crate::gantry_cell::Definition),
    TwoArm(crate::two_arm_cell::Definition),
    LooseTin(crate::loose_tin_cell::Definition),
}

/// What the reply to a `define` shows of a composed cell.
#[derive(Serialize)]
#[serde(untagged)]
pub enum Shown {
    Workcell(Box<Presentation>),
    Station(crate::pour_over_cell::Presentation),
}

/// Shared wire fields for parametric robot cell `define` requests.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RobotCellDefine {
    pub cell: String,
    pub robot: Robot,
    #[serde(default)]
    pub ingredients: Option<IngredientLoad>,
    #[serde(default)]
    pub clamp_force_n: Option<f64>,
    #[serde(default)]
    pub rack_x_mm: Option<i32>,
    #[serde(default)]
    pub rack_y_mm: Option<i32>,
    #[serde(default)]
    pub oven_shelf: Option<u8>,
    #[serde(default)]
    pub timestep: Option<f64>,
}

/// A new cell definition, pinned to this runner. The host names its run.
#[derive(Deserialize)]
#[serde(
    tag = "fixture",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Definition {
    Rack(RobotCellDefine),
    OvenRack(RobotCellDefine),
    SpannerOvenRack(RobotCellDefine),
    PanStaging(RobotCellDefine),
    /// A workcell composed from curated component packs (Plan 107 Phase 5).
    /// The layout names the robot.
    Composed {
        cell: String,
        layout: Box<WorkcellLayout>,
        #[serde(default)]
        ingredients: Option<IngredientLoad>,
        #[serde(default)]
        clamp_force_n: Option<f64>,
        #[serde(default)]
        timestep: Option<f64>,
    },
    Espresso {
        cell: String,
        appliance: crate::appliance_espresso::Model,
        #[serde(default)]
        grinder: Option<crate::appliances::Grinder>,
        #[serde(default)]
        recipe: Option<crate::espresso_cell::EspressoRecipeParams>,
    },
    PourOver {
        cell: String,
        #[serde(default)]
        robot: Option<Robot>,
        kettle_water_g: u32,
        #[serde(default)]
        kettle_water_c: Option<f64>,
        #[serde(default)]
        coffee_g: Option<u32>,
        drainage: crate::pour_over_cell::Drainage,
        fault: crate::pour_over_cell::Fault,
        #[serde(default)]
        grinder: Option<crate::appliances::Grinder>,
        #[serde(default)]
        recipe: Option<crate::pour_over_control::PourOverRecipeParams>,
        /// A composed station: the robot base of the layout, and the pour
        /// schedule of its skill.
        #[serde(default)]
        layout: Option<Box<WorkcellLayout>>,
    },
    Gantry {
        cell: String,
        mount: crate::gantry_control::Mount,
        mode: crate::gantry_control::Mode,
        fault: crate::gantry_control::Fault,
        #[serde(default)]
        tray_count: Option<u8>,
        #[serde(default)]
        payload_mass_g: Option<u16>,
        #[serde(default)]
        door_actuation: Option<crate::gantry_control::DoorActuation>,
    },
    TwoArm {
        cell: String,
        mode: crate::two_arm_cell::TwoArmMode,
    },
    LooseTin {
        cell: String,
        robot: Robot,
        regime: crate::native::TinRegime,
        tin_friction: f64,
        speed_scale: f64,
    },
}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Opening {
    Create {
        definition: CellDefinition,
    },
    /// `content` is the exact checkpoint bytes that `digest` names.
    Restore {
        content: String,
        digest: String,
        /// Numbers the next recording segment of an operation in progress.
        sequence: usize,
    },
}

/// A carrier entering or leaving the cell.
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Change {
    /// A composed workcell admits at a named site (the table when the
    /// change names none).
    Admission {
        carrier: String,
        #[serde(default)]
        site: Option<Site>,
    },
    Removal {
        carrier: String,
    },
}

#[derive(Deserialize)]
#[serde(
    tag = "op",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Command {
    Overhead {
        command: crate::native::overhead::Command,
    },
    /// A one-shot program, advanced in bounded calls.
    Program {
        command: program::Command,
    },
    Define {
        definition: Definition,
    },
    /// One appliance request to its recording, as `appliance` writes it.
    Appliance {
        request: crate::appliance_run::Request,
    },
    Espresso {
        command: crate::espresso_cell::Command,
    },
    PourOver {
        command: crate::pour_over_cell::Command,
    },
    Gantry {
        command: crate::gantry_cell::Command,
    },
    TwoArm {
        command: crate::two_arm_cell::Command,
    },
    LooseTin {
        command: crate::loose_tin_cell::Command,
    },
    Open {
        cell: String,
        opening: Opening,
    },
    /// Applies a boundary change to the live world and keeps the state
    /// before it, so the change can still be discarded.
    Prepare {
        cell: String,
        boundary: String,
        change: Change,
    },
    Commit {
        cell: String,
        boundary: String,
    },
    Discard {
        cell: String,
        boundary: String,
    },
    /// A baked cell starts a task; a composed workcell starts the intents
    /// of one of its skills.
    Start {
        cell: String,
        attempt_id: String,
        #[serde(default)]
        task: Option<BakeryTask>,
        #[serde(default)]
        intents: Option<Vec<Intent>>,
    },
    Recover {
        cell: String,
        attempt_id: String,
        carrier: String,
        handling_steps: usize,
        predecessor: String,
    },
    /// Advances the running operation, or the idle world, by at most `steps`.
    /// With `stop_at_hold`, an idle cell stops at the step where its hold
    /// qualifies.
    Advance {
        cell: String,
        steps: usize,
        #[serde(default)]
        stop_at_hold: bool,
    },
    Export {
        cell: String,
    },
    Observe {
        cell: String,
    },
    Dispose {
        cell: String,
    },
}

/// A checkpoint by the digest and length of its stored content.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointRef {
    pub digest: String,
    pub byte_length: usize,
    /// Integration steps since the cell was created.
    pub step: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Executing {
    pub attempt_id: String,
    pub step: usize,
    pub sequence: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Stopped {
    Idle,
    Allowance,
    Event,
    Terminal,
}

#[derive(Serialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum Reply {
    Overhead {
        reply: crate::native::overhead::Reply,
    },
    Program {
        reply: program::Reply,
    },
    Defined {
        definition: Defined,
        /// What a composed workcell shows: the pose of its robot base, its
        /// fixture, its display geometry and its sites; for a composed
        /// station, the pose of its robot base and its ready pose.
        #[serde(skip_serializing_if = "Option::is_none")]
        presentation: Option<Shown>,
    },
    /// The recording file, exactly as the command line writes it.
    Appliance {
        file: String,
    },
    /// A station reply keeps its keys in sorted order (`station_reply`).
    Espresso {
        #[serde(serialize_with = "crate::station_reply::sorted")]
        reply: crate::espresso_cell::Reply,
    },
    PourOver {
        #[serde(serialize_with = "crate::station_reply::sorted")]
        reply: crate::pour_over_cell::Reply,
    },
    Gantry {
        #[serde(serialize_with = "crate::station_reply::sorted")]
        reply: crate::gantry_cell::Reply,
    },
    TwoArm {
        #[serde(serialize_with = "crate::station_reply::sorted")]
        reply: crate::two_arm_cell::Reply,
    },
    LooseTin {
        #[serde(serialize_with = "crate::station_reply::sorted")]
        reply: crate::loose_tin_cell::Reply,
    },
    Opened {
        checkpoint: CheckpointRef,
        slot: Slot,
        /// Each carrier slot of a composed workcell.
        #[serde(skip_serializing_if = "Vec::is_empty")]
        slots: Vec<Slot>,
        operation: Option<Executing>,
    },
    Prepared {
        boundary: String,
        predecessor: String,
        checkpoint: CheckpointRef,
        slot: Slot,
        observation: Observation,
        recording: CellRecording,
    },
    Committed {
        checkpoint: CheckpointRef,
    },
    Discarded {
        checkpoint: CheckpointRef,
    },
    Started {
        attempt_id: String,
        plan: Vec<String>,
        /// How a composed workcell planned the motion.
        #[serde(skip_serializing_if = "Option::is_none")]
        planning: Option<crate::planner::Report>,
    },
    /// The plan failed before any step; the cell is unchanged.
    Refused {
        attempt_id: String,
        outcome: Outcome,
    },
    Advanced {
        stop: Stopped,
        /// Present whenever an operation advanced.
        segment: Option<Segment>,
        /// Present for an idle advance, with exact samples and both endpoints.
        recording: Option<CellRecording>,
        outcome: Option<Outcome>,
        /// The settled hold a rested, idle cell may enter instead of stepping.
        hold: Option<HoldOffer>,
        checkpoint: CheckpointRef,
    },
    Exported {
        content: String,
        checkpoint: CheckpointRef,
        sequence: usize,
    },
    Observed {
        observation: Observation,
    },
    Disposed,
    /// The command failed and changed nothing. A missing model file names its
    /// path, so that the browser worker can mount its pack and send the
    /// command again.
    Failed {
        message: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        missing: Option<String>,
    },
}

struct Prepared {
    boundary: String,
    before: CellCheckpoint,
    /// The segment number of the operation in progress before the change.
    sequence: usize,
}

struct Live {
    cell: Cell,
    prepared: Option<Prepared>,
}

pub struct Host {
    overhead: Option<crate::native::overhead::Exchange>,
    stations: crate::station_reply::StationRegistry,
    programs: Programs,
    assets: Assets,
    cells: BTreeMap<String, Live>,
}

/// The reply to a start or a recovery: the plan, or the refusal of a plan
/// that failed before any step.
fn started_reply(started: ActionResult, other: &'static str) -> Result<Reply> {
    match started {
        ActionResult::Started {
            attempt_id,
            plan,
            planning,
        } => Ok(Reply::Started {
            attempt_id,
            plan,
            planning,
        }),
        ActionResult::Refused {
            attempt_id,
            outcome,
        } => Ok(Reply::Refused {
            attempt_id,
            outcome,
        }),
        _ => bail!("{other}"),
    }
}

fn reference(cell: &mut Cell) -> Result<CheckpointRef> {
    let seal = cell.seal()?;
    Ok(CheckpointRef {
        digest: seal.digest,
        byte_length: seal.byte_length,
        step: seal.steps,
    })
}

impl Host {
    pub fn new(assets: Assets) -> Self {
        Self {
            stations: crate::station_reply::StationRegistry::default(),
            programs: Programs::default(),
            overhead: None,
            assets,
            cells: BTreeMap::new(),
        }
    }

    /// A cell with no boundary change awaiting its commit.
    fn settled(&mut self, cell: &str) -> Result<&mut Cell> {
        let live = self.cells.get_mut(cell).context("Unknown cell")?;
        ensure!(
            live.prepared.is_none(),
            "A prepared boundary awaits commit or discard"
        );
        Ok(&mut live.cell)
    }

    fn open(&mut self, id: String, opening: Opening) -> Result<Reply> {
        ensure!(!self.cells.contains_key(&id), "The cell is already open");
        let mut cell = match opening {
            Opening::Create { definition } => Cell::create(&self.assets, definition)?,
            Opening::Restore {
                content,
                digest,
                sequence,
            } => Cell::restore(
                &self.assets,
                CellCheckpoint::from_content(content.as_bytes(), &digest)?,
                sequence,
            )?,
        };
        ensure!(
            cell.definition().cell_id == id,
            "The definition names another cell"
        );
        let reply = Reply::Opened {
            checkpoint: reference(&mut cell)?,
            slot: cell.slot().clone(),
            slots: cell.slots(),
            operation: cell.in_progress().map(|operation| Executing {
                attempt_id: operation.attempt_id.into(),
                step: operation.step,
                sequence: operation.sequence,
            }),
        };
        self.cells.insert(
            id,
            Live {
                cell,
                prepared: None,
            },
        );
        Ok(reply)
    }

    fn prepare(&mut self, id: &str, boundary: String, change: Change) -> Result<Reply> {
        let before = self.settled(id)?.checkpoint()?;
        let live = self.cells.get_mut(id).context("Unknown cell")?;
        let sequence = live
            .cell
            .in_progress()
            .map_or(0, |operation| operation.sequence);
        let before_sample = live.cell.sample();
        let before_slot = live.cell.slot().clone();
        let changed = match &change {
            Change::Admission { carrier, site } => live.cell.admit(carrier, *site),
            Change::Removal { carrier } => live.cell.remove(carrier),
        };
        let observation = match changed {
            Ok(ActionResult::Admitted { observation, .. })
            | Ok(ActionResult::Removed { observation, .. }) => observation,
            Ok(_) => bail!("A boundary change reported another action"),
            // A change can be refused after it wrote the carrier body: the
            // state before it returns, with the segment number of its
            // operation. A refusal that wrote nothing, such as the refusal of
            // a busy cell, leaves the cell as it is (Refactor 18, step 12).
            Err(error) => {
                if live.cell.checkpoint()?.digest != before.digest {
                    live.cell = Cell::restore(&self.assets, before, sequence)?;
                }
                return Err(error);
            }
        };
        let motion = match change {
            Change::Admission { .. } => CellMotion::Admission {
                step: before.steps,
                before: before_sample,
                after: live.cell.sample(),
                before_slot,
                after_slot: live.cell.slot().clone(),
            },
            Change::Removal { .. } => CellMotion::Removal {
                step: before.steps,
                before: before_sample,
                after: live.cell.sample(),
                before_slot,
                after_slot: live.cell.slot().clone(),
            },
        };
        let reply = Reply::Prepared {
            boundary: boundary.clone(),
            predecessor: before.digest.clone(),
            checkpoint: reference(&mut live.cell)?,
            slot: live.cell.slot().clone(),
            observation,
            recording: live.cell.recording(before.digest.clone(), motion)?,
        };
        live.prepared = Some(Prepared {
            boundary,
            before,
            sequence,
        });
        Ok(reply)
    }

    /// Ends a prepared change: `keep` makes it the cell's state, otherwise
    /// the state before it returns. The change stays prepared until its end
    /// succeeds: after a failed restore the cell still refuses every other
    /// command, and the discard can be sent again.
    fn conclude(&mut self, id: &str, boundary: &str, keep: bool) -> Result<Reply> {
        let live = self.cells.get_mut(id).context("Unknown cell")?;
        let prepared = live.prepared.as_ref().context("No boundary is prepared")?;
        ensure!(
            prepared.boundary == boundary,
            "Another boundary is prepared"
        );
        let reply = if keep {
            Reply::Committed {
                checkpoint: reference(&mut live.cell)?,
            }
        } else {
            let mut cell = Cell::restore(&self.assets, prepared.before.clone(), prepared.sequence)?;
            let checkpoint = reference(&mut cell)?;
            live.cell = cell;
            Reply::Discarded { checkpoint }
        };
        live.prepared = None;
        Ok(reply)
    }

    /// Answers one JSON command with one JSON reply. A refused command
    /// leaves its cell unchanged and replies with the reason, so every
    /// transport carries the same exchange.
    pub fn answer(&mut self, input: &[u8]) -> Result<Vec<u8>> {
        let reply = serde_json::from_slice::<Command>(input)
            .map_err(anyhow::Error::from)
            .and_then(|command| self.handle(command))
            .unwrap_or_else(|error| Reply::Failed {
                missing: crate::assets::missing(&error).map(str::to_owned),
                message: error.to_string(),
            });
        Ok(serde_json::to_vec(&reply)?)
    }

    fn define(&self, definition: Definition) -> Result<(Defined, Option<Shown>)> {
        if let Definition::Composed {
            cell,
            layout,
            ingredients,
            clamp_force_n,
            timestep,
        } = definition
        {
            // The model hash names the layout; the composition then proves
            // that it compiles within the limits, before any cell opens.
            let robot = crate::compose::robot_of(&layout)?;
            let definition = CellDefinition::with_params(
                &self.assets,
                format!("run-{}", program::fresh_identity()?),
                cell,
                robot,
                CellFixture::Composed,
                Case::Nominal,
                CellParams {
                    ingredients,
                    clamp_force_n,
                    timestep,
                    workcell: Some(layout.clone()),
                    ..CellParams::default()
                },
            )?;
            let presentation = crate::native::Engine::open_composed(
                &self.assets,
                &layout,
                definition.ingredients,
                definition.clamp_force_n,
                definition.timestep,
            )?
            .presentation(&self.assets, &layout)?;
            return Ok((
                Defined::Robot(definition),
                Some(Shown::Workcell(Box::new(presentation))),
            ));
        }
        let defined = self.define_baked(definition)?;
        let shown = match &defined {
            Defined::PourOver(station) if station.layout.is_some() => Some(Shown::Station(
                crate::pour_over_cell::Presentation::of(&self.assets, station)?,
            )),
            _ => None,
        };
        Ok((defined, shown))
    }

    fn define_baked(&self, definition: Definition) -> Result<Defined> {
        let run = || -> Result<String> { Ok(format!("run-{}", program::fresh_identity()?)) };
        let layout_for = |rack_x_mm: Option<i32>, rack_y_mm: Option<i32>| -> Result<Layout> {
            Layout::rack(rack_x_mm.unwrap_or(0), rack_y_mm.unwrap_or(0))
        };
        let robot = |fixture: CellFixture, def: RobotCellDefine| -> Result<_> {
            let allows_layout = fixture != CellFixture::PanStaging;
            let allows_shelf = matches!(
                fixture,
                CellFixture::OvenRack | CellFixture::SpannerOvenRack
            );
            ensure!(
                allows_layout || (def.rack_x_mm.is_none() && def.rack_y_mm.is_none()),
                "Pan-staging cells do not accept rack offsets"
            );
            ensure!(
                allows_shelf || def.oven_shelf.is_none(),
                "Only oven-rack cells accept ovenShelf"
            );
            let layout = if allows_layout {
                layout_for(def.rack_x_mm, def.rack_y_mm)?
            } else {
                Layout::Fixed
            };
            Ok(Defined::Robot(CellDefinition::with_params(
                &self.assets,
                run()?,
                def.cell,
                def.robot,
                fixture,
                Case::Nominal,
                CellParams {
                    ingredients: def.ingredients,
                    clamp_force_n: def.clamp_force_n,
                    layout,
                    oven_shelf: def.oven_shelf,
                    timestep: def.timestep,
                    workcell: None,
                },
            )?))
        };
        match definition {
            Definition::Rack(def) => robot(CellFixture::Rack, def),
            Definition::OvenRack(def) => robot(CellFixture::OvenRack, def),
            Definition::SpannerOvenRack(def) => robot(CellFixture::SpannerOvenRack, def),
            Definition::PanStaging(def) => robot(CellFixture::PanStaging, def),
            Definition::Composed { .. } => bail!("A composed workcell is defined from its layout"),
            Definition::Espresso {
                cell,
                appliance,
                grinder,
                recipe,
            } => Ok(Defined::Espresso(
                crate::espresso_cell::Definition::with_params(
                    &self.assets,
                    cell,
                    "espresso-service".into(),
                    appliance,
                    grinder,
                    recipe,
                )?,
            )),
            Definition::PourOver {
                cell,
                robot: model,
                kettle_water_g,
                kettle_water_c,
                coffee_g,
                drainage,
                fault,
                grinder,
                recipe,
                layout,
            } => Ok(Defined::PourOver(crate::pour_over_cell::Definition::new(
                &self.assets,
                cell,
                "pour-over-service".into(),
                match (&layout, model) {
                    // The layout of a composed station names its robot.
                    (Some(layout), None) => crate::compose::robot_of(layout)?,
                    (_, model) => model.unwrap_or_else(Robot::fairino_fr10),
                },
                crate::pour_over_cell::Station {
                    kettle_water_g,
                    kettle_water_c: kettle_water_c.unwrap_or(93.),
                    coffee_g: coffee_g.unwrap_or(27),
                    drainage,
                    fault,
                    grinder,
                    recipe,
                },
                layout,
            )?)),
            Definition::Gantry {
                cell,
                mount,
                mode,
                fault,
                tray_count,
                payload_mass_g,
                door_actuation,
            } => Ok(Defined::Gantry(crate::gantry_cell::Definition::new(
                &self.assets,
                "gantry-bake-service".into(),
                cell,
                crate::gantry_cell::StationInput {
                    mount,
                    mode,
                    fault,
                    tray_count: tray_count.unwrap_or(1),
                    payload_mass_g,
                    door_actuation: door_actuation.unwrap_or_default(),
                }
                .try_into()
                .map_err(anyhow::Error::msg)?,
            )?)),
            Definition::TwoArm { cell, mode } => Ok(Defined::TwoArm(crate::two_arm_cell::define(
                &self.assets,
                "two-arm-bake-service".into(),
                cell,
                crate::two_arm_cell::TwoArmStation { mode },
            )?)),
            Definition::LooseTin {
                cell,
                robot,
                regime,
                tin_friction,
                speed_scale,
            } => Ok(Defined::LooseTin(crate::loose_tin_cell::define(
                &self.assets,
                "loose-tin-service".into(),
                cell,
                robot,
                crate::loose_tin_cell::LooseTinStation {
                    regime,
                    tin_friction,
                    speed_scale,
                },
            )?)),
        }
    }

    pub fn handle(&mut self, command: Command) -> Result<Reply> {
        match command {
            Command::Overhead { command } => Ok(Reply::Overhead {
                reply: crate::native::overhead::handle(&self.assets, &mut self.overhead, command)?,
            }),
            Command::Program { command } => Ok(Reply::Program {
                reply: self.programs.handle(&self.assets, command)?,
            }),
            Command::Define { definition } => {
                let (definition, presentation) = self.define(definition)?;
                Ok(Reply::Defined {
                    definition,
                    presentation,
                })
            }
            Command::Appliance { request } => {
                let mut file =
                    serde_json::to_vec(&crate::appliance_run::run(&self.assets, request)?)?;
                ensure!(file.len() <= 16 * 1024 * 1024, "Output exceeds 16 MiB");
                file.push(b'\n');
                Ok(Reply::Appliance {
                    file: String::from_utf8(file)?,
                })
            }
            Command::Espresso { command } => Ok(Reply::Espresso {
                reply: self.stations.espresso.handle(&self.assets, command)?,
            }),
            Command::PourOver { command } => Ok(Reply::PourOver {
                reply: self.stations.pour_over.handle(&self.assets, command)?,
            }),
            Command::Gantry { command } => Ok(Reply::Gantry {
                reply: self.stations.gantry.handle(&self.assets, command)?,
            }),
            Command::TwoArm { command } => Ok(Reply::TwoArm {
                reply: self.stations.two_arm.handle(&self.assets, command)?,
            }),
            Command::LooseTin { command } => Ok(Reply::LooseTin {
                reply: self.stations.loose_tin.handle(&self.assets, command)?,
            }),
            Command::Open { cell, opening } => self.open(cell, opening),
            Command::Prepare {
                cell,
                boundary,
                change,
            } => self.prepare(&cell, boundary, change),
            Command::Commit { cell, boundary } => self.conclude(&cell, &boundary, true),
            Command::Discard { cell, boundary } => self.conclude(&cell, &boundary, false),
            Command::Start {
                cell,
                attempt_id,
                task,
                intents,
            } => {
                let cell = self.settled(&cell)?;
                let started = match (task, intents) {
                    (Some(task), None) => cell.start(&attempt_id, task)?,
                    (None, Some(intents)) => cell.start_intents(&attempt_id, intents)?,
                    _ => bail!("A start names a task or the intents of a skill"),
                };
                started_reply(started, "A start reported another action")
            }
            Command::Recover {
                cell,
                attempt_id,
                carrier,
                handling_steps,
                predecessor,
            } => {
                let cell = self.settled(&cell)?;
                ensure!(
                    cell.seal()?.digest == predecessor,
                    "Recovery names another checkpoint"
                );
                started_reply(
                    cell.recover(&attempt_id, &carrier, handling_steps)?,
                    "Recovery reported another action",
                )
            }
            Command::Advance {
                cell,
                steps,
                stop_at_hold,
            } => {
                let cell = self.settled(&cell)?;
                let mut segments = Vec::new();
                let (stop, outcome, recording) =
                    match cell.bounded(steps, stop_at_hold, &mut segments)? {
                        Bounded::Idle { recording } => (Stopped::Idle, None, Some(recording)),
                        Bounded::Allowance => (Stopped::Allowance, None, None),
                        Bounded::Event => (Stopped::Event, None, None),
                        Bounded::Terminal { outcome, .. } => {
                            (Stopped::Terminal, Some(outcome), None)
                        }
                    };
                ensure!(segments.len() <= 1, "One advance ends one segment");
                Ok(Reply::Advanced {
                    stop,
                    segment: segments.pop(),
                    recording,
                    outcome,
                    hold: cell.hold(),
                    checkpoint: reference(cell)?,
                })
            }
            Command::Export { cell } => {
                let cell = self.settled(&cell)?;
                let (checkpoint, byte_length) = cell.sealed()?;
                Ok(Reply::Exported {
                    content: String::from_utf8(checkpoint.content()?)?,
                    checkpoint: CheckpointRef {
                        digest: checkpoint.digest,
                        byte_length,
                        step: checkpoint.steps,
                    },
                    sequence: cell.in_progress().map_or(0, |operation| operation.sequence),
                })
            }
            Command::Observe { cell } => Ok(Reply::Observed {
                observation: self
                    .cells
                    .get(&cell)
                    .context("Unknown cell")?
                    .cell
                    .observe(),
            }),
            Command::Dispose { cell } => {
                self.cells.remove(&cell).context("Unknown cell")?;
                Ok(Reply::Disposed)
            }
        }
    }
}
