import {
  canonicalJson,
  hasExactKeys,
  isNonNegativeInteger,
  isPositiveInteger,
  isRecord,
  sha256Hex,
} from "@kiji-kinetics/std";
import type {
  AdvanceResult,
  ExecutionAdapter,
  ExecutionFailure,
} from "./adapters.ts";
import { admitScenario, type AdmissionProblem } from "./admission.ts";
import { submitCommand } from "./engine-commands.ts";
import { measurementsFit, startRun, type OpenedCell } from "./engine.ts";
import {
  CELL_CHECKPOINT_SCHEMA_VERSION,
  HOST_PROTOCOL_VERSION,
} from "./execution-bundle.ts";
import { executionView, type HostView } from "./execution-view.ts";
import { driveRun, type HostFailure } from "./host.ts";
import {
  authoredId,
  parseId,
  parseSha256Hex,
  type BoundaryId,
  type CellId,
  type DestinationId,
  type ExecutionId,
  type HostSessionId,
  type ProductId,
  type RunId,
  type Sha256Hex,
  type SkillId,
  type TaskId,
  type TaskKey,
  type WorkflowId,
  type WorkflowInstanceId,
} from "./identity.ts";
import { inspectionLots } from "./inspections.ts";
import {
  activateSlot,
  deactivateSlot,
  type BoundaryCandidate,
  type CarrierDisposition,
  type CarrierSlot,
  type CheckpointRef,
  type ExecutionBundle,
  type Measurement,
  type NativeEvent,
  type OperationDispatch,
  type Segment,
  type Terminal,
} from "./physics.ts";
import {
  normalizeQuantity,
  type MaterialQuantity,
  type MaterialUnit,
} from "./quantity.ts";
import { err, ok, type Result } from "./result.ts";
import {
  runResults,
  type ReportedQuantity,
  type ResourceUsage,
  type RunResults,
} from "./results.ts";
import type {
  CompiledScenario,
  PhysicalCellDefinition,
  TaskDefinition,
} from "./scenario.ts";
import type { RunState, TaskState, WorkflowInstanceState } from "./state.ts";
import {
  MAX_LOGICAL_MICROSECONDS,
  TICK_MICROSECONDS,
  ZERO_STEPS,
  logicalTime,
  stepCount,
  type LogicalTime,
  type StepCount,
  type TickDuration,
} from "./time.ts";

/**
 * Recorded schedule execution (Refactor 16, step 10).
 *
 * Runs the production engine with no Wasm/MuJoCo runtime on the server. Each
 * native task takes its duration, carrier events and measurements from a
 * stored Step 4 operation summary when one exists for its exact model,
 * controller source, skill and parameters. With no stored summary, the task
 * takes its declared fallback duration and is marked `not_verified`.
 */

export const NATIVE_OPERATION_SUMMARY_SCHEMA_VERSION = 1;

const MAX_SUMMARY_STEPS = 3_600_000; // 2 hours at 2 ms / step
const MAX_SUMMARY_EVENTS = 16;
const MAX_SUMMARY_MEASUREMENTS = 16;
const MAX_SUMMARY_REASON_LENGTH = 200;
const RECORDED_HOLD_QUALIFIED_MICROSECONDS = 3_600_000_000 as TickDuration;
const RECORDED_HOLD_MODEL = authoredId("hold-model", "recorded-rest.1");
const DEFAULT_MAX_TURNS = 25_000;

const DECLARED_SKILL_SECONDS: Readonly<Record<string, number>> = {
  "rack-transfer": 10,
  "oven-loading": 12,
  "oven-retrieval": 12,
  "espresso-cycle": 25,
  "pour-over-brew": 180,
};
const DEFAULT_DECLARED_SKILL_SECONDS = 15;

type NativeOperationSummaryKey = Readonly<{
  modelHash: Sha256Hex;
  controllerSourceHash: Sha256Hex;
  skill: SkillId;
  parameters: Sha256Hex;
}>;

type RecordedNativeEvent = Readonly<{
  kind: "pickup" | "placement" | "carrier-removed";
  step: StepCount;
}>;

type SummaryOutcome =
  | Readonly<{
      kind: "completed";
      measurements: readonly Measurement[];
    }>
  | Readonly<{
      kind: "failed";
      disposition: CarrierDisposition;
      reason: string;
    }>;

export type NativeOperationSummaryProvenance =
  | "browser_reported"
  | "container_verified";

export function unverifiedPhysicsBanner(
  unverifiedNativeTasks: number,
): string | null {
  if (unverifiedNativeTasks <= 0) return null;
  const noun = unverifiedNativeTasks === 1 ? "step" : "steps";
  return `Unverified physics (${unverifiedNativeTasks} ${noun} using assumed timing)`;
}

export type NativeOperationSummary = Readonly<{
  schemaVersion: typeof NATIVE_OPERATION_SUMMARY_SCHEMA_VERSION;
  key: Sha256Hex;
  modelHash: Sha256Hex;
  controllerSourceHash: Sha256Hex;
  skill: SkillId;
  parameters: Sha256Hex;
  steps: StepCount;
  durationMicroseconds: TickDuration;
  events: readonly RecordedNativeEvent[];
  outcome: SummaryOutcome;
  sourceCheckpointDigest: Sha256Hex;
  recordedAt: number;
  provenance?: NativeOperationSummaryProvenance;
}>;

export type NativeOperationSummaryStore = Readonly<{
  get(key: Sha256Hex): Promise<NativeOperationSummary | null>;
}>;

export type RecordedNativeTaskVerification = Readonly<{
  taskId: TaskId;
  cellId: CellId;
  skill: SkillId;
  modelHash: Sha256Hex;
  summaryKey: Sha256Hex;
  status: "verified" | "not_verified";
  provenance: NativeOperationSummaryProvenance | null;
  reason: "stored_physics_summary" | "no_stored_physics_summary";
  durationSeconds: number;
  sourceCheckpointDigest: Sha256Hex | null;
}>;

type AssumedInspection = Readonly<{
  task: TaskId;
  outcome: "accept" | "reject";
  atSeconds: number;
}>;

type BottleneckSummary = Readonly<{
  resource: string;
  capacity: number;
  claimedShare: number;
  occupiedSeconds: number;
}>;

