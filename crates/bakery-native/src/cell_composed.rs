//! What a composed workcell (`persistent-composed/1`; Plan 107 Phase 5,
//! D19, D21) adds to a persistent cell: several carrier slots at named
//! sites, an articulated door, and operations that start from intents.
//! The life cycle is the one of every robot cell (`cell.rs`).
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};

use crate::{
    artifact::{BakeryTask, Case, Layout, Outcome, Sample},
    assets::Assets,
    cell::{
        ActionResult, CarrierLocation, Cell, CellDefinition, CellFixture, Posture, Servo, Slot,
    },
    compose::{self, LayoutKind, WorkcellLayout},
    intent::{self, Intent, Site, Work},
    native::{Engine, PARKED_TRAY, TRAY_QUAT},
    packs::{Manifest, PackKind, RobotParameters},
    transfer::Start,
};

/// The carrier slots and the door of a composed workcell, as its
/// checkpoint holds them.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ComposedCheckpoint {
    /// Each carrier slot, in slot order.
    pub slots: Vec<Slot>,
    /// The slot that the last boundary change or operation handled.
    pub active: usize,
    /// The angle that the door servo holds, in radians.
    pub door_target: Option<f64>,
}

/// One carrier slot of a composed workcell, as an observation reads it.
#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CarrierObservation {
    pub slot: Slot,
    pub pose: [f64; 7],
    pub speed: [f64; 6],
    /// Geometry in contact with the carrier body.
    pub contacts: Vec<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DoorObservation {
    pub angle_rad: f64,
    pub speed_radps: f64,
    pub target_rad: f64,
}

impl ComposedCheckpoint {
    /// Writes the collision state of each slot and the door target into a
    /// new engine, before its integration state. Gives the slots.
    pub(crate) fn apply(&self, engine: &mut Engine, handled: &Slot) -> Result<Vec<Slot>> {
        ensure!(
            self.slots.len() == engine.carrier_count()
                && (self.active < self.slots.len() || (self.slots.is_empty() && self.active == 0)),
            "The checkpoint has other carrier slots than its workcell"
        );
        ensure!(
            self.slots
                .get(self.active)
                .is_none_or(|slot| slot == handled)
                && (!self.slots.is_empty() || *handled == Slot::Inactive { generation: 0 }),
            "The handled slot differs from the slots of the checkpoint"
        );
        for (index, slot) in self.slots.iter().enumerate() {
            engine.select_carrier(index)?;
            match slot {
                // The integration state gives the carrier's pose.
                Slot::Active { .. } => engine.place_tray(&PARKED_TRAY),
                Slot::Inactive { .. } => engine.park_tray(),
            }
        }
        if !self.slots.is_empty() {
            engine.select_carrier(self.active)?;
        }
        match (self.door_target, engine.door_target()) {
            (Some(target), Some(_)) => {
                ensure!(
                    target.is_finite() && (-0.01..=2.).contains(&target),
                    "Invalid door servo target"
                );
                engine.set_door_target(target);
            }
            (None, None) => {}
            _ => bail!("The checkpoint's door differs from its workcell"),
        }
        Ok(self.slots.clone())
    }
}

/// Whether a carrier slot agrees with its carrier body: parked when it is
/// empty, and at its site when the cell is settled.
pub(crate) fn check_slot(engine: &Engine, index: usize, slot: &Slot, settled: bool) -> Result<()> {
    let (pose, _) = engine.carrier(index);
    ensure!(
        (pose == PARKED_TRAY) == matches!(slot, Slot::Inactive { .. }),
        "Carrier slot differs from the carrier body's state"
    );
    if let (true, Slot::Active { location, .. }) = (settled, slot) {
        let position = crate::native::Point::from_column_slice(&pose[..3]);
        ensure!(
            (position - location.point(engine)?).norm() < 0.01,
            "Carrier location differs from its physical position"
        );
    }
    Ok(())
}

fn at_site(slot: &Slot, wanted: Site) -> bool {
    matches!(slot, Slot::Active { location: CarrierLocation::Site(site), .. } if *site == wanted)
}

