//! The replies of the two station cells (espresso and pour-over), as typed
//! structures. The TypeScript contract is `station-replies.ts` in
//! `@satyr/production-simulation`.
//!
//! A station reply crosses the host with its object keys in sorted order,
//! as the earlier untyped replies did, and the digest of a recording is the
//! SHA-256 of that sorted JSON without its `digest` key. The host serializes
//! a reply with `sorted`.
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize, Serializer};
use std::collections::BTreeMap;

use crate::appliance_run::{Initial, Lab};
use crate::appliances::{Contents, Grinder, Name};
use crate::artifact::{ContactCapture, ContactObservation, ExecutionIdentity, digest};
use crate::assets::Assets;
use crate::cell::Slot;
use crate::host::{CheckpointRef, Executing, Stopped};
use crate::native::HasWorldCore;

/// Serializes `value` with every object's keys in sorted order.
pub fn sorted<T: Serialize, S: Serializer>(value: &T, serializer: S) -> Result<S::Ok, S::Error> {
    serde_json::to_value(value)
        .map_err(serde::ser::Error::custom)?
        .serialize(serializer)
}

/// A checkpoint reference of sealed station content.
pub fn reference(content: &str, step: usize) -> CheckpointRef {
    CheckpointRef {
        digest: digest(content.as_bytes()),
        byte_length: content.len(),
        step,
    }
}

/// What every station recording names: its world, its build and the two
/// checkpoints it lies between.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Header {
    pub schema_version: u8,
    pub kind: &'static str,
    pub cell_id: String,
    pub run_id: String,
    pub model_hash: String,
    pub runner_sha256: String,
    pub runtime_sha256: String,
    pub predecessor: String,
    pub checkpoint: String,
}

impl Header {
    pub fn new(
        kind: &'static str,
        cell_id: &str,
        run_id: &str,
        model_hash: &str,
        predecessor: String,
        checkpoint: String,
    ) -> Self {
        let (ExecutionIdentity::Native {
            controller_hash,
            runtime_hash,
            ..
        }
        | ExecutionIdentity::Browser {
            controller_hash,
            runtime_hash,
            ..
        }) = ExecutionIdentity::current();
        Self {
            schema_version: 1,
            kind,
            cell_id: cell_id.to_owned(),
            run_id: run_id.to_owned(),
            model_hash: model_hash.to_owned(),
            runner_sha256: controller_hash,
            runtime_sha256: runtime_hash,
            predecessor,
            checkpoint,
        }
    }
}

/// An operation segment with its digest: the SHA-256 of the segment's
/// sorted JSON without the `digest` key.
#[derive(Serialize)]
pub struct Digested<T> {
    #[serde(flatten)]
    pub content: T,
    pub digest: String,
}

impl<T: Serialize> Digested<T> {
    pub fn new(content: T) -> Result<Self> {
        let digest = digest(serde_json::to_string(&serde_json::to_value(&content)?)?.as_bytes());
        Ok(Self { content, digest })
    }
}

/// The reply of a station cell to one command. `Segment` is an operation's
/// recording, `Recording` an idle one, `Outcome` an operation's end and
/// `Sample` an observation.
#[derive(Serialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum Reply<Segment, Recording, Outcome, Sample> {
    Opened {
        checkpoint: CheckpointRef,
        slot: Slot,
        operation: Option<Executing>,
    },
    Started {
        attempt_id: String,
        plan: Vec<String>,
    },
    /// An operation advanced. `outcome` is null until it ends.
    #[serde(rename = "advanced")]
    Advanced {
        stop: Stopped,
        segment: Segment,
        checkpoint: CheckpointRef,
        outcome: Option<Outcome>,
        /// A station offers no hold: always null.
        hold: (),
    },
    /// An idle station advanced.
    #[serde(rename = "advanced")]
    Rested {
        stop: Stopped,
        recording: Recording,
        checkpoint: CheckpointRef,
        hold: (),
    },
    Observed {
        model_hash: String,
        sample: Sample,
        #[serde(skip_serializing_if = "Option::is_none")]
        grinder_sample: Option<crate::appliance_run::Sample>,
    },
    Exported {
        content: String,
        checkpoint: CheckpointRef,
        sequence: usize,
    },
    Disposed,
}

