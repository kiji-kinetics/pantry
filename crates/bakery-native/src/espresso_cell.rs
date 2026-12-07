//! Persistent espresso world for the production host. All physical behavior stays
//! in the appliance controller. This fixture starts preheated and uses guided cups.
use crate::{
    appliance_descriptors::EspressoDescriptor,
    appliance_espresso::{CupPosition, Group, Model, Power},
    appliance_run::{Action, Checkpoint, Controller, Initial, Lab},
    appliances::{Batch, Contents, Grinder, Name, Program},
    artifact::{ExecutionIdentity, digest},
    assets::Assets,
    host::{CheckpointRef, Executing, Stopped},
    station_grinder::{self, Station},
    station_reply::{self, Digested, Header, StationHost, StationWorld, StepFault, reference},
};
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};

const TIMESTEP: f64 = 0.002;

fn default_group() -> Group {
    Group::Left
}
fn default_dose_g() -> f64 {
    18.0
}
fn default_shot_duration_s() -> f64 {
    18.0
}
fn default_coffee_c() -> f64 {
    93.0
}
fn default_steam_c() -> f64 {
    125.0
}
fn default_place_cup_s() -> f64 {
    5.0
}
fn default_remove_cup_s() -> f64 {
    5.0
}
fn default_grind_duration_s() -> f64 {
    4.5
}
fn default_flow_rate_g_s() -> f64 {
    2.0
}

/// Externalized espresso cycle parameters (Plan 107 Track B Phase 3, F36).
/// `Default` matches the v6 hard-coded extraction cycle bit-for-bit.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EspressoRecipeParams {
    #[serde(default = "default_group")]
    pub group: Group,
    #[serde(default = "default_dose_g")]
    pub dose_g: f64,
    #[serde(default = "default_shot_duration_s")]
    pub shot_duration_s: f64,
    #[serde(default = "default_coffee_c")]
    pub coffee_c: f64,
    #[serde(default = "default_steam_c")]
    pub steam_c: f64,
    #[serde(default = "default_place_cup_s")]
    pub place_cup_s: f64,
    #[serde(default = "default_remove_cup_s")]
    pub remove_cup_s: f64,
    #[serde(default = "default_grind_duration_s")]
    pub grind_duration_s: f64,
    #[serde(default = "default_flow_rate_g_s")]
    pub flow_rate_g_s: f64,
}

impl Default for EspressoRecipeParams {
    fn default() -> Self {
        Self {
            group: default_group(),
            dose_g: default_dose_g(),
            shot_duration_s: default_shot_duration_s(),
            coffee_c: default_coffee_c(),
            steam_c: default_steam_c(),
            place_cup_s: default_place_cup_s(),
            remove_cup_s: default_remove_cup_s(),
            grind_duration_s: default_grind_duration_s(),
            flow_rate_g_s: default_flow_rate_g_s(),
        }
    }
}

impl EspressoRecipeParams {
    pub fn validate(&self, spec: &EspressoDescriptor, has_grinder: bool) -> Result<()> {
        spec.require_group(self.group)?;
        spec.require_outlet(self.group.outlet())?;
        ensure!(
            self.dose_g.is_finite()
                && (7.0..=25.0).contains(&self.dose_g)
                && self.shot_duration_s.is_finite()
                && (1.0..=60.0).contains(&self.shot_duration_s)
                && self.coffee_c.is_finite()
                && (85.0..=96.0).contains(&self.coffee_c)
                && self.steam_c.is_finite()
                && (110.0..=130.0).contains(&self.steam_c)
                && self.place_cup_s.is_finite()
                && (4.7..=30.0).contains(&self.place_cup_s)
                && self.remove_cup_s.is_finite()
                && (4.7..=30.0).contains(&self.remove_cup_s)
                && self.grind_duration_s.is_finite()
                && (1.0..=25.0).contains(&self.grind_duration_s)
                && self.flow_rate_g_s.is_finite()
                && (0.5..=5.0).contains(&self.flow_rate_g_s)
                && self.shot_duration_s * self.flow_rate_g_s <= 120.0,
            "Espresso recipe parameters out of physical bounds"
        );
        if has_grinder {
            ensure!(
                self.grind_duration_s <= self.place_cup_s - 0.5 + 1e-9,
                "Grind duration must finish at least 0.5 s before cup placement completes"
            );
        }
        Ok(())
    }