export type RecordedScheduleReport = Readonly<{
  status: RunState["status"]["kind"];
  limitReached: "horizon" | "events" | "turns" | null;
  completedAtSeconds: number;
  horizonSeconds: number;
  deadlineSeconds: number | null;
  meetsDeadline: boolean | null;
  deadlineMarginSeconds: number | null;
  ordersCompleted: number;
  ordersTotal: number;
  reported: readonly ReportedQuantity[];
  bottlenecks: readonly BottleneckSummary[];
  verification: Readonly<{
    verifiedNativeTasks: number;
    unverifiedNativeTasks: number;
    unverifiedBanner: string | null;
    tasks: readonly RecordedNativeTaskVerification[];
    summaryKeysUsed: readonly Sha256Hex[];
    assumedInspections: readonly AssumedInspection[];
  }>;
  results: RunResults;
  view: HostView;
  scenario: CompiledScenario;
}>;

type RecordedScheduleOptions = Readonly<{
  summaryStore?: NativeOperationSummaryStore;
  deadlineSeconds?: number | null;
  horizonSeconds?: number | null;
  declaredDurationsSeconds?: Readonly<Partial<Record<string, number>>>;
  inspectionOutcome?:
    | "accept"
    | "reject"
    | ((task: TaskId, index: number) => "accept" | "reject");
  maxTurns?: number;
}>;

type RecordedScheduleError =
  | Readonly<{ kind: "admission"; problems: readonly AdmissionProblem[] }>
  | Readonly<{ kind: "engine"; detail: string }>
  | Readonly<{ kind: "host"; failure: HostFailure }>;

const EMPTY_SUMMARY_STORE: NativeOperationSummaryStore = {
  get: () => Promise.resolve(null),
};

export async function nativeOperationSummaryKey(
  input: NativeOperationSummaryKey,
): Promise<Sha256Hex> {
  const digest = await sha256Hex(
    canonicalJson({
      schemaVersion: NATIVE_OPERATION_SUMMARY_SCHEMA_VERSION,
      modelHash: input.modelHash,
      controllerSourceHash: input.controllerSourceHash,
      skill: input.skill,
      parameters: input.parameters,
    }),
  );
  return digest as Sha256Hex;
}

function isDisposition(value: unknown): value is CarrierDisposition {
  return (
    value === "source" ||
    value === "tool" ||
    value === "destination" ||
    value === "unknown"
  );
}

function parseSummaryEvent(
  raw: unknown,
  maxSteps: number,
): RecordedNativeEvent | null {
  if (!isRecord(raw) || !hasExactKeys(raw, ["kind", "step"])) return null;
  const kind = raw.kind;
  if (kind !== "pickup" && kind !== "placement" && kind !== "carrier-removed")
    return null;
  if (
    !isPositiveInteger(raw.step) ||
    raw.step > maxSteps ||
    !stepCount(raw.step).ok
  )
    return null;
  return { kind, step: raw.step as StepCount };
}

function materialQuantity(
  amount: number,
  unit: MaterialUnit,
): MaterialQuantity | null {
  const normalized =
    unit === "each"
      ? normalizeQuantity({ amount, scale: 0, unit: "each" })
      : unit === "milligram"
        ? normalizeQuantity({ amount, scale: 3, unit: "gram" })
        : normalizeQuantity({ amount, scale: 3, unit: "milliliter" });
  return normalized.ok ? normalized.value : null;
}

function parseSummaryMeasurement(raw: unknown): Measurement | null {
  if (!isRecord(raw) || !hasExactKeys(raw, ["measurement", "quantity"]))
    return null;
  const measurement = parseId("measurement", raw.measurement);
  if (!measurement.ok || !isRecord(raw.quantity)) return null;
  if (!hasExactKeys(raw.quantity, ["amount", "unit"])) return null;
  const { amount, unit } = raw.quantity;
  if (
    !isNonNegativeInteger(amount) ||
    (unit !== "each" && unit !== "milligram" && unit !== "microliter")
  )
    return null;
  const quantity = materialQuantity(amount, unit);
  if (quantity === null) return null;
  return { measurement: measurement.value, quantity };
}

function parseSummaryOutcome(raw: unknown): SummaryOutcome | null {
  if (!isRecord(raw)) return null;
  if (raw.kind === "completed") {
    if (
      !hasExactKeys(raw, ["kind", "measurements"]) ||
      !Array.isArray(raw.measurements) ||
      raw.measurements.length > MAX_SUMMARY_MEASUREMENTS
    )
      return null;
    const measurements: Measurement[] = [];
    for (const item of raw.measurements) {
      const parsed = parseSummaryMeasurement(item);
      if (parsed === null) return null;
      measurements.push(parsed);
    }
    return { kind: "completed", measurements };
  }
  if (raw.kind === "failed") {
    if (!hasExactKeys(raw, ["kind", "disposition", "reason"])) return null;
    if (
      !isDisposition(raw.disposition) ||
      typeof raw.reason !== "string" ||
      raw.reason.length === 0 ||
      raw.reason.length > MAX_SUMMARY_REASON_LENGTH
    )
      return null;
    return {
      kind: "failed",
      disposition: raw.disposition,
      reason: raw.reason,
    };
  }
  return null;
}

const SUMMARY_BASE_KEYS = [
  "schemaVersion",
  "key",
  "modelHash",
  "controllerSourceHash",
  "skill",
  "parameters",
  "steps",
  "durationMicroseconds",
  "events",
  "outcome",
  "sourceCheckpointDigest",
  "recordedAt",
] as const;

const SUMMARY_KEYS_WITH_PROVENANCE = [
  ...SUMMARY_BASE_KEYS,
  "provenance",
] as const;

function isSummaryProvenance(
  value: unknown,
): value is NativeOperationSummaryProvenance {
  return value === "browser_reported" || value === "container_verified";
}