/// The slot of a station: it admits no carrier.
pub fn no_carrier() -> Slot {
    Slot::Inactive { generation: 0 }
}

/// How a station cell is opened: freshly created from a definition or restored
/// from a sealed checkpoint.
#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Opening<D> {
    Create {
        definition: D,
    },
    Restore {
        content: String,
        digest: String,
        sequence: usize,
    },
}

/// The command protocol shared by persistent station cells.
#[derive(Deserialize)]
#[serde(
    tag = "op",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Command<D, T> {
    Open {
        cell: String,
        opening: Opening<D>,
    },
    Start {
        cell: String,
        attempt_id: String,
        task: T,
    },
    Advance {
        cell: String,
        steps: usize,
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

/// A controller event of a dense-recorded station segment.
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Event {
    Phase { step: usize, label: String },
    Failure { step: usize },
}

/// A step of an operation that its controller could not complete, such as a
/// grinder dose that did not finish or an actuator past its force range.
/// `index` counts the steps of the advance that failed. The station host
/// then runs that advance again and ends the operation at that step, as a
/// robot cell ends one with `execution-error`.
#[derive(Debug)]
pub struct StepFault {
    pub index: usize,
    pub message: String,
}

impl std::fmt::Display for StepFault {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "Step {} of the advance failed: {}",
            self.index + 1,
            self.message
        )
    }
}

impl std::error::Error for StepFault {}

impl StepFault {
    /// Marks the error of the operation's step at `index` of an advance.
    pub fn at(index: usize) -> impl FnOnce(anyhow::Error) -> anyhow::Error {
        move |error| {
            anyhow::Error::new(Self {
                index,
                message: format!("{error:#}"),
            })
        }
    }
}

/// The failure of a station whose controller could not complete a step.
pub trait ExecutionFailure {
    fn execution_error() -> Self;
}

/// Where an advance starts: the attempt that it records, its segment number
/// and its step, or the cell's own step when no operation runs.
pub fn advance_start(
    executing: Option<Executing>,
    cell_step: usize,
) -> (Option<String>, usize, usize) {
    match executing {
        None => (None, 0, cell_step),
        Some(operation) => (
            Some(operation.attempt_id),
            operation.sequence,
            operation.step,
        ),
    }
}

/// The motion of an idle dense-recorded interval.
#[derive(Serialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum IdleMotion<S> {
    Idle {
        start_step: usize,
        end_step: usize,
        sample_stride: usize,
        samples: Vec<S>,
        contacts: ContactCapture,
    },
}

/// An idle interval of a dense-recorded station.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IdleRecording<S> {
    #[serde(flatten)]
    pub header: Header,
    pub motion: IdleMotion<S>,
}

/// An operation interval of a dense-recorded station.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DenseSegment<S> {
    #[serde(flatten)]
    pub header: Header,
    pub attempt_id: String,
    pub sequence: usize,
    pub start_step: usize,
    pub end_step: usize,
    pub samples: Vec<S>,
    pub contacts: ContactCapture,
    pub events: Vec<Event>,
}

/// Metadata identifying the station recording header for one dense advance.
pub struct DenseIdentity<'a> {
    pub kind: &'static str,
    pub cell_id: &'a str,
    pub run_id: &'a str,
    pub model_hash: &'a str,
    pub predecessor: String,
}

/// Inputs that finish one dense-recorded station advance step into a typed reply.
pub struct DenseAdvance<'a, S, O> {
    pub identity: DenseIdentity<'a>,
    pub attempt: Option<String>,
    pub sequence: usize,
    pub start_step: usize,
    pub end_step: usize,
    pub terminal: bool,
    pub samples: Vec<S>,
    pub contacts: Vec<ContactObservation>,
    pub events: Vec<Event>,
    pub checkpoint: CheckpointRef,
    pub outcome: Option<O>,
}