    fn phase_steps(&self, phase: Phase) -> usize {
        let seconds = match phase {
            Phase::PlaceCup => self.place_cup_s,
            Phase::Brew => self.shot_duration_s,
            Phase::RemoveCup => self.remove_cup_s,
        };
        (seconds / TIMESTEP).round() as usize
    }

    fn phase_offset(&self, phase: Phase) -> usize {
        match phase {
            Phase::PlaceCup => 0,
            Phase::Brew => self.phase_steps(Phase::PlaceCup),
            Phase::RemoveCup => self.phase_steps(Phase::PlaceCup) + self.phase_steps(Phase::Brew),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum Fixture {
    #[serde(rename = "persistent-espresso/1")]
    Espresso,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Definition {
    pub schema_version: u8,
    pub fixture: Fixture,
    pub appliance: Model,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grinder: Option<Grinder>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grinder_model_hash: Option<String>,
    pub cell_id: String,
    pub run_id: String,
    pub model_hash: String,
    pub visual_hash: String,
    pub execution: ExecutionIdentity,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recipe: Option<EspressoRecipeParams>,
}
impl Definition {
    pub fn new(assets: &Assets, cell_id: String, run_id: String, appliance: Model) -> Result<Self> {
        Self::with_params(assets, cell_id, run_id, appliance, None, None)
    }
    pub fn with_grinder(
        assets: &Assets,
        cell_id: String,
        run_id: String,
        appliance: Model,
        grinder: Option<Grinder>,
    ) -> Result<Self> {
        Self::with_params(assets, cell_id, run_id, appliance, grinder, None)
    }
    pub fn with_params(
        assets: &Assets,
        cell_id: String,
        run_id: String,
        appliance: Model,
        grinder: Option<Grinder>,
        recipe: Option<EspressoRecipeParams>,
    ) -> Result<Self> {
        let (descriptor, espresso_desc) =
            assets.appliances().resolve_espresso(appliance.as_str())?;
        ensure!(
            espresso_desc.has_guided_cups,
            "Persistent espresso cells use a guided-cup espresso machine"
        );
        let canonical_appliance = Model::from_descriptor(espresso_desc);
        let lab = Lab::open(
            assets,
            Initial::Fresh {
                appliance: Name::parse(&descriptor.name)?,
                contents: Contents::Empty,
            },
        )?;
        ensure!(
            (lab.timestep() - TIMESTEP).abs() < 1e-12,
            "The production espresso model requires a 2 ms timestep"
        );
        let resolved_grinder = station_reply::grinder_model_hash(assets, grinder.as_ref())?;
        let (canonical_grinder, grinder_model_hash) = match resolved_grinder {
            Some((name, hash)) => (Some(name), Some(hash)),
            None => (None, None),
        };
        let value = Self {
            schema_version: 1,
            fixture: Fixture::Espresso,
            appliance: canonical_appliance,
            grinder: canonical_grinder,
            grinder_model_hash,
            cell_id,
            run_id,
            model_hash: lab.snapshot().model_hash,
            visual_hash: visual_hash(assets, &descriptor.name)?,
            execution: ExecutionIdentity::current(),
            recipe,
        };
        value.validate(assets)?;
        Ok(value)
    }
    pub fn recipe(&self) -> EspressoRecipeParams {
        self.recipe.clone().unwrap_or_default()
    }
    fn validate(&self, assets: &Assets) -> Result<()> {
        ensure!(
            self.schema_version == 1 && self.execution == ExecutionIdentity::current(),
            "Espresso definition belongs to another build"
        );
        let (_, espresso_desc) = assets
            .appliances()
            .resolve_espresso(self.appliance.as_str())?;
        ensure!(
            espresso_desc.has_guided_cups,
            "Persistent espresso cells use a guided-cup espresso machine"
        );
        ensure!(
            self.grinder.is_some() == self.grinder_model_hash.is_some(),
            "Espresso grinder definition requires a matching model hash"
        );
        if let Some(grinder) = &self.grinder {
            assets.appliances().resolve_grinder(grinder.as_str())?;
        }
        self.recipe()
            .validate(espresso_desc, self.grinder.is_some())?;
        crate::station_reply::validate_station_ids(&self.cell_id, &self.run_id, "espresso")?;
        Ok(())
    }
}
#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Phase {
    PlaceCup,
    Brew,
    RemoveCup,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Operation {
    Idle,
    Running {
        attempt_id: String,
        elapsed: usize,
        sequence: usize,
        phase: Phase,
        phase_steps: usize,
    },
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Saved {
    schema_version: u8,
    definition: Definition,
    steps: usize,
    operation: Operation,
    appliance: Checkpoint,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    grinder: Option<Checkpoint>,
}
pub type Opening = station_reply::Opening<Definition>;
#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Task {
    EspressoCycle,
}
pub type Command = station_reply::Command<Definition, Task>;
/// One solver step of the espresso world: the appliance and its grinder.
#[derive(Serialize)]
pub struct Sample {
    step: usize,
    appliance: crate::appliance_run::Sample,
    #[serde(skip_serializing_if = "Option::is_none")]
    grinder: Option<crate::appliance_run::Sample>,
}

/// An idle interval: its two endpoint samples.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recording {
    #[serde(flatten)]
    header: Header,
    start_step: usize,
    end_step: usize,
    samples: Vec<Sample>,
}

/// An operation interval: every sample. Espresso segments record no events.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    #[serde(flatten)]
    recording: Recording,
    attempt_id: String,
    sequence: usize,
    events: [(); 0],
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Outcome {
    Completed,
    Failed {
        reason: Failure,
        disposition: &'static str,
    },
}

/// Why an espresso operation failed.
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Failure {
    /// The station could not complete a step, such as a grinder dose that
    /// did not finish. Where the cup is, is unknown.
    ExecutionError,
}

pub type Reply =
    station_reply::Reply<Digested<Segment>, Recording, Outcome, crate::appliance_run::Sample>;

const PLAN: &[&str] = &["place-cup", "espresso", "remove-cup"];

pub struct World {
    definition: Definition,
    lab: Lab,
    grinder: Option<Lab>,
    steps: usize,
    operation: Operation,
    predecessor: String,
}
impl World {
    fn saved(&self) -> Saved {
        Saved {
            schema_version: 1,
            definition: self.definition.clone(),
            steps: self.steps,
            operation: self.operation.clone(),
            appliance: self.lab.snapshot(),
            grinder: self.grinder.as_ref().map(Lab::snapshot),
        }
    }
    fn seal(&self) -> Result<(String, CheckpointRef)> {
        let content = crate::checkpoint::write(
            crate::checkpoint::Kind::EspressoCellCheckpoint,
            &self.saved(),
        )?;
        let checkpoint = reference(&content, self.steps);
        Ok((content, checkpoint))
    }
    fn sample(&self, step: usize) -> Result<Sample> {
        Ok(Sample {
            step,
            appliance: self.lab.sample()?,
            grinder: self.grinder.as_ref().map(Lab::sample).transpose()?,
        })
    }
    /// One solver step of the machine and the grinder.
    fn machine_step(&mut self) -> Result<()> {
        self.lab.step()?;
        if let Some(grinder) = &mut self.grinder {
            station_grinder::step_station_tick(grinder)?;
        }
        self.steps += 1;
        Ok(())
    }

    /// One step of the cell and of its operation, if one runs. Returns
    /// whether the operation completed at this step.
    fn step(&mut self) -> Result<bool> {
        let recipe = self.definition.recipe();
        let outlet = recipe.group.outlet();
        let place_steps = recipe.phase_steps(Phase::PlaceCup);
        let brew_steps = recipe.phase_steps(Phase::Brew);
        let remove_steps = recipe.phase_steps(Phase::RemoveCup);
        let purge_start = place_steps.saturating_sub(200);
        let purge_end = place_steps.saturating_sub(50);
        let mut completed = false;
        self.machine_step()?;
        if let Operation::Running {
            elapsed,
            phase,
            phase_steps,
            ..
        } = &mut self.operation
        {
            *elapsed += 1;
            *phase_steps += 1;
            match phase {
                Phase::PlaceCup if *phase_steps == purge_start => {
                    if let Some(grinder) = &mut self.grinder {
                        grinder.command(&Action::Purge { active: true })?;
                    }
                }
                Phase::PlaceCup if *phase_steps == purge_end => {
                    if let Some(grinder) = &mut self.grinder {
                        grinder.command(&Action::Purge { active: false })?;
                    }
                }
                Phase::PlaceCup if *phase_steps == place_steps => {
                    if let Some(grinder) = &mut self.grinder {
                        station_grinder::finish_dose(grinder, Station::Espresso)?;
                    }
                    self.lab.command(&Action::Start {
                        program: Program::EspressoShot {
                            group: recipe.group,
                            duration_s: recipe.shot_duration_s,
                            flow_rate_g_s: self.definition.recipe.as_ref().map(|r| r.flow_rate_g_s),
                        },
                    })?;
                    *phase = Phase::Brew;
                    *phase_steps = 0;
                }
                Phase::Brew if *phase_steps == brew_steps => {
                    self.lab.command(&Action::MoveCup {
                        outlet,
                        position: CupPosition::Removed,
                    })?;
                    *phase = Phase::RemoveCup;
                    *phase_steps = 0;
                }
                Phase::RemoveCup if *phase_steps == remove_steps => {
                    completed = true;
                }
                _ => {}
            }
        }
        if completed {
            let snapshot = self.lab.snapshot();
            let Controller::Espresso { espresso } = snapshot.controller else {
                bail!("Missing espresso state")
            };
            let expected_mass_g = recipe.shot_duration_s * recipe.flow_rate_g_s;
            ensure!(
                espresso.complete()
                    && (espresso.cups[outlet.index()].mass_g - expected_mass_g).abs() < 1e-4
                    && espresso.cups[outlet.index()].travel_m >= 0.179,
                "Espresso output is not ready for service"
            );
            self.lab.command(&Action::ServeCup { outlet })?;
            self.lab.command(&Action::RemoveContents)?;
        }
        Ok(completed)
    }

    fn advance(&mut self, allowance: usize, fault: Option<usize>) -> Result<Reply> {
        ensure!((1..=32).contains(&allowance), "Use 1–32 espresso steps");
        let before = self.predecessor.clone();
        let (attempt, sequence, start) = station_reply::advance_start(self.executing(), self.steps);
        let mut samples = vec![self.sample(start)?];
        let first_step = self.steps;
        let mut outcome = None;
        for index in 0..allowance {
            if attempt.is_some() && fault == Some(index) {
                // The step that the operation could not complete: the
                // machine and the grinder run one step with no change of
                // phase, and the operation ends.
                self.machine_step()?;
                if let Operation::Running { elapsed, .. } = &mut self.operation {
                    *elapsed += 1;
                }
                outcome = Some(Outcome::Failed {
                    reason: Failure::ExecutionError,
                    disposition: "unknown",
                });
            } else if attempt.is_some() {
                if self.step().map_err(StepFault::at(index))? {
                    outcome = Some(Outcome::Completed);
                }
            } else {
                self.step()?;
            }
            // Idle periods retain their endpoints. Physics still advances every
            // timestep; active cup and extraction motion retains every sample.
            if attempt.is_some() || index + 1 == allowance {
                samples.push(self.sample(start + index + 1)?);
            }
            if outcome.is_some() {
                break;
            }
        }
        let end = start + self.steps - first_step;
        if outcome.is_some() {
            self.operation = Operation::Idle;
        } else if let Operation::Running { sequence, .. } = &mut self.operation {
            *sequence += 1;
        }
        let (_, checkpoint) = self.seal()?;
        self.predecessor = checkpoint.digest.clone();
        let recording = Recording {
            header: Header::new(
                "espresso-physics-recording",
                &self.definition.cell_id,
                &self.definition.run_id,
                &self.definition.model_hash,
                before,
                checkpoint.digest.clone(),
            ),
            start_step: start,
            end_step: end,
            samples,
        };
        Ok(match attempt {
            Some(attempt_id) => Reply::Advanced {
                stop: if outcome.is_some() {
                    Stopped::Terminal
                } else {
                    Stopped::Allowance
                },
                segment: Digested::new(Segment {
                    recording,
                    attempt_id,
                    sequence,
                    events: [],
                })?,
                checkpoint,
                outcome,
                hold: (),
            },
            None => Reply::Rested {
                stop: Stopped::Idle,
                recording,
                checkpoint,
                hold: (),
            },
        })
    }
}

pub type Host = StationHost<World>;

impl StationWorld for World {
    type Definition = Definition;
    type Task = Task;
    type Segment = Digested<Segment>;
    type Recording = Recording;
    type Outcome = Outcome;
    type Sample = crate::appliance_run::Sample;

    const LABEL: &'static str = "espresso";

    fn create(assets: &Assets, cell: &str, definition: Definition) -> Result<Self> {
        definition.validate(assets)?;
        ensure!(
            definition.cell_id == cell,
            "Espresso definition names another cell"
        );
        let (descriptor, _) = assets
            .appliances()
            .resolve_espresso(definition.appliance.as_str())?;
        ensure!(
            definition.visual_hash == visual_hash(assets, &descriptor.name)?,
            "Espresso visual differs"
        );
        let recipe = definition.recipe();
        let outlet = recipe.group.outlet();
        let mut lab = Lab::open(
            assets,
            Initial::Fresh {
                appliance: Name::parse(&descriptor.name)?,
                contents: Contents::Empty,
            },
        )?;
        let mut baseline = lab.snapshot();
        ensure!(
            baseline.model_hash == definition.model_hash,
            "Espresso model differs"
        );
        let Controller::Espresso { espresso } = &mut baseline.controller else {
            bail!("Expected espresso controller")
        };
        // Declared service baseline, not evidence of a measured warm-up.
        espresso.coffee_c = recipe.coffee_c;
        espresso.steam_c = recipe.steam_c;
        espresso.power = Power::On {
            coffee_c: recipe.coffee_c,
            steam_c: recipe.steam_c,
        };
        lab = Lab::open(
            assets,
            Initial::Continue {
                checkpoint: Box::new(baseline),
            },
        )?;
        lab.command(&Action::Start {
            program: Program::EspressoWarmup {
                coffee_c: recipe.coffee_c,
                steam_c: recipe.steam_c,
            },
        })?;
        lab.command(&Action::MoveCup {
            outlet,
            position: CupPosition::Removed,
        })?;
        for _ in 0..2500 {
            lab.step()?;
        }
        let grinder = station_grinder::open(
            assets,
            Station::Espresso,
            definition.grinder.as_ref(),
            definition.grinder_model_hash.as_deref(),
        )?;
        Ok(World {
            definition,
            lab,
            grinder,
            steps: 0,
            operation: Operation::Idle,
            predecessor: String::new(),
        })
    }

    fn restore(
        assets: &Assets,
        cell: &str,
        content: &str,
        expected: &str,
        sequence: usize,
    ) -> Result<Self> {
        ensure!(
            content.len() <= 16 * 1024 * 1024 && digest(content.as_bytes()) == expected,
            "Espresso checkpoint digest differs"
        );
        let saved: Saved = crate::checkpoint::read(
            crate::checkpoint::Kind::EspressoCellCheckpoint,
            content.as_bytes(),
        )?;
        saved.definition.validate(assets)?;
        ensure!(
            saved.definition.cell_id == cell,
            "Espresso definition names another cell"
        );
        let (descriptor, _) = assets
            .appliances()
            .resolve_espresso(saved.definition.appliance.as_str())?;
        ensure!(
            saved.definition.visual_hash == visual_hash(assets, &descriptor.name)?,
            "Saved espresso visual differs"
        );
        ensure!(
            saved.schema_version == 1
                && saved.appliance.model_hash == saved.definition.model_hash
                && saved.appliance.appliance.as_str() == descriptor.name
                && saved.grinder.is_some() == saved.definition.grinder.is_some(),
            "Invalid espresso checkpoint"
        );
        let recipe = saved.definition.recipe();
        if let Operation::Running {
            sequence: current,
            elapsed,
            phase_steps,
            phase,
            ..
        } = &saved.operation
        {
            let (offset, limit) = (recipe.phase_offset(*phase), recipe.phase_steps(*phase));
            ensure!(
                *current == sequence
                    && *current <= *elapsed
                    && *elapsed == offset + *phase_steps
                    && *phase_steps < limit
                    && saved.steps >= *elapsed,
                "Invalid espresso operation checkpoint"
            );
        } else {
            ensure!(sequence == 0, "Idle espresso checkpoint has no sequence");
        }
        let grinder = station_grinder::restore(
            assets,
            Station::Espresso,
            saved.definition.grinder.as_ref(),
            saved.definition.grinder_model_hash.as_deref(),
            saved.grinder,
        )?;
        Ok(World {
            definition: saved.definition,
            lab: Lab::open(
                assets,
                Initial::Continue {
                    checkpoint: Box::new(saved.appliance),
                },
            )?,
            grinder,
            steps: saved.steps,
            operation: saved.operation,
            predecessor: expected.to_owned(),
        })
    }

    fn seal_checkpoint(&self) -> Result<(String, CheckpointRef)> {
        self.seal()
    }

    fn set_predecessor(&mut self, digest: String) {
        self.predecessor = digest;
    }

    fn executing(&self) -> Option<Executing> {
        match &self.operation {
            Operation::Idle => None,
            Operation::Running {
                attempt_id,
                elapsed,
                sequence,
                ..
            } => Some(Executing {
                attempt_id: attempt_id.clone(),
                step: *elapsed,
                sequence: *sequence,
            }),
        }
    }

    fn start(&mut self, assets: &Assets, attempt_id: &str, task: Task) -> Result<Vec<String>> {
        let Task::EspressoCycle = task;
        ensure!(
            matches!(self.operation, Operation::Idle),
            "Espresso cell is busy"
        );
        ensure!(
            !attempt_id.is_empty() && attempt_id.len() <= 128,
            "Invalid espresso attempt"
        );
        let recipe = self.definition.recipe();
        let before = self.lab.snapshot();
        let before_grinder = self.grinder.as_ref().map(Lab::snapshot);
        if let Err(error) = prepare_cycle(&mut self.lab, self.grinder.as_mut(), attempt_id, &recipe)
        {
            self.lab = Lab::open(
                assets,
                Initial::Continue {
                    checkpoint: Box::new(before),
                },
            )?;
            self.grinder = match before_grinder {
                Some(checkpoint) => Some(Lab::open(
                    assets,
                    Initial::Continue {
                        checkpoint: Box::new(checkpoint),
                    },
                )?),
                None => None,
            };
            return Err(error);
        }
        self.operation = Operation::Running {
            attempt_id: attempt_id.to_owned(),
            elapsed: 0,
            sequence: 0,
            phase: Phase::PlaceCup,
            phase_steps: 0,
        };
        Ok(PLAN.iter().map(|s| (*s).to_owned()).collect())
    }

    fn advance(&mut self, assets: &Assets, steps: usize, fault: Option<usize>) -> Result<Reply> {
        let before = self.saved();
        let predecessor = self.predecessor.clone();
        match World::advance(self, steps, fault) {
            Ok(reply) => Ok(reply),
            Err(error) => {
                self.lab = Lab::open(
                    assets,
                    Initial::Continue {
                        checkpoint: Box::new(before.appliance),
                    },
                )?;
                self.grinder = match before.grinder {
                    Some(checkpoint) => Some(Lab::open(
                        assets,
                        Initial::Continue {
                            checkpoint: Box::new(checkpoint),
                        },
                    )?),
                    None => None,
                };
                self.steps = before.steps;
                self.operation = before.operation;
                self.predecessor = predecessor;
                Err(error)
            }
        }
    }

    fn observe(
        &self,
    ) -> Result<(
        String,
        crate::appliance_run::Sample,
        Option<crate::appliance_run::Sample>,
    )> {
        Ok((
            self.definition.model_hash.clone(),
            self.lab.sample()?,
            self.grinder.as_ref().map(Lab::sample).transpose()?,
        ))
    }
}

fn prepare_cycle(
    lab: &mut Lab,
    grinder: Option<&mut Lab>,
    attempt_id: &str,
    recipe: &EspressoRecipeParams,
) -> Result<()> {
    if let Some(grinder) = grinder {
        grinder.command(&Action::RemoveContents)?;
        grinder.command(&Action::Reset)?;
        grinder.command(&Action::SetContents {
            contents: Contents::Loaded {
                batch: Batch::coffee_dose(format!("{attempt_id}-beans"), recipe.dose_g, 0.2),
            },
        })?;
        grinder.command(&Action::Start {
            program: Program::Grind {
                duration_s: recipe.grind_duration_s,
            },
        })?;
    }
    lab.command(&Action::RemoveContents)?;
    lab.command(&Action::SetContents {
        contents: Contents::Loaded {
            batch: Batch::espresso_dose_grams(attempt_id.to_owned(), recipe.dose_g),
        },
    })?;

    lab.command(&Action::MoveCup {
        outlet: recipe.group.outlet(),
        position: CupPosition::Placed,
    })?;
    Ok(())
}

fn visual_hash(assets: &Assets, appliance_name: &str) -> Result<String> {
    let key = format!("assets/bakery-mujoco/{appliance_name}/{appliance_name}.glb");
    assets
        .manifest_file(&key)
        .map(str::to_owned)
        .context("Espresso visual identity is missing")
}