export function parseNativeOperationSummary(
  raw: unknown,
): NativeOperationSummary | null {
  if (
    !isRecord(raw) ||
    (!hasExactKeys(raw, SUMMARY_BASE_KEYS) &&
      !hasExactKeys(raw, SUMMARY_KEYS_WITH_PROVENANCE))
  )
    return null;
  if (raw.provenance !== undefined && !isSummaryProvenance(raw.provenance))
    return null;
  if (raw.schemaVersion !== NATIVE_OPERATION_SUMMARY_SCHEMA_VERSION)
    return null;
  const key = parseSha256Hex(raw.key);
  const modelHash = parseSha256Hex(raw.modelHash);
  const controllerSourceHash = parseSha256Hex(raw.controllerSourceHash);
  const parameters = parseSha256Hex(raw.parameters);
  const sourceCheckpointDigest = parseSha256Hex(raw.sourceCheckpointDigest);
  const skill = parseId("skill", raw.skill);
  if (
    !key.ok ||
    !modelHash.ok ||
    !controllerSourceHash.ok ||
    !parameters.ok ||
    !sourceCheckpointDigest.ok ||
    !skill.ok
  )
    return null;
  if (!isPositiveInteger(raw.steps) || raw.steps > MAX_SUMMARY_STEPS)
    return null;
  const checkedSteps = stepCount(raw.steps);
  if (!checkedSteps.ok) return null;
  const expectedDuration = checkedSteps.value * TICK_MICROSECONDS;
  if (raw.durationMicroseconds !== expectedDuration) return null;
  if (!Array.isArray(raw.events) || raw.events.length > MAX_SUMMARY_EVENTS)
    return null;
  const events: RecordedNativeEvent[] = [];
  let previousStep = 0;
  for (const item of raw.events) {
    const parsed = parseSummaryEvent(item, checkedSteps.value);
    if (parsed === null || parsed.step < previousStep) return null;
    previousStep = parsed.step;
    events.push(parsed);
  }
  const outcome = parseSummaryOutcome(raw.outcome);
  if (outcome === null) return null;
  if (!isNonNegativeInteger(raw.recordedAt)) return null;
  return {
    schemaVersion: NATIVE_OPERATION_SUMMARY_SCHEMA_VERSION,
    key: key.value,
    modelHash: modelHash.value,
    controllerSourceHash: controllerSourceHash.value,
    skill: skill.value,
    parameters: parameters.value,
    steps: checkedSteps.value,
    durationMicroseconds: expectedDuration as TickDuration,
    events,
    outcome,
    sourceCheckpointDigest: sourceCheckpointDigest.value,
    recordedAt: raw.recordedAt,
    provenance:
      raw.provenance === undefined
        ? "browser_reported"
        : (raw.provenance as NativeOperationSummaryProvenance),
  };
}

type AttemptTrace = {
  readonly cell: PhysicalCellDefinition;
  readonly skill: SkillId;
  readonly parameters: Sha256Hex;
  readonly definition: TaskDefinition;
  readonly startedAt: LogicalTime;
  finishedAt: LogicalTime | null;
  outcome:
    | Readonly<{ kind: "completed" }>
    | Readonly<{
        kind: "failed";
        disposition: CarrierDisposition;
        reason: string;
      }>
    | null;
  checkpoint: Sha256Hex | null;
  readonly events: { kind: "pickup" | "placement"; time: LogicalTime }[];
  readonly lots: { product: ProductId; quantity: MaterialQuantity }[];
  readonly exits: {
    destination: DestinationId;
    product: ProductId;
    quantity: MaterialQuantity;
  }[];
};

function measurementsFromTrace(trace: AttemptTrace): readonly Measurement[] {
  const measured = trace.definition.outputs.filter(
    (output) =>
      output.kind === "measured-lot" || output.kind === "measured-exit",
  );
  if (measured.length === 0) return [];
  const usedLots = new Set<number>();
  const usedExits = new Set<number>();
  const result: Measurement[] = [];
  for (const output of measured) {
    if (output.kind === "measured-lot") {
      const index = trace.lots.findIndex(
        (lot, idx) =>
          !usedLots.has(idx) &&
          lot.product === output.product &&
          lot.quantity.unit === output.bound.unit,
      );
      if (index < 0) return [];
      usedLots.add(index);
      const lot = trace.lots[index];
      if (lot === undefined) return [];
      result.push({
        measurement: output.measurement,
        quantity: lot.quantity,
      });
    } else {
      const index = trace.exits.findIndex(
        (exit, idx) =>
          !usedExits.has(idx) &&
          exit.destination === output.destination &&
          exit.product === output.product &&
          exit.quantity.unit === output.bound.unit,
      );
      if (index < 0) return [];
      usedExits.add(index);
      const exit = trace.exits[index];
      if (exit === undefined) return [];
      result.push({
        measurement: output.measurement,
        quantity: exit.quantity,
      });
    }
  }
  return measurementsFit(trace.definition, result) ? result : [];
}

/**
 * Extracts content-addressed Step 4 operation summaries from a completed or
 * partially completed physics run. One summary is emitted per unique
 * (modelHash, controllerSourceHash, skill, parameters) key.
 */