/// Seals one dense-recorded advance interval into an `Advanced` or `Rested` reply.
pub fn finish_dense_advance<S: Serialize, O>(
    data: DenseAdvance<'_, S, O>,
) -> Result<Reply<Digested<DenseSegment<S>>, IdleRecording<S>, O, S>> {
    let header = Header::new(
        data.identity.kind,
        data.identity.cell_id,
        data.identity.run_id,
        data.identity.model_hash,
        data.identity.predecessor,
        data.checkpoint.digest.clone(),
    );
    let contacts = ContactCapture::Dense {
        observations: data.contacts,
    };
    Ok(match data.attempt {
        Some(attempt_id) => Reply::Advanced {
            stop: if data.terminal {
                Stopped::Terminal
            } else {
                Stopped::Allowance
            },
            segment: Digested::new(DenseSegment {
                header,
                attempt_id,
                sequence: data.sequence,
                start_step: data.start_step,
                end_step: data.end_step,
                samples: data.samples,
                contacts,
                events: data.events,
            })?,
            checkpoint: data.checkpoint,
            outcome: data.outcome,
            hold: (),
        },
        None => Reply::Rested {
            stop: Stopped::Idle,
            recording: IdleRecording {
                header,
                motion: IdleMotion::Idle {
                    start_step: data.start_step,
                    end_step: data.end_step,
                    sample_stride: 1,
                    samples: data.samples,
                    contacts,
                },
            },
            checkpoint: data.checkpoint,
            hold: (),
        },
    })
}

/// A persistent station world managed by [`StationHost`]. Implementing this
/// trait plugs a new station cell into the shared `Open / Start / Advance /
/// Export / Observe / Dispose` command loop without duplicating host logic.
pub trait StationWorld: Sized {
    type Definition;
    type Task;
    type Segment;
    type Recording;
    type Outcome;
    type Sample;

    const LABEL: &'static str;

    fn create(assets: &Assets, cell: &str, definition: Self::Definition) -> Result<Self>;
    fn restore(
        assets: &Assets,
        cell: &str,
        content: &str,
        expected_digest: &str,
        sequence: usize,
    ) -> Result<Self>;
    fn seal_checkpoint(&self) -> Result<(String, CheckpointRef)>;
    fn set_predecessor(&mut self, digest: String);
    fn executing(&self) -> Option<Executing>;
    fn start(&mut self, assets: &Assets, attempt_id: &str, task: Self::Task)
    -> Result<Vec<String>>;
    /// Advances by `steps`. An error puts back the state before the call.
    /// With `fault`, the operation's step at that index is not applied: the
    /// station holds where it is for that step, and the operation ends as
    /// failed with `execution-error`.
    fn advance(
        &mut self,
        assets: &Assets,
        steps: usize,
        fault: Option<usize>,
    ) -> Result<Reply<Self::Segment, Self::Recording, Self::Outcome, Self::Sample>>;
    fn observe(&self) -> Result<(String, Self::Sample, Option<crate::appliance_run::Sample>)>;
}

/// Generic host storing live station worlds keyed by cell ID and dispatching
/// the shared station command protocol.
pub struct StationHost<W> {
    worlds: BTreeMap<String, W>,
}

impl<W> Default for StationHost<W> {
    fn default() -> Self {
        Self {
            worlds: BTreeMap::new(),
        }
    }
}