impl CellDefinition {
    pub(crate) fn validate_composed(
        &self,
        assets: &Assets,
        workcell: &WorkcellLayout,
    ) -> Result<()> {
        ensure!(
            self.fixture == CellFixture::Composed
                && workcell.kind == LayoutKind::Transfer
                && self.layout == Layout::Fixed
                && self.oven_shelf.is_none()
                && self.case == Case::Nominal,
            "A composed workcell has a transfer layout and no baked parameter"
        );
        ensure!(
            self.model_hash == compose::layout_hash(workcell)?,
            "Cell layout and model differ"
        );
        let robot: RobotParameters = Manifest::pinned()?
            .resolve(&workcell.robot.pack, PackKind::Robot)?
            .parameters()?;
        ensure!(
            robot.slug == self.robot,
            "The cell's robot differs from the robot pack of its layout"
        );
        assets.robot_spec(&self.robot)?;
        self.request("cell", BakeryTask::Rack)
            .validate(&self.model_hash)
    }
}

impl Cell {
    pub(crate) fn open_composed(
        assets: &Assets,
        definition: &CellDefinition,
        workcell: &WorkcellLayout,
    ) -> Result<Engine> {
        Engine::open_composed(
            assets,
            workcell,
            definition.ingredients,
            definition.clamp_force_n,
            definition.timestep,
        )
    }

    /// Creates an empty composed workcell: the arm at its ready pose before
    /// the table, each carrier slot parked, and the door at its start angle.
    pub(crate) fn create_composed(
        assets: &Assets,
        definition: CellDefinition,
        workcell: &WorkcellLayout,
    ) -> Result<Result<Self, (Outcome, Sample)>> {
        let mut engine = Self::open_composed(assets, &definition, workcell)?;
        let (angles, target) = match intent::ready_pose(&mut engine, workcell)? {
            Ok(pose) => pose,
            Err(outcome) => return Ok(Err((outcome, engine.sample(0)))),
        };
        engine.set_start(&angles);
        let jaw = engine.open_jaw_m();
        let slots = vec![Slot::Inactive { generation: 0 }; engine.carrier_count()];
        Ok(Ok(Self::ready(
            definition,
            engine,
            Servo {
                angles,
                target,
                posture: Posture::Ready,
                jaw,
            },
            slots,
        )))
    }

    /// Each carrier slot of a composed workcell, in slot order.
    pub fn slots(&self) -> Vec<Slot> {
        let mut slots = self.slots.clone();
        if let Some(handled) = slots.get_mut(self.engine.active_carrier()) {
            *handled = self.slot.clone();
        }
        slots
    }

    pub(crate) fn composed_checkpoint(&self) -> Option<ComposedCheckpoint> {
        self.definition.workcell.as_ref()?;
        Some(ComposedCheckpoint {
            slots: self.slots(),
            active: self.engine.active_carrier(),
            door_target: self.engine.door_target(),
        })
    }

    pub(crate) fn observe_carriers(&self) -> Vec<CarrierObservation> {
        if self.definition.workcell.is_none() {
            return Vec::new();
        }
        self.slots()
            .into_iter()
            .enumerate()
            .map(|(index, slot)| {
                let (pose, speed) = self.engine.carrier(index);
                CarrierObservation {
                    slot,
                    pose,
                    speed,
                    contacts: self.engine.carrier_contacts(index),
                }
            })
            .collect()
    }

    pub(crate) fn observe_door(&self) -> Option<DoorObservation> {
        let (angle_rad, speed_radps) = self.engine.door()?;
        Some(DoorObservation {
            angle_rad,
            speed_radps,
            target_rad: self.engine.door_target()?,
        })
    }

    /// Makes slot `index` the slot that the cell handles.
    fn activate(&mut self, index: usize) -> Result<()> {
        if self.slots.is_empty() {
            return Ok(());
        }
        self.changed();
        let handled = self.engine.active_carrier();
        self.slots[handled] = self.slot.clone();
        self.engine.select_carrier(index)?;
        self.slot = self.slots[index].clone();
        Ok(())
    }

    /// Chooses the slot and the pose of an admission. A baked cell has one
    /// slot and admits at its source table (`None`). A composed workcell
    /// admits at a named site that a person reaches, into its first empty
    /// slot, which it then handles.
    pub(crate) fn admission(
        &mut self,
        carrier: &str,
        site: Option<Site>,
    ) -> Result<Option<(Site, [f64; 7])>> {
        let Some(workcell) = &self.definition.workcell else {
            ensure!(site.is_none(), "Only a composed workcell admits at a site");
            return Ok(None);
        };
        let site = site.unwrap_or(Site::Table);
        ensure!(
            Site::all(workcell).contains(&site) && site.admits(),
            "A carrier is admitted at the table or at the rack of the workcell"
        );
        let slots = self.slots();
        ensure!(
            !slots
                .iter()
                .any(|slot| matches!(slot, Slot::Active { carrier: held, .. } if held == carrier)),
            "The workcell already holds this carrier"
        );
        ensure!(
            !slots.iter().any(|slot| at_site(slot, site)),
            "The site holds a carrier"
        );
        let index = slots
            .iter()
            .position(|slot| matches!(slot, Slot::Inactive { .. }))
            .context("Each carrier slot of the workcell is occupied")?;
        self.activate(index)?;
        let at = intent::site_point(&self.engine, site)?;
        Ok(Some((
            site,
            [
                at.x,
                at.y,
                at.z,
                TRAY_QUAT[0],
                TRAY_QUAT[1],
                TRAY_QUAT[2],
                TRAY_QUAT[3],
            ],
        )))
    }