export async function extractNativeOperationSummaries(
  run: RunState,
  recordedAt = Date.now(),
): Promise<readonly NativeOperationSummary[]> {
  const scenario = run.definition.scenario;
  if (scenario.cells.length === 0) return [];
  const cellsById = new Map<CellId, PhysicalCellDefinition>();
  for (const cell of scenario.cells) cellsById.set(cell.id, cell);
  const tasksByWorkflow = new Map<WorkflowId, Map<TaskKey, TaskDefinition>>();
  for (const workflow of scenario.workflows) {
    const byKey = new Map<TaskKey, TaskDefinition>();
    for (const task of workflow.tasks) byKey.set(task.key, task);
    tasksByWorkflow.set(workflow.id, byKey);
  }
  const instancesById = new Map<WorkflowInstanceId, WorkflowInstanceState>();
  for (const instance of run.instances)
    instancesById.set(instance.id, instance);
  const tasksById = new Map<TaskId, TaskState>();
  for (const task of run.tasks) tasksById.set(task.id, task);

  const traces: AttemptTrace[] = [];
  const activeByTask = new Map<TaskId, AttemptTrace>();
  const activeByCell = new Map<CellId, AttemptTrace>();
  const latestCheckpointByCell = new Map<CellId, Sha256Hex>();

  for (const event of run.events) {
    if (event.kind === "cell-committed" && event.boundary === null) {
      latestCheckpointByCell.set(event.cell, event.checkpoint);
      const active = activeByCell.get(event.cell);
      if (active !== undefined) active.checkpoint = event.checkpoint;
      continue;
    }
    if (event.kind === "task-started" && event.attempt !== null) {
      const taskState = tasksById.get(event.task);
      if (taskState === undefined || taskState.subject.kind !== "workflow")
        continue;
      const instance = instancesById.get(taskState.subject.instance);
      if (instance === undefined) continue;
      const definition = tasksByWorkflow
        .get(instance.workflow)
        ?.get(taskState.subject.key);
      if (definition === undefined || definition.executor.kind !== "native")
        continue;
      const cell = cellsById.get(definition.executor.operation.cell);
      if (cell === undefined) continue;
      const trace: AttemptTrace = {
        cell,
        skill: definition.executor.operation.skill,
        parameters: definition.executor.operation.parameters,
        definition,
        startedAt: event.time,
        finishedAt: null,
        outcome: null,
        checkpoint: null,
        events: [],
        lots: [],
        exits: [],
      };
      traces.push(trace);
      activeByTask.set(event.task, trace);
      activeByCell.set(cell.id, trace);
      continue;
    }
    if (event.kind === "carrier-picked-up") {
      const trace = activeByTask.get(event.task);
      if (trace !== undefined)
        trace.events.push({ kind: "pickup", time: event.time });
      continue;
    }
    if (event.kind === "carrier-placed") {
      const trace = activeByTask.get(event.task);
      if (trace !== undefined)
        trace.events.push({ kind: "placement", time: event.time });
      continue;
    }
    if (event.kind === "lot-produced") {
      const trace = activeByTask.get(event.task);
      if (trace !== undefined)
        trace.lots.push({ product: event.product, quantity: event.quantity });
      continue;
    }
    if (event.kind === "quantity-reported") {
      const trace = activeByTask.get(event.task);
      if (trace !== undefined)
        trace.exits.push({
          destination: event.destination,
          product: event.product,
          quantity: event.quantity,
        });
      continue;
    }
    if (event.kind === "task-completed" && event.attempt !== null) {
      const trace = activeByTask.get(event.task);
      if (trace !== undefined) {
        trace.finishedAt = event.time;
        trace.outcome = { kind: "completed" };
        if (trace.checkpoint === null)
          trace.checkpoint = latestCheckpointByCell.get(trace.cell.id) ?? null;
        if (activeByCell.get(trace.cell.id) === trace)
          activeByCell.delete(trace.cell.id);
      }
      continue;
    }
    if (event.kind === "task-failed") {
      const trace = activeByTask.get(event.task);
      if (trace !== undefined) {
        trace.finishedAt = event.time;
        trace.outcome = {
          kind: "failed",
          disposition: event.disposition,
          reason: "native_task_failed",
        };
        if (trace.checkpoint === null)
          trace.checkpoint = latestCheckpointByCell.get(trace.cell.id) ?? null;
        if (activeByCell.get(trace.cell.id) === trace)
          activeByCell.delete(trace.cell.id);
      }
    }
  }

  const byKey = new Map<Sha256Hex, NativeOperationSummary>();
  for (const trace of traces) {
    if (trace.finishedAt === null || trace.outcome === null) continue;
    const durationUs = trace.finishedAt - trace.startedAt;
    if (durationUs <= 0 || durationUs % TICK_MICROSECONDS !== 0) continue;
    const stepsValue = durationUs / TICK_MICROSECONDS;
    if (stepsValue > MAX_SUMMARY_STEPS) continue;
    const checkedSteps = stepCount(stepsValue);
    if (!checkedSteps.ok) continue;
    const events: RecordedNativeEvent[] = [];
    for (const rawEvent of trace.events) {
      const offsetUs = rawEvent.time - trace.startedAt;
      if (offsetUs <= 0 || offsetUs % TICK_MICROSECONDS !== 0) continue;
      const offsetSteps = offsetUs / TICK_MICROSECONDS;
      if (offsetSteps > checkedSteps.value) continue;
      events.push({ kind: rawEvent.kind, step: offsetSteps as StepCount });
    }
    events.sort((left, right) => {
      if (left.step !== right.step) return left.step - right.step;
      if (left.kind === right.kind) return 0;
      return left.kind === "pickup" ? -1 : 1;
    });
    const checkpoint =
      trace.checkpoint ??
      run.cells.find((entry) => entry.id === trace.cell.id)?.committed
        .checkpoint.digest ??
      null;
    if (checkpoint === null) continue;
    const outcome: SummaryOutcome =
      trace.outcome.kind === "completed"
        ? { kind: "completed", measurements: measurementsFromTrace(trace) }
        : trace.outcome;
    if (
      outcome.kind === "completed" &&
      !measurementsFit(trace.definition, outcome.measurements)
    )
      continue;
    const key = await nativeOperationSummaryKey({
      modelHash: trace.cell.modelHash,
      controllerSourceHash: trace.cell.controllerSourceHash,
      skill: trace.skill,
      parameters: trace.parameters,
    });
    const existing = byKey.get(key);
    if (
      existing !== undefined &&
      existing.outcome.kind === "completed" &&
      outcome.kind === "failed"
    )
      continue;
    byKey.set(key, {
      schemaVersion: NATIVE_OPERATION_SUMMARY_SCHEMA_VERSION,
      key,
      modelHash: trace.cell.modelHash,
      controllerSourceHash: trace.cell.controllerSourceHash,
      skill: trace.skill,
      parameters: trace.parameters,
      steps: checkedSteps.value,
      durationMicroseconds: durationUs as TickDuration,
      events,
      outcome,
      sourceCheckpointDigest: checkpoint,
      recordedAt,
    });
  }
  return [...byKey.values()];
}

function fallbackDurationSeconds(
  skill: SkillId,
  overrides?: Readonly<Partial<Record<string, number>>>,
): number {
  const custom = overrides?.[skill];
  if (typeof custom === "number" && Number.isFinite(custom) && custom > 0)
    return custom;
  return DECLARED_SKILL_SECONDS[skill] ?? DEFAULT_DECLARED_SKILL_SECONDS;
}

function fallbackMeasurements(
  definition: TaskDefinition | null,
): readonly Measurement[] {
  if (definition === null) return [];
  const measured = definition.outputs.filter(
    (output) =>
      output.kind === "measured-lot" || output.kind === "measured-exit",
  );
  if (measured.length === 0) return [];
  let remaining = 0;
  for (const input of definition.inputs) remaining += input.quantity.amount;
  const result: Measurement[] = [];
  for (const output of measured) {
    const amount = Math.min(remaining, output.bound.amount);
    remaining -= amount;
    const quantity = materialQuantity(amount, output.bound.unit);
    if (quantity === null) return [];
    result.push({
      measurement: output.measurement,
      quantity,
    });
  }
  return measurementsFit(definition, result) ? result : [];
}