impl<W: StationWorld> StationHost<W> {
    pub fn handle(
        &mut self,
        assets: &Assets,
        command: Command<W::Definition, W::Task>,
    ) -> Result<Reply<W::Segment, W::Recording, W::Outcome, W::Sample>> {
        match command {
            Command::Open { cell, opening } => {
                ensure!(
                    !self.worlds.contains_key(&cell),
                    "{} cell is already open",
                    W::LABEL
                );
                let mut world = match opening {
                    Opening::Create { definition } => W::create(assets, &cell, definition)?,
                    Opening::Restore {
                        content,
                        digest,
                        sequence,
                    } => W::restore(assets, &cell, &content, &digest, sequence)?,
                };
                let (_, checkpoint) = world.seal_checkpoint()?;
                world.set_predecessor(checkpoint.digest.clone());
                let operation = world.executing();
                self.worlds.insert(cell, world);
                Ok(Reply::Opened {
                    checkpoint,
                    slot: no_carrier(),
                    operation,
                })
            }
            Command::Start {
                cell,
                attempt_id,
                task,
            } => {
                let world = self
                    .worlds
                    .get_mut(&cell)
                    .with_context(|| format!("Unknown {} cell", W::LABEL))?;
                let plan = world.start(assets, &attempt_id, task)?;
                Ok(Reply::Started { attempt_id, plan })
            }
            Command::Advance { cell, steps } => {
                let world = self
                    .worlds
                    .get_mut(&cell)
                    .with_context(|| format!("Unknown {} cell", W::LABEL))?;
                // A failed advance put back the state before it, so the
                // second run reaches the same step and ends the operation
                // there. Without this, each retry failed at the same step.
                match world.advance(assets, steps, None) {
                    Err(error) if world.executing().is_some() => {
                        match error.downcast::<StepFault>() {
                            Ok(fault) => world
                                .advance(assets, steps, Some(fault.index))
                                .with_context(|| fault.to_string()),
                            Err(error) => Err(error),
                        }
                    }
                    reply => reply,
                }
            }
            Command::Export { cell } => {
                let world = self
                    .worlds
                    .get(&cell)
                    .with_context(|| format!("Unknown {} cell", W::LABEL))?;
                let (content, checkpoint) = world.seal_checkpoint()?;
                Ok(Reply::Exported {
                    content,
                    checkpoint,
                    sequence: world.executing().map_or(0, |op| op.sequence),
                })
            }
            Command::Observe { cell } => {
                let world = self
                    .worlds
                    .get(&cell)
                    .with_context(|| format!("Unknown {} cell", W::LABEL))?;
                let (model_hash, sample, grinder_sample) = world.observe()?;
                Ok(Reply::Observed {
                    model_hash,
                    sample,
                    grinder_sample,
                })
            }
            Command::Dispose { cell } => {
                self.worlds
                    .remove(&cell)
                    .with_context(|| format!("Unknown {} cell", W::LABEL))?;
                Ok(Reply::Disposed)
            }
        }
    }
}

/// Opens an optional coffee grinder model, checks its timestep, and
/// returns its canonical slug and model hash for station definitions.
pub fn grinder_model_hash(
    assets: &Assets,
    grinder: Option<&Grinder>,
) -> Result<Option<(Grinder, String)>> {
    let Some(grinder) = grinder else {
        return Ok(None);
    };
    let (descriptor, _) = assets.appliances().resolve_grinder(grinder.as_str())?;
    let grinder_lab = Lab::open(
        assets,
        Initial::Fresh {
            appliance: Name::parse(&descriptor.name)?,
            contents: Contents::Empty,
        },
    )?;
    ensure!(
        matches!(grinder_lab.timestep(), 0.001 | 0.002),
        "The production grinder model requires a 1 ms or 2 ms timestep"
    );
    Ok(Some((
        Grinder::parse(&descriptor.name)?,
        grinder_lab.snapshot().model_hash,
    )))
}

/// Registry owning every persistent station host registered on `Host`.
#[derive(Default)]
pub struct StationRegistry {
    pub espresso: crate::espresso_cell::Host,
    pub pour_over: crate::pour_over_cell::Host,
    pub gantry: crate::gantry_cell::Cells,
    pub two_arm: StationHost<DenseStation<crate::two_arm_cell::TwoArmCore>>,
    pub loose_tin: StationHost<DenseStation<crate::loose_tin_cell::LooseTinCore>>,
}

/// Rounds `value` to `1 / scale` precision for deterministic telemetry JSON.
pub fn round_n(value: f64, scale: f64) -> f64 {
    (value * scale).round() / scale
}

/// Quintic minimum-jerk interpolation of a 3D point along a leg.
pub fn quintic_point(
    start: [f64; 3],
    end: [f64; 3],
    step_in_leg: usize,
    total_steps: usize,
) -> ([f64; 3], f64) {
    let frac = ((step_in_leg + 1) as f64 / total_steps.max(1) as f64).min(1.0);
    let blend = frac * frac * frac * (10.0 - 15.0 * frac + 6.0 * frac * frac);
    (
        [
            start[0] + blend * (end[0] - start[0]),
            start[1] + blend * (end[1] - start[1]),
            start[2] + blend * (end[2] - start[2]),
        ],
        blend,
    )
}

/// Shared terminal outcome shape for measured physics stations (two-arm, loose-tin).
#[derive(Clone, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum MeasuredOutcome<M, F> {
    Completed {
        measurements: Box<M>,
    },
    Failed {
        reason: F,
        disposition: &'static str,
    },
}