    /// Makes the slot that holds `carrier` the handled slot of a composed
    /// workcell. Gives the slot that was handled before.
    pub(crate) fn handle_carrier(&mut self, carrier: &str) -> Result<Option<usize>> {
        if self.definition.workcell.is_none() {
            return Ok(None);
        }
        let index = self
            .slots()
            .iter()
            .position(|slot| matches!(slot, Slot::Active { carrier: held, .. } if held == carrier))
            .context("The workcell holds no such carrier")?;
        let previous = self.engine.active_carrier();
        self.activate(index)?;
        Ok(Some(previous))
    }

    /// Handles the earlier slot again when an operation did not start, so
    /// that a refused start leaves the cell as it was.
    pub(crate) fn started_or_restored(
        &mut self,
        previous: Option<usize>,
        started: Result<ActionResult>,
    ) -> Result<ActionResult> {
        if let (Some(previous), false) = (
            previous,
            matches!(started, Ok(ActionResult::Started { .. })),
        ) {
            self.activate(previous)?;
        }
        started
    }

    /// Whether an operation's start moves no carrier: the door moves of a
    /// composed workcell.
    pub(crate) fn moves_no_carrier(start: &Start) -> bool {
        Self::placed_at(start) == Some(None)
    }

    /// The site at which the intents of a start place their carrier; an
    /// inner none for door moves alone, and none for a baked task.
    pub(crate) fn placed_at(start: &Start) -> Option<Option<Site>> {
        let Start::Intents { intents, .. } = start else {
            return None;
        };
        match intent::work(intents) {
            Ok(Work::Transfer { transfer, .. }) => Some(transfer.map(|(_, _, to)| to)),
            _ => Some(None),
        }
    }

    /// Plans the intents of one skill of the workcell from the arm's
    /// present pose and binds them to the carrier at their source site. A
    /// plan that fails leaves the cell unchanged.
    pub fn start_intents(
        &mut self,
        attempt_id: &str,
        intents: Vec<Intent>,
    ) -> Result<ActionResult> {
        self.idle()?;
        let workcell = self
            .definition
            .workcell
            .as_ref()
            .context("Only a composed workcell starts from intents")?;
        intent::validate(workcell, &intents)?;
        ensure!(
            intent::listed(workcell, &intents),
            "The intents are not the intents of a skill of this workcell"
        );
        let Work::Transfer { transfer, .. } = intent::work(&intents)? else {
            bail!("A transfer workcell does not pour a schedule");
        };
        let slots = self.slots();
        let (task, index) = match transfer {
            None => (BakeryTask::Rack, None),
            Some((from, carrier, to)) => {
                let index = slots
                    .iter()
                    .position(|slot| at_site(slot, from))
                    .with_context(|| format!("No carrier rests at {from}"))?;
                ensure!(
                    carrier.is_none_or(|wanted| {
                        matches!(&slots[index], Slot::Active { carrier: held, .. } if held == wanted)
                    }),
                    "Another carrier rests at {from}"
                );
                ensure!(
                    !slots.iter().any(|slot| at_site(slot, to)),
                    "The site {to} holds a carrier"
                );
                (intent::task_of(from, to), Some(index))
            }
        };
        let previous = self.engine.active_carrier();
        if let Some(index) = index {
            self.activate(index)?;
        }
        let tray = self.engine.sample(0).tray;
        let start = Start::Intents {
            angles: self.servo.angles,
            previous_target: self.servo.target,
            retreated: self.servo.posture == Posture::Retreated,
            tray: [tray[0], tray[1], tray[2]],
            intents,
        };
        let started = self.start_operation(attempt_id, task, start);
        self.started_or_restored(index.map(|_| previous), started)
    }
}