function taskDefinitionForDispatch(
  scenario: CompiledScenario,
  dispatch: OperationDispatch,
): TaskDefinition | null {
  const slash = dispatch.task.lastIndexOf("/");
  if (slash < 0) return null;
  const key = dispatch.task.slice(slash + 1);
  const prefix = dispatch.task.slice(0, slash);
  const hash = prefix.lastIndexOf("#");
  const sourceId = hash < 0 ? prefix : prefix.slice(0, hash);
  const arrival = scenario.arrivals.find((entry) => entry.id === sourceId);
  if (arrival === undefined) return null;
  const workflow = scenario.workflows.find(
    (entry) => entry.id === arrival.workflow,
  );
  if (workflow === undefined) return null;
  return workflow.tasks.find((task) => task.key === key) ?? null;
}

type ActiveAttempt = {
  readonly dispatch: OperationDispatch;
  sequence: number;
  readonly segments: number[];
  attemptSteps: number;
  readonly totalSteps: number;
  readonly events: readonly RecordedNativeEvent[];
  readonly outcome: SummaryOutcome;
  readonly summaryKey: Sha256Hex | null;
  readonly verified: boolean;
};

type OpenCell = {
  readonly definition: PhysicalCellDefinition;
  checkpoint: CheckpointRef;
  slot: CarrierSlot;
  readonly prepared: Map<BoundaryId, BoundaryCandidate>;
  attempt: ActiveAttempt | null;
};