/// The end of a measured operation at `step`, if it ended: a failure records
/// its event, and the station holds `here`. Returns the outcome and the report
/// of the last sample.
pub fn end_measured<M, F: Clone, H>(
    ended: Option<(MeasuredOutcome<M, F>, Box<M>)>,
    step: usize,
    events: &mut Vec<Event>,
    hold: &mut H,
    here: H,
) -> (Option<MeasuredOutcome<M, F>>, Option<MeasuredReport<M, F>>)
where
    M: Clone,
{
    let Some((outcome, measurements)) = ended else {
        return (None, None);
    };
    if matches!(outcome, MeasuredOutcome::Failed { .. }) {
        events.push(Event::Failure { step });
    }
    *hold = here;
    (
        Some(outcome.clone()),
        Some(MeasuredReport {
            outcome,
            measurements,
        }),
    )
}

/// Shared terminal report attached to the final sample of a measured station.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasuredReport<M, F> {
    pub outcome: MeasuredOutcome<M, F>,
    pub measurements: Box<M>,
}

/// Shared idle/prepared/completed status for dense-recorded station cells.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StationStatus {
    Prepared,
    Completed,
    Held,
}

impl StationStatus {
    pub fn label(self) -> &'static str {
        match self {
            Self::Prepared => "prepared",
            Self::Completed => "completed",
            Self::Held => "held",
        }
    }
}

/// Checks that station cell and run identifiers are non-empty ASCII tokens.
pub fn validate_station_ids(cell_id: &str, run_id: &str, label: &str) -> Result<()> {
    for id in [cell_id, run_id] {
        ensure!(
            !id.is_empty()
                && id.len() <= 128
                && id
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_'),
            "Invalid {label} identity"
        );
    }
    Ok(())
}

/// Checks the shared identity fields of a 2 ms station cell definition.
pub fn check_station_identity(
    schema_version: u32,
    fixture: &str,
    expected_fixture: &str,
    run_id: &str,
    cell_id: &str,
    timestep: f64,
    model_hash: &str,
    expected_hash: &str,
    execution: &ExecutionIdentity,
    label: &str,
) -> Result<()> {
    ensure!(
        schema_version == 1
            && fixture == expected_fixture
            && !run_id.is_empty()
            && !cell_id.is_empty()
            && (timestep - 0.002).abs() < 1e-12,
        "Unsupported {label} cell definition"
    );
    ensure!(
        model_hash == expected_hash,
        "{label} model differs from this build"
    );
    ensure!(
        *execution == ExecutionIdentity::current(),
        "{label} definition belongs to another build"
    );
    Ok(())
}

/// Restores a sealed station checkpoint after verifying digest and cell ID.
pub fn open_station_checkpoint<T: serde::de::DeserializeOwned>(
    kind: crate::checkpoint::Kind,
    content: &str,
    expected_digest: &str,
    label: &str,
) -> Result<T> {
    ensure!(
        digest(content.as_bytes()) == expected_digest,
        "{label} cell checkpoint digest differs"
    );
    crate::checkpoint::read(kind, content.as_bytes())
}

/// Reply type shared by dense-recorded measured station cells.
pub type DenseReply<S, O> = Reply<Digested<DenseSegment<S>>, IdleRecording<S>, O, S>;

/// Return type of one active step in a dense-recorded station cell.
pub type DenseStepResult<S, O> = Result<(S, Option<O>, Option<Vec<crate::artifact::ContactPair>>)>;

/// Distinguishes completed vs failed outcomes for station status transitions.
pub trait DenseOutcome: Serialize {
    fn is_completed(&self) -> bool;
    /// The outcome of an operation whose controller could not complete a
    /// step: where the carrier is, is unknown.
    fn execution_error() -> Self;
}

impl<M: Serialize, F: Serialize + ExecutionFailure> DenseOutcome for MeasuredOutcome<M, F> {
    fn is_completed(&self) -> bool {
        matches!(self, Self::Completed { .. })
    }

    fn execution_error() -> Self {
        Self::Failed {
            reason: F::execution_error(),
            disposition: "unknown",
        }
    }
}