function recordedExecutionAdapter(
  scenario: CompiledScenario,
  bundle: ExecutionBundle,
  options: Readonly<{
    summaryStore: NativeOperationSummaryStore;
    declaredDurationsSeconds?: Readonly<Partial<Record<string, number>>>;
  }>,
): Readonly<{
  adapter: ExecutionAdapter;
  verifications(): readonly RecordedNativeTaskVerification[];
}> {
  const definitions = new Map<CellId, PhysicalCellDefinition>();
  for (const cell of scenario.cells) definitions.set(cell.id, cell);
  const cells = new Map<CellId, OpenCell>();
  const verifications: RecordedNativeTaskVerification[] = [];
  let counter = 0;

  function syntheticDigest(tag: string): Sha256Hex {
    counter += 1;
    const suffix = counter.toString(16).padStart(64 - tag.length, "0");
    return `${tag}${suffix}` as Sha256Hex;
  }

  function failure(
    code: ExecutionFailure["code"],
    detail: string,
  ): Result<never, ExecutionFailure> {
    return err({ code, detail });
  }

  const adapter: ExecutionAdapter = {
    bundle,

    open(cellId, start) {
      const definition = definitions.get(cellId);
      if (definition === undefined)
        return Promise.resolve(
          failure("unknown_cell", `No cell definition for ${cellId}`),
        );
      if (start.kind === "create" && start.modelHash !== definition.modelHash)
        return Promise.resolve(
          failure("incompatible_start", "The cell's model hash differs"),
        );
      const checkpoint: CheckpointRef =
        start.kind === "restore"
          ? start.checkpoint
          : {
              digest: syntheticDigest("a1000001"),
              byteLength: 64,
              step: ZERO_STEPS,
            };
      cells.set(cellId, {
        definition,
        checkpoint,
        slot: { kind: "inactive", generation: 0 },
        prepared: new Map(),
        attempt: null,
      });
      return Promise.resolve(ok(checkpoint));
    },

    async start(dispatch) {
      const cell = cells.get(dispatch.cellId);
      if (cell === undefined)
        return failure("unknown_cell", `Cell ${dispatch.cellId} is not open`);
      if (cell.attempt !== null)
        return failure("incompatible_start", "The cell is already executing");

      if (dispatch.purpose.kind === "recovery") {
        const steps = Math.max(
          1,
          Math.round(dispatch.purpose.handling / TICK_MICROSECONDS),
        );
        cell.attempt = {
          dispatch,
          sequence: 0,
          segments: [],
          attemptSteps: 0,
          totalSteps: steps,
          events: [{ kind: "carrier-removed", step: steps as StepCount }],
          outcome: { kind: "completed", measurements: [] },
          summaryKey: null,
          verified: false,
        };
        return ok({ kind: "started" });
      }

      const taskDef = taskDefinitionForDispatch(scenario, dispatch);
      const summaryKey = await nativeOperationSummaryKey({
        modelHash: cell.definition.modelHash,
        controllerSourceHash: cell.definition.controllerSourceHash,
        skill: dispatch.operation.skill,
        parameters: dispatch.operation.parameters,
      });
      const stored = await options.summaryStore.get(summaryKey);
      const summaryValid =
        stored !== null &&
        stored.key === summaryKey &&
        stored.modelHash === cell.definition.modelHash &&
        stored.controllerSourceHash === cell.definition.controllerSourceHash &&
        stored.skill === dispatch.operation.skill &&
        stored.parameters === dispatch.operation.parameters &&
        (stored.outcome.kind === "failed" ||
          taskDef === null ||
          measurementsFit(taskDef, stored.outcome.measurements));

      if (summaryValid && stored !== null) {
        verifications.push({
          taskId: dispatch.task,
          cellId: dispatch.cellId,
          skill: dispatch.operation.skill,
          modelHash: cell.definition.modelHash,
          summaryKey,
          status: "verified",
          provenance: stored.provenance ?? "browser_reported",
          reason: "stored_physics_summary",
          durationSeconds: stored.durationMicroseconds / 1_000_000,
          sourceCheckpointDigest: stored.sourceCheckpointDigest,
        });
        cell.attempt = {
          dispatch,
          sequence: 0,
          segments: [],
          attemptSteps: 0,
          totalSteps: stored.steps,
          events: stored.events,
          outcome: stored.outcome,
          summaryKey,
          verified: true,
        };
        return ok({ kind: "started" });
      }

      const fallbackSeconds = fallbackDurationSeconds(
        dispatch.operation.skill,
        options.declaredDurationsSeconds,
      );
      const totalSteps = Math.max(
        2,
        Math.round((fallbackSeconds * 1_000_000) / TICK_MICROSECONDS),
      );
      const hasNativeMove =
        taskDef?.carriers.some(
          (step) => step.kind === "move" && step.timing.kind === "native",
        ) ?? false;
      const fallbackEvents: RecordedNativeEvent[] = hasNativeMove
        ? [
            {
              kind: "pickup",
              step: Math.max(1, Math.floor(totalSteps / 3)) as StepCount,
            },
            { kind: "placement", step: totalSteps as StepCount },
          ]
        : [];
      verifications.push({
        taskId: dispatch.task,
        cellId: dispatch.cellId,
        skill: dispatch.operation.skill,
        modelHash: cell.definition.modelHash,
        summaryKey,
        status: "not_verified",
        provenance: null,
        reason: "no_stored_physics_summary",
        durationSeconds: (totalSteps * TICK_MICROSECONDS) / 1_000_000,
        sourceCheckpointDigest: null,
      });
      cell.attempt = {
        dispatch,
        sequence: 0,
        segments: [],
        attemptSteps: 0,
        totalSteps,
        events: fallbackEvents,
        outcome: {
          kind: "completed",
          measurements: fallbackMeasurements(taskDef),
        },
        summaryKey,
        verified: false,
      };
      return ok({ kind: "started" });
    },

    advance(attempt, allowance) {
      const cell = cells.get(attempt.cellId);
      if (cell === undefined)
        return Promise.resolve(
          failure("unknown_cell", `Cell ${attempt.cellId} is not open`),
        );
      const active = cell.attempt;
      if (active === null || active.dispatch.attemptId !== attempt.attemptId)
        return Promise.resolve(
          failure("incompatible_start", "The cell runs another attempt"),
        );

      const start = active.attemptSteps;
      let nextEventStep = active.totalSteps;
      for (const event of active.events) {
        if (event.step > start && event.step < nextEventStep) {
          nextEventStep = event.step;
        }
      }
      const target = Math.min(
        start + allowance,
        nextEventStep,
        active.totalSteps,
      );
      const delta = target - start;
      const events: NativeEvent[] = [];
      for (const event of active.events) {
        if (event.step !== target) continue;
        events.push({
          kind: event.kind,
          step: target as StepCount,
          controllerSequence: events.length,
        });
      }
      if (target === active.totalSteps && active.outcome.kind === "failed") {
        events.push({
          kind: "failure",
          step: target as StepCount,
          controllerSequence: events.length,
          disposition: active.outcome.disposition,
          reason: active.outcome.reason,
        });
      }

      const predecessor = cell.checkpoint.digest;
      const nextCellStep = (cell.checkpoint.step + delta) as StepCount;
      const checkpoint: CheckpointRef = {
        digest: syntheticDigest("a2000001"),
        byteLength: 64,
        step: nextCellStep,
      };
      const recording = JSON.stringify({
        kind: "recorded-segment",
        verified: active.verified,
        summaryKey: active.summaryKey,
        steps: { start, end: target },
      });
      const sequence = active.sequence;
      const segment: Segment = {
        runId: attempt.runId,
        executionId: attempt.executionId,
        cellId: attempt.cellId,
        attemptId: attempt.attemptId,
        kind: "segment",
        sequence,
        predecessor,
        steps: { start: start as StepCount, end: target as StepCount },
        bundle: bundle.id,
        modelHash: cell.definition.modelHash,
        events,
        recording: {
          digest: syntheticDigest("a4000001"),
          byteLength: recording.length,
        },
        checkpoint,
      };
      const digest = syntheticDigest("a3000001");
      cell.checkpoint = checkpoint;
      active.attemptSteps = target;
      active.segments.push(sequence);
      active.sequence += 1;

      if (target === active.totalSteps) {
        const terminalHead = {
          runId: attempt.runId,
          executionId: attempt.executionId,
          cellId: attempt.cellId,
          attemptId: attempt.attemptId,
          kind: "terminal" as const,
          sequence: active.segments.length,
          steps: target as StepCount,
          segments: [...active.segments],
        };
        const terminal: Terminal =
          active.outcome.kind === "completed"
            ? {
                ...terminalHead,
                outcome: "completed",
                checkpoint,
                measurements: active.outcome.measurements,
              }
            : {
                ...terminalHead,
                outcome: "failed",
                disposition: active.outcome.disposition,
                checkpoint,
              };
        cell.attempt = null;
        return Promise.resolve(
          ok<AdvanceResult>({
            stop: active.outcome.kind === "completed" ? "completed" : "failure",
            segment,
            digest,
            recording,
            terminal,
          }),
        );
      }

      return Promise.resolve(
        ok<AdvanceResult>({
          stop: events.length > 0 ? "event" : "allowance",
          segment,
          digest,
          recording,
        }),
      );
    },

    rest(cellId, predecessor, steps, stopAtHold) {
      const cell = cells.get(cellId);
      if (cell === undefined)
        return Promise.resolve(
          failure("unknown_cell", `Cell ${cellId} is not open`),
        );
      if (cell.checkpoint.digest !== predecessor)
        return Promise.resolve(
          failure("incompatible_start", "Rest predecessor differs"),
        );
      const canSettle = cell.definition.holdModel !== null;
      const delta = stopAtHold && canSettle ? 1 : canSettle ? 1 : steps;
      const startStep = cell.checkpoint.step;
      const endStep = (startStep + delta) as StepCount;
      const checkpoint: CheckpointRef = {
        digest: syntheticDigest("a5000001"),
        byteLength: 64,
        step: endStep,
      };
      cell.checkpoint = checkpoint;
      return Promise.resolve(
        ok({
          cellId,
          predecessor,
          checkpoint,
          recording: {
            kind: "idle",
            cellId,
            predecessor,
            checkpoint: checkpoint.digest,
            steps: { start: startStep, end: endStep },
            content: "{}",
          },
          settled:
            cell.definition.holdModel === null
              ? null
              : {
                  model: cell.definition.holdModel,
                  support: "recorded-rest",
                  qualified: RECORDED_HOLD_QUALIFIED_MICROSECONDS,
                },
        }),
      );
    },

    prepareBoundary(request) {
      const cell = cells.get(request.cellId);
      if (cell === undefined)
        return Promise.resolve(
          failure("unknown_cell", `Cell ${request.cellId} is not open`),
        );
      if (cell.checkpoint.digest !== request.predecessor)
        return Promise.resolve(
          failure("boundary_rejected", "Boundary predecessor differs"),
        );
      const nextSlot =
        request.operation.kind === "admission"
          ? activateSlot(request.slot, request.operation.carrier)
          : deactivateSlot(request.slot, request.operation.carrier);
      if (!nextSlot.ok)
        return Promise.resolve(
          failure("boundary_rejected", `Slot error: ${nextSlot.error.code}`),
        );
      const checkpoint: CheckpointRef = {
        digest: syntheticDigest("a6000001"),
        byteLength: 64,
        step: cell.checkpoint.step,
      };
      const candidate: BoundaryCandidate = {
        boundary: request.boundary,
        cellId: request.cellId,
        predecessor: request.predecessor,
        checkpoint,
        slot: nextSlot.value,
        recording: {
          kind: request.operation.kind,
          cellId: request.cellId,
          predecessor: request.predecessor,
          checkpoint: checkpoint.digest,
          step: checkpoint.step,
          content: "{}",
        },
        digest: syntheticDigest("a7000001"),
      };
      cell.prepared.set(request.boundary, candidate);
      return Promise.resolve(ok(candidate));
    },

    commitBoundary(candidate) {
      const cell = cells.get(candidate.cellId);
      if (cell === undefined)
        return Promise.resolve(
          failure("unknown_cell", `Cell ${candidate.cellId} is not open`),
        );
      cell.prepared.delete(candidate.boundary);
      cell.checkpoint = candidate.checkpoint;
      cell.slot = candidate.slot;
      return Promise.resolve(ok(candidate.checkpoint));
    },

    discardBoundary(candidate) {
      const cell = cells.get(candidate.cellId);
      if (cell === undefined)
        return Promise.resolve(
          failure("unknown_cell", `Cell ${candidate.cellId} is not open`),
        );
      cell.prepared.delete(candidate.boundary);
      return Promise.resolve(ok(cell.checkpoint));
    },

    exportCheckpoint(cellId) {
      const cell = cells.get(cellId);
      if (cell === undefined)
        return Promise.resolve(
          failure("unknown_cell", `Cell ${cellId} is not open`),
        );
      return Promise.resolve(
        ok({
          checkpoint: cell.checkpoint,
          content: canonicalJson(cell.checkpoint),
        }),
      );
    },

    dispose(cellId) {
      cells.delete(cellId);
      return Promise.resolve(ok(null));
    },
  };

  return {
    adapter,
    verifications: () => verifications,
  };
}

function summarizeBottlenecks(
  resources: readonly ResourceUsage[],
): readonly BottleneckSummary[] {
  return resources
    .filter(
      (usage) =>
        usage.claimedShare !== null &&
        usage.claimedShare > 0 &&
        usage.capacityUnitSeconds > 0,
    )
    .map((usage) => ({
      resource: String(usage.resource),
      capacity: usage.capacity,
      claimedShare: Math.round((usage.claimedShare ?? 0) * 1000) / 1000,
      occupiedSeconds: Math.round(usage.occupiedUnitSeconds * 10) / 10,
    }))
    .sort((left, right) => right.claimedShare - left.claimedShare)
    .slice(0, 5);
}

async function recordedExecutionBundle(
  scenario: CompiledScenario,
): Promise<ExecutionBundle> {
  const cellSeed = scenario.cells.map((cell) => ({
    id: cell.id,
    modelHash: cell.modelHash,
    controllerSourceHash: cell.controllerSourceHash,
  }));
  const engineHash = (await sha256Hex(
    canonicalJson({ kind: "recorded-executor", version: 1 }),
  )) as Sha256Hex;
  const controllerSourceHash =
    scenario.cells[0]?.controllerSourceHash ?? engineHash;
  const controllerHash = (await sha256Hex(
    canonicalJson({ kind: "recorded-controller", cells: cellSeed }),
  )) as Sha256Hex;
  const runtimeHash = (await sha256Hex(
    canonicalJson({ kind: "recorded-runtime", version: 1 }),
  )) as Sha256Hex;
  const id = (await sha256Hex(
    canonicalJson({
      backend: "headless",
      protocolVersion: HOST_PROTOCOL_VERSION,
      checkpointSchemaVersion: CELL_CHECKPOINT_SCHEMA_VERSION,
      engineHash,
      controllerSourceHash,
      controllerHash,
      runtimeHash,
    }),
  )) as Sha256Hex;
  return {
    id,
    backend: "headless",
    protocolVersion: HOST_PROTOCOL_VERSION,
    checkpointSchemaVersion: CELL_CHECKPOINT_SCHEMA_VERSION,
    engineHash,
    controllerSourceHash,
    controllerHash,
    runtimeHash,
  };
}

/**
 * Runs a compiled production scenario headlessly using the recorded executor.
 * Native tasks use stored Step 4 operation summaries when available and fall
 * back to declared durations marked `not_verified` when no summary is stored.
 */