/// Static metadata for a dense-recorded measured physics station cell.
pub struct DenseStationSpec {
    pub label: &'static str,
    pub title: &'static str,
    pub recording_kind: &'static str,
    pub checkpoint_kind: crate::checkpoint::Kind,
    pub sample_stride: usize,
    pub plan_labels: &'static [&'static str],
}

impl DenseStationSpec {
    pub const fn new(
        label: &'static str,
        title: &'static str,
        recording_kind: &'static str,
        checkpoint_kind: crate::checkpoint::Kind,
        sample_stride: usize,
        plan_labels: &'static [&'static str],
    ) -> Self {
        Self {
            label,
            title,
            recording_kind,
            checkpoint_kind,
            sample_stride,
            plan_labels,
        }
    }
}

/// Shared attempt metadata flattened with domain running state in checkpoints.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DenseActive<R> {
    pub attempt_id: String,
    pub sequence: usize,
    pub elapsed: usize,
    #[serde(flatten)]
    pub state: R,
}

impl<R> DenseActive<R> {
    fn as_executing(&self) -> Executing {
        Executing {
            attempt_id: self.attempt_id.clone(),
            step: self.elapsed,
            sequence: self.sequence,
        }
    }
}

/// Persistent serialized state shared by dense-recorded measured station cells.
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct DenseStoredState<D, H, R> {
    pub definition: D,
    pub steps: usize,
    pub status: StationStatus,
    pub hold: H,
    pub running: Option<DenseActive<R>>,
    pub state: Vec<f64>,
}

/// Shared definition envelope for dual-GLB (robot + oven) 2 ms station cells.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct DualGlbDefinition<S> {
    pub schema_version: u32,
    pub fixture: String,
    pub run_id: String,
    pub cell_id: String,
    pub robot: crate::robot::Robot,
    pub station: S,
    pub timestep: f64,
    pub model_hash: String,
    pub robot_glb_sha256: String,
    pub oven_glb_sha256: String,
    pub execution: ExecutionIdentity,
}

impl<S> DualGlbDefinition<S> {
    pub fn check(&self, expected_fixture: &str, expected_hash: &str, label: &str) -> Result<()> {
        check_station_identity(
            self.schema_version,
            &self.fixture,
            expected_fixture,
            &self.run_id,
            &self.cell_id,
            self.timestep,
            &self.model_hash,
            expected_hash,
            &self.execution,
            label,
        )
    }
}

/// Domain-specific hooks for a dense-recorded measured physics station cell.
pub trait DenseStationCore: Sized {
    type Station: Clone + Serialize + serde::de::DeserializeOwned;
    type Task: serde::de::DeserializeOwned;
    type Hold: Clone + Serialize + serde::de::DeserializeOwned;
    type Running: Clone + Serialize + serde::de::DeserializeOwned;
    type Outcome: DenseOutcome;
    type Sample: Serialize;
    type Engine: crate::native::HasWorldCore;

    const SPEC: DenseStationSpec;

    fn open(
        assets: &Assets,
        definition: &DualGlbDefinition<Self::Station>,
        restored_state: Option<&[f64]>,
    ) -> Result<(Self, Self::Engine, Self::Hold)>;
    fn begin_attempt(
        &mut self,
        engine: &mut Self::Engine,
        task: Self::Task,
    ) -> Result<Self::Running>;
    fn step_active(
        &mut self,
        engine: &mut Self::Engine,
        active: &mut DenseActive<Self::Running>,
        hold: &mut Self::Hold,
        next_step: usize,
        events: &mut Vec<Event>,
    ) -> DenseStepResult<Self::Sample, Self::Outcome>;
    fn step_hold(&mut self, engine: &mut Self::Engine, hold: &Self::Hold) -> Result<()>;
    /// The hold that keeps the station where it is now.
    fn hold_here(&self, engine: &Self::Engine) -> Self::Hold;
    /// The last sample of an operation that ended with `outcome`, with its
    /// report.
    fn ended_sample(
        &self,
        engine: &Self::Engine,
        active: &DenseActive<Self::Running>,
        step: usize,
        outcome: Self::Outcome,
    ) -> Self::Sample;
    fn observe_sample(
        &self,
        engine: &Self::Engine,
        active: Option<&DenseActive<Self::Running>>,
        status: StationStatus,
        step: usize,
    ) -> Self::Sample;
}

/// Generic persistent station cell wrapping any `DenseStationCore`.
pub struct DenseStation<T: DenseStationCore> {
    definition: DualGlbDefinition<T::Station>,
    core: T,
    engine: T::Engine,
    steps: usize,
    status: StationStatus,
    hold: T::Hold,
    running: Option<DenseActive<T::Running>>,
    predecessor: String,
}

impl<T: DenseStationCore> DenseStation<T> {
    fn snapshot(&self) -> DenseStoredState<DualGlbDefinition<T::Station>, T::Hold, T::Running> {
        DenseStoredState {
            definition: self.definition.clone(),
            steps: self.steps,
            status: self.status,
            hold: self.hold.clone(),
            running: self.running.clone(),
            state: self.engine.world_core().state(),
        }
    }
}

impl<T: DenseStationCore> StationWorld for DenseStation<T> {
    type Definition = DualGlbDefinition<T::Station>;
    type Task = T::Task;
    type Segment = Digested<DenseSegment<T::Sample>>;
    type Recording = IdleRecording<T::Sample>;
    type Outcome = T::Outcome;
    type Sample = T::Sample;

    const LABEL: &'static str = T::SPEC.label;

    fn create(assets: &Assets, cell: &str, definition: Self::Definition) -> Result<Self> {
        ensure!(
            definition.cell_id == cell,
            "{} cell identity differs from definition",
            T::SPEC.title
        );
        let (core, engine, hold) = T::open(assets, &definition, None)?;
        Ok(Self {
            definition,
            core,
            engine,
            steps: 0,
            status: StationStatus::Prepared,
            hold,
            running: None,
            predecessor: String::new(),
        })
    }

    fn restore(
        assets: &Assets,
        cell: &str,
        content: &str,
        expected_digest: &str,
        sequence: usize,
    ) -> Result<Self> {
        let stored: DenseStoredState<Self::Definition, T::Hold, T::Running> =
            open_station_checkpoint(
                T::SPEC.checkpoint_kind,
                content,
                expected_digest,
                T::SPEC.title,
            )?;
        ensure!(
            stored.definition.cell_id == cell,
            "{} checkpoint belongs to another cell",
            T::SPEC.title
        );
        let (core, engine, _) = T::open(assets, &stored.definition, Some(&stored.state))?;
        let mut running = stored.running;
        if let Some(r) = &mut running {
            r.sequence = sequence;
        }
        Ok(Self {
            definition: stored.definition,
            core,
            engine,
            steps: stored.steps,
            status: stored.status,
            hold: stored.hold,
            running,
            predecessor: expected_digest.to_owned(),
        })
    }

    fn seal_checkpoint(&self) -> Result<(String, CheckpointRef)> {
        let content = crate::checkpoint::write(T::SPEC.checkpoint_kind, &self.snapshot())?;
        let checkpoint = reference(&content, self.steps);
        Ok((content, checkpoint))
    }

    fn set_predecessor(&mut self, digest: String) {
        self.predecessor = digest;
    }

    fn executing(&self) -> Option<Executing> {
        self.running.as_ref().map(DenseActive::as_executing)
    }

    fn start(&mut self, _assets: &Assets, attempt_id: &str, task: T::Task) -> Result<Vec<String>> {
        ensure!(
            self.running.is_none(),
            "A {} operation is already running",
            T::SPEC.label
        );
        ensure!(!attempt_id.is_empty(), "Attempt identity is required");
        let state = self.core.begin_attempt(&mut self.engine, task)?;
        self.running = Some(DenseActive {
            attempt_id: attempt_id.to_owned(),
            sequence: 0,
            elapsed: 0,
            state,
        });
        Ok(T::SPEC
            .plan_labels
            .iter()
            .map(|label| (*label).to_owned())
            .collect())
    }