export async function runRecordedSchedule(
  scenario: CompiledScenario,
  options: RecordedScheduleOptions = {},
): Promise<Result<RecordedScheduleReport, RecordedScheduleError>> {
  let horizon = scenario.limits.horizon;
  if (options.horizonSeconds !== undefined && options.horizonSeconds !== null) {
    const requested = Math.round(options.horizonSeconds * 1_000_000);
    if (
      !Number.isSafeInteger(requested) ||
      requested < TICK_MICROSECONDS ||
      requested > MAX_LOGICAL_MICROSECONDS
    ) {
      return err({ kind: "engine", detail: "Invalid horizonSeconds value" });
    }
    const parsedHorizon = logicalTime(
      requested - (requested % TICK_MICROSECONDS),
    );
    if (!parsedHorizon.ok) {
      return err({ kind: "engine", detail: "Invalid horizonSeconds grid" });
    }
    horizon = parsedHorizon.value;
  }

  // Cells without a hold model receive a recorded-rest hold model inside this
  // in-memory recorded run so idle intervals settle in one step.
  const preparedScenario: CompiledScenario = {
    ...scenario,
    limits: { ...scenario.limits, horizon },
    cells: scenario.cells.map((cell) =>
      cell.holdModel === null
        ? { ...cell, holdModel: RECORDED_HOLD_MODEL }
        : cell,
    ),
  };

  const admitted = await admitScenario(preparedScenario);
  if (!admitted.ok) return err({ kind: "admission", problems: admitted.error });

  const bundle =
    admitted.value.scenario.cells.length > 0
      ? await recordedExecutionBundle(admitted.value.scenario)
      : null;
  const execution =
    bundle === null
      ? null
      : recordedExecutionAdapter(admitted.value.scenario, bundle, {
          summaryStore: options.summaryStore ?? EMPTY_SUMMARY_STORE,
          declaredDurationsSeconds: options.declaredDurationsSeconds,
        });

  const opened: OpenedCell[] = [];
  if (execution !== null) {
    for (const cell of admitted.value.scenario.cells) {
      const result = await execution.adapter.open(cell.id, {
        kind: "create",
        modelHash: cell.modelHash,
      });
      if (!result.ok) {
        return err({
          kind: "engine",
          detail: `Failed to open recorded cell ${cell.id}: ${result.error.detail}`,
        });
      }
      opened.push({ cell: cell.id, checkpoint: result.value });
    }
  }

  const runId = authoredId(
    "run",
    `recorded-${admitted.value.digest.slice(0, 16)}`,
  ) as RunId;
  const executionId = authoredId("execution", "recorded-1") as ExecutionId;
  const hostSession = authoredId(
    "host-session",
    "recorded-host",
  ) as HostSessionId;

  const started = startRun(
    admitted.value,
    {
      runId,
      executionId,
      hostSession,
      bundle: bundle?.id ?? null,
      parent: null,
    },
    opened,
  );
  if (!started.ok) {
    return err({
      kind: "engine",
      detail: `Failed to start run: ${started.error.code}`,
    });
  }

  const maxTurns = options.maxTurns ?? DEFAULT_MAX_TURNS;
  const inspectionOutcome = options.inspectionOutcome ?? "accept";
  const assumedInspections: AssumedInspection[] = [];
  let turns = 0;
  let turnLimited = false;
  let run = started.value;

  const noopAdapter: ExecutionAdapter =
    execution?.adapter ??
    ({
      bundle: await recordedExecutionBundle(admitted.value.scenario),
      open: () =>
        Promise.resolve(
          err({ code: "unknown_cell", detail: "Scenario has no cells" }),
        ),
      start: () =>
        Promise.resolve(
          err({ code: "unknown_cell", detail: "Scenario has no cells" }),
        ),
      advance: () =>
        Promise.resolve(
          err({ code: "unknown_cell", detail: "Scenario has no cells" }),
        ),
      rest: () =>
        Promise.resolve(
          err({ code: "unknown_cell", detail: "Scenario has no cells" }),
        ),
      prepareBoundary: () =>
        Promise.resolve(
          err({ code: "unknown_cell", detail: "Scenario has no cells" }),
        ),
      commitBoundary: () =>
        Promise.resolve(
          err({ code: "unknown_cell", detail: "Scenario has no cells" }),
        ),
      discardBoundary: () =>
        Promise.resolve(
          err({ code: "unknown_cell", detail: "Scenario has no cells" }),
        ),
      exportCheckpoint: () =>
        Promise.resolve(
          err({ code: "unknown_cell", detail: "Scenario has no cells" }),
        ),
      dispose: () => Promise.resolve(ok(null)),
    } satisfies ExecutionAdapter);

  try {
    for (;;) {
      const driven = await driveRun(run, noopAdapter, horizon, {
        segment: () => Promise.resolve(),
        cellRecording: () => Promise.resolve(),
        yield: () => {
          turns += 1;
          if (turns > maxTurns) {
            turnLimited = true;
            return true;
          }
          return false;
        },
      });
      if (!driven.ok) return err({ kind: "host", failure: driven.error });
      run = driven.value.run;
      if (driven.value.yielded) break;
      if (run.status.kind === "awaiting-inspection") {
        const task = run.status.task;
        const lots = inspectionLots(run, task);
        if (lots === null) {
          return err({
            kind: "engine",
            detail: `Inspection lots unavailable for task ${task}`,
          });
        }
        const outcome =
          typeof inspectionOutcome === "function"
            ? inspectionOutcome(task, assumedInspections.length)
            : inspectionOutcome;
        const submitted = submitCommand(run, {
          commandId: authoredId(
            "command",
            `recorded-inspection-${assumedInspections.length + 1}`,
          ),
          runId: run.identity.runId,
          executionId: run.identity.executionId,
          hostSession: run.identity.hostSession,
          expectedControlRevision: run.position.controlRevision,
          kind: "inspect",
          task,
          definition: run.definition.digest,
          lots,
          outcome,
          note: "Recorded schedule assumption",
        });
        if (submitted.receipt.status === "rejected") {
          return err({
            kind: "engine",
            detail: `Inspection rejected for ${task}: ${submitted.receipt.reason}`,
          });
        }
        assumedInspections.push({
          task,
          outcome,
          atSeconds: run.position.time / 1_000_000,
        });
        run = submitted.run;
        continue;
      }
      break;
    }
  } finally {
    if (execution !== null) {
      for (const cell of admitted.value.scenario.cells) {
        await execution.adapter.dispose(cell.id);
      }
    }
  }

  const results = runResults(run, { after: null, through: run.position.time });
  const view = executionView(run);
  const completedAtSeconds = run.position.time / 1_000_000;
  const horizonSeconds = horizon / 1_000_000;
  const deadlineSeconds = options.deadlineSeconds ?? null;
  const meetsDeadline =
    deadlineSeconds === null
      ? null
      : run.status.kind === "completed" &&
        completedAtSeconds <= deadlineSeconds;
  const deadlineMarginSeconds =
    deadlineSeconds === null ? null : deadlineSeconds - completedAtSeconds;
  const tasks = execution?.verifications() ?? [];
  const verifiedNativeTasks = tasks.filter(
    (item) => item.status === "verified",
  ).length;
  const unverifiedNativeTasks = tasks.length - verifiedNativeTasks;
  const summaryKeysUsed = [
    ...new Set(
      tasks
        .filter((item) => item.status === "verified")
        .map((item) => item.summaryKey),
    ),
  ];

  return ok({
    status: run.status.kind,
    limitReached: turnLimited
      ? "turns"
      : run.status.kind === "stopped-at-limit"
        ? run.status.limit
        : null,
    completedAtSeconds,
    horizonSeconds,
    deadlineSeconds,
    meetsDeadline,
    deadlineMarginSeconds,
    ordersCompleted: results.ordersCompleted,
    ordersTotal: results.orders.length,
    reported: results.reported,
    bottlenecks: summarizeBottlenecks(results.resources),
    verification: {
      verifiedNativeTasks,
      unverifiedNativeTasks,
      unverifiedBanner: unverifiedPhysicsBanner(unverifiedNativeTasks),
      tasks,
      summaryKeysUsed,
      assumedInspections,
    },
    results,
    view,
    scenario: admitted.value.scenario,
  });
}