    fn advance(
        &mut self,
        _assets: &Assets,
        steps: usize,
        fault: Option<usize>,
    ) -> Result<Reply<Self::Segment, Self::Recording, Self::Outcome, Self::Sample>> {
        let before = self.snapshot();
        let before_predecessor = self.predecessor.clone();
        let result = (|| -> Result<_> {
            ensure!(steps > 0, "Advance requires at least one step");
            let dense = steps <= 32;
            let (attempt, sequence, start_step) = match &self.running {
                None => (None, 0, self.steps),
                Some(r) => (Some(r.attempt_id.clone()), r.sequence, r.elapsed),
            };
            let mut samples = if dense {
                vec![self.core.observe_sample(
                    &self.engine,
                    self.running.as_ref(),
                    self.status,
                    start_step,
                )]
            } else {
                Vec::new()
            };
            let mut contacts = Vec::new();
            let mut events = Vec::new();
            let mut outcome: Option<Self::Outcome> = None;
            let mut executed = 0usize;

            for idx in 0..steps {
                let before_events = events.len();
                let step = start_step + idx + 1;
                let (sample, step_outcome, pairs, is_running) =
                    if let Some(active) = &mut self.running {
                        if fault == Some(idx) {
                            self.hold = self.core.hold_here(&self.engine);
                            self.core.step_hold(&mut self.engine, &self.hold)?;
                            active.elapsed += 1;
                            events.push(Event::Failure { step });
                            let outcome = T::Outcome::execution_error();
                            let s = self.core.ended_sample(
                                &self.engine,
                                active,
                                step,
                                T::Outcome::execution_error(),
                            );
                            let p = Some(self.engine.world_core().contact_pairs()?);
                            (s, Some(outcome), p, true)
                        } else {
                            let (s, out, p) = self
                                .core
                                .step_active(
                                    &mut self.engine,
                                    active,
                                    &mut self.hold,
                                    step,
                                    &mut events,
                                )
                                .map_err(StepFault::at(idx))?;
                            (s, out, p, true)
                        }
                    } else {
                        self.core.step_hold(&mut self.engine, &self.hold)?;
                        let s = self
                            .core
                            .observe_sample(&self.engine, None, self.status, step);
                        let p = if dense {
                            Some(self.engine.world_core().contact_pairs()?)
                        } else {
                            None
                        };
                        (s, None, p, false)
                    };
                self.steps += 1;
                executed += 1;
                let ended = step_outcome.is_some();
                let is_last = idx + 1 == steps || ended;
                if dense {
                    samples.push(sample);
                    if let Some(pairs) = pairs {
                        contacts.push(ContactObservation { step, pairs });
                    }
                } else {
                    let should_sample = idx == 0
                        || is_last
                        || events.len() != before_events
                        || self.steps % T::SPEC.sample_stride == 0;
                    if should_sample {
                        samples.push(sample);
                        if is_running
                            && let Some(pairs) = pairs
                            && (is_last || ended)
                        {
                            contacts.push(ContactObservation { step, pairs });
                        }
                    }
                }
                if ended {
                    outcome = step_outcome;
                    self.status = if outcome.as_ref().is_some_and(DenseOutcome::is_completed) {
                        StationStatus::Completed
                    } else {
                        StationStatus::Held
                    };
                    self.running = None;
                    break;
                }
            }
            if outcome.is_none()
                && let Some(r) = &mut self.running
            {
                r.sequence += 1;
            }
            let (_, checkpoint) = self.seal_checkpoint()?;
            let prev = std::mem::replace(&mut self.predecessor, checkpoint.digest.clone());
            let terminal = outcome.is_some();
            let end_step = start_step + executed;
            finish_dense_advance(DenseAdvance {
                identity: DenseIdentity {
                    kind: T::SPEC.recording_kind,
                    cell_id: &self.definition.cell_id,
                    run_id: &self.definition.run_id,
                    model_hash: &self.definition.model_hash,
                    predecessor: prev,
                },
                attempt,
                sequence,
                start_step,
                end_step,
                terminal,
                samples,
                contacts,
                events,
                checkpoint,
                outcome,
            })
        })();
        if result.is_err() {
            let _ = self
                .engine
                .world_core_mut()
                .restore(&before.state, T::SPEC.label);
            self.steps = before.steps;
            self.status = before.status;
            self.hold = before.hold;
            self.running = before.running;
            self.predecessor = before_predecessor;
        }
        result
    }

    fn observe(&self) -> Result<(String, T::Sample, Option<crate::appliance_run::Sample>)> {
        let sample =
            self.core
                .observe_sample(&self.engine, self.running.as_ref(), self.status, self.steps);
        Ok((self.definition.model_hash.clone(), sample, None))
    }
}
