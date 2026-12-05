// The floor shift as a run of the engine. The engine decides each start, each
// baker and each bake cycle. This module shows that run in the shape that the
// floor views read (`Run`): tasks, waits, oven cycles and checkpoints. The
// wait reasons come from the rules that the schedule planner also uses
// (`schedule-rules.ts`); a rule here decides no start.
import type { Settings, StationId } from "@kiji-kinetics/bakery-model/bakery";
import { assertNever } from "@kiji-kinetics/std";
import { admitScenario, type AdmissionProblem } from "../../admission.ts";
import { advanceRun, startRun, type EngineError } from "../../engine.ts";
import type { AcceptedEvent } from "../../events.ts";
import { authoredId } from "../../identity.ts";
import { err, ok, type Result } from "../../result.ts";
import type { RunState } from "../../state.ts";
import { compileFinancier } from "./financier.ts";
import { absentBaker } from "./run-faults.ts";
import { resolveFinancierRun } from "./schedule.ts";
import {
  route,
  station,
  transferTiming,
  type Point,
  type ScheduleSpatialLayout,
} from "./schedule-layout.ts";
import {
  advanceWork,
  batchStep,
  isPending,
  notComplete,
  numeric,
  readyForOven,
  runLedger,
  startBakeCycle,
  unloadingOven,
  workId,
  isBakingStep,
  loadedOvenWait,
  manualTaskRule,
  manualWait,
  ovenEntryWait,
  priority,
  runModel,
  stationCapacity,
  stationFullWait,
  workerWait,
  type WaitCause,
} from "./schedule-rules.ts";
import { resolved } from "./schedule-types.ts";
import type {
  BakeryTask,
  FinancierRunInput,
  HumanId,
  OvenState,
  Run,
  RunData,
  ScheduleVariant,
  SimulationStep,
  Step,
  UnresolvedWait,
  Wait,
  Work,
} from "./schedule-types.ts";

export type FloorRunError =
  | Readonly<{
      code: "scenario_not_admitted";
      problems: readonly AdmissionProblem[];
    }>
  | Readonly<{ code: "engine_refused"; error: EngineError }>
  /** The engine run and the floor rules disagree; the view shows neither. */
  | Readonly<{
      code: "view_mismatch";
      time: number;
      batch: string;
      detail: string;
    }>;

/** A floor run and the moments at which a view of it changes. */
type FloorRun = Readonly<{
  run: Run;
  steps: readonly SimulationStep[];
}>;

const FLOOR_IDENTITY = {
  runId: authoredId("run", "floor"),
  executionId: authoredId("execution", "floor"),
  hostSession: authoredId("host-session", "floor"),
  bundle: null,
  parent: null,
} as const;

/** Runs the floor shift on the engine and returns the view of that run. */
export async function floorRun(
  input: FinancierRunInput,
): Promise<Result<FloorRun, FloorRunError>> {
  const admitted = await admitScenario(await compileFinancier(input));
  if (!admitted.ok)
    return err({ code: "scenario_not_admitted", problems: admitted.error });
  const started = startRun(admitted.value, FLOOR_IDENTITY, []);
  if (!started.ok) return err({ code: "engine_refused", error: started.error });
  return floorView(
    input,
    advanceRun(started.value, admitted.value.scenario.limits.horizon),
  );
}

/** Runs the floor shift of `settings` on `layout`; null is the built-in one. */
export async function floorShiftRun(
  settings: Settings,
  variant: ScheduleVariant,
  layout: ScheduleSpatialLayout | null,
): Promise<Result<Run, FloorRunError>> {
  return runOf(await floorRun(resolveFinancierRun(settings, variant, layout)));
}

/**
 * The input of a floor run. A run carries its whole input, so an undo entry
 * or a pinned comparison keeps this value and not the run.
 */
export function floorRunInput(run: Run): FinancierRunInput {
  if (run.source !== "financier")
    throw new Error("Only a floor run has a floor input");
  return {
    [resolved]: true,
    source: "financier",
    fingerprint: null,
    settings: run.settings,
    variant: run.variant,
    faults: run.faults,
    unit: run.unit,
    manualTasks: run.manualTasks,
    batches: run.batches,
    resources: run.resources,
    stationResources: run.stationResources,
    workcellResources: run.workcellResources,
    workcells: [],
    ...(run.layout === undefined ? {} : { layout: run.layout }),
  };
}

/** Runs a floor input again, for example from an undo entry. */
export async function rerunFloor(
  input: FinancierRunInput,
): Promise<Result<Run, FloorRunError>> {
  return runOf(await floorRun(input));
}

function runOf(
  result: Result<FloorRun, FloorRunError>,
): Result<Run, FloorRunError> {
  return result.ok ? ok(result.value.run) : result;
}

/** A floor run error as one English sentence for a notice. */
export function floorRunErrorText(error: FloorRunError): string {
  switch (error.code) {
    case "scenario_not_admitted":
      return `The engine did not admit the floor shift (${error.problems[0]?.code ?? "no reason"}).`;
    case "engine_refused":
      return `The engine refused the floor shift (${error.error.code}).`;
    case "view_mismatch":
      return `The floor view does not match the engine run at ${error.time} s: ${error.detail}.`;
    default:
      return assertNever(error, "Unexpected floor run error");
  }
}

/** What the engine recorded for one task, in seconds. */
type TaskRecord = {
  started: number;
  completed: number | null;
  assignment: Readonly<{
    worker: HumanId;
    from: string;
    arrivesAt: number;
    completesAt: number;
  }> | null;
};

function seconds(microseconds: number): number {
  return microseconds / 1_000_000;
}

function taskRecords(
  events: readonly AcceptedEvent[],
): ReadonlyMap<string, TaskRecord> {
  const records = new Map<string, TaskRecord>();
  const assignments = new Map<string, TaskRecord["assignment"]>();
  for (const event of events) {
    switch (event.kind) {
      case "worker-assigned":
        assignments.set(event.task, {
          worker: event.worker as string as HumanId,
          from: event.from,
          arrivesAt: seconds(event.arrivesAt),
          completesAt: seconds(event.completesAt),
        });
        break;
      case "task-started":
        records.set(event.task, {
          started: seconds(event.time),
          completed: null,
          assignment: assignments.get(event.task) ?? null,
        });
        break;
      case "task-completed": {
        const record = records.get(event.task);
        if (record !== undefined) record.completed = seconds(event.time);
        break;
      }
      default:
        break;
    }
  }
  return records;
}

function engineTask(batch: string, step: Step, from: StationId | null): string {
  const key =
    step.kind === "process"
      ? step.operation
      : `transfer-${from}-${step.station}`;
  return `batch-${batch}#0/${key}`;
}

function mismatch(
  time: number,
  batch: string,
  detail: string,
): Result<never, FloorRunError> {
  return err({ code: "view_mismatch", time, batch, detail });
}

function isAttended(step: Step): boolean {
  return step.kind === "transfer" || (step.kind === "process" && step.attended);
}

/**
 * Shows a finished engine run as a floor run. It walks the same moments as the
 * schedule planner, so that a wait has the same parts and the same reason.
 */
export function floorView(
  input: FinancierRunInput,
  engine: RunState,
): Result<FloorRun, FloorRunError> {
  const { settings, variant, layout } = input;
  const model = runModel(input);
  const records = taskRecords(engine.events);
  const starts = [...records.values()].map(startedAt).sort(numeric);
  const work: Work[] = input.batches.map(pendingWork);
  const ledger = runLedger();
  const {
    intervals,
    completions,
    reservations,
    checkpoints,
    cycles,
    taskEvents,
    completedTasks,
  } = ledger;
  const unresolvedWaits: UnresolvedWait[] = [];
  const steps: SimulationStep[] = [];
  let emittedEvents = 0;
  let oven: OvenState = { kind: "idle" };
  const horizon = settings.horizonMinutes * 60;

  function origin(from: string): Point {
    for (const resource of input.resources)
      if (from === `${resource.id}-start`) return resource.start;
    return station(from as StationId, layout).handoff;
  }

  let time = 0;
  while (true) {
    for (const item of work) {
      if (item.state.kind !== "running") continue;
      const task = item.state.task;
      if (task.kind === "transfer" && time === task.pickup) {
        reservations.get(task.from)!.delete(item.batch.id);
        taskEvents.push({ kind: "picked-up", time, task });
      }
      if (task.end > time) continue;
      if (task.kind !== "process" && task.kind !== "transfer")
        throw new Error("A floor run has only processes and transfers");
      taskEvents.push({
        kind: "completed",
        time,
        task,
        evidence: { source: "assumed-simulation", bakeryTaskId: task.id, time },
      });
      completedTasks.add(task.id);
      advanceWork(ledger, item, task.station, time);
    }
    const ovenOccupants = reservations.get("bake")!;
    if (oven.kind === "baking" && time >= oven.end)
      oven = { kind: "unloading" };
    if (
      oven.kind === "unloading" &&
      ovenOccupants.size === 0 &&
      !work.some(unloadingOven)
    )
      oven = { kind: "idle" };
    const data: RunData = {
      ...model,
      taskEvents,
      nativeHolds: [],
      handlingFailures: [],
      nativeReservations: [],
      unresolvedWaits,
      intervals,
      cycles,
      completions,
      events: [...checkpoints].filter(notAfter.bind(null, time)).sort(numeric),
      end: time,
    };
    const unfinished = work.filter(notComplete).map(workId);
    if (unfinished.length === 0 || time === horizon) {
      steps.push({ time, events: taskEvents.slice(emittedEvents) });
      const run: Run =
        unfinished.length === 0
          ? { ...data, kind: "complete" }
          : { ...data, kind: "horizon", unfinished };
      return settled(run, steps, engine);
    }
    const waiting: (WaitCause &
      Pick<Wait, "batch" | "location" | "station">)[] = [];
    const absent = absentBaker(input.faults, time);
    for (const item of work.filter(isPending).sort(priority)) {
      if (item.state.kind !== "pending" || item.batch.release > time) continue;
      const { index, location } = item.state;
      const batch = item.batch.id;
      const step = batchStep(item.batch, index);
      if (step.kind !== "process" && step.kind !== "transfer")
        throw new Error("A floor run has only processes and transfers");
      const destination = step.station;
      const occupied = reservations.get(destination)!;
      const resource = input.stationResources.find(
        hasStation.bind(null, destination),
      );
      if (resource === undefined)
        throw new Error(`Missing station resource ${destination}`);
      const manual = manualTaskRule(input.manualTasks, batch, step, location);
      const record = records.get(engineTask(batch, step, location));
      const startsNow = record !== undefined && record.started === time;
      if (record !== undefined && record.started < time)
        return mismatch(time, batch, "The view missed an engine start");
      const held = manualWait(manual, time, completedTasks);
      if (isBakingStep(step)) {
        if (held !== null) {
          if (startsNow)
            return mismatch(time, batch, "The engine started a held bake");
          waiting.push({ batch, location, station: destination, ...held });
        }
        continue;
      }
      const cause =
        held ??
        (destination === "bake"
          ? ovenEntryWait(oven, { settings, variant }, time)
          : null) ??
        stationFullWait(
          destination,
          occupied,
          batch,
          stationCapacity(resource, settings),
        );
      if (!startsNow) {
        const shown =
          cause ??
          (isAttended(step)
            ? workerWait(step, manual, absent, input.faults.outage?.end ?? time)
            : null);
        if (shown === null)
          return mismatch(time, batch, "The engine holds a free task");
        waiting.push({ batch, location, station: destination, ...shown });
        continue;
      }
      if (cause !== null)
        return mismatch(time, batch, `The engine started past: ${cause.label}`);
      let task: BakeryTask;
      const assignment = record.assignment;
      if (step.kind === "transfer") {
        if (assignment === null || location === null)
          return mismatch(time, batch, "A transfer has no baker or no source");
        const timing = transferTiming(settings, location, destination, layout);
        const pickupStart = assignment.arrivesAt;
        task = {
          id: `batch:${batch}:transfer:${location}:${destination}`,
          kind: "transfer",
          batch,
          station: destination,
          from: location,
          start: time,
          pickupStart,
          pickup: pickupStart + timing.pickupAfter,
          loadedEnd: pickupStart + timing.loadedEndAfter,
          end: assignment.completesAt,
          attended: true,
          executor: assignment.worker,
          emptyRoute: route(
            origin(assignment.from),
            station(location, layout).handoff,
            layout,
          ),
          route: route(
            station(location, layout).handoff,
            station(destination, layout).handoff,
            layout,
          ),
        };
        checkpoints.add(task.pickup);
        checkpoints.add(task.loadedEnd);
      } else if (step.attended) {
        if (assignment === null)
          return mismatch(time, batch, "An attended step has no baker");
        task = {
          id: `batch:${batch}:process:${step.operation}`,
          kind: "process",
          batch,
          station: destination,
          operation: step.operation,
          start: time,
          arrival: assignment.arrivesAt,
          end: assignment.completesAt,
          attended: true,
          executor: assignment.worker,
          emptyRoute: route(
            origin(assignment.from),
            station(destination, layout).handoff,
            layout,
          ),
        };
        checkpoints.add(task.arrival);
      } else {
        task = {
          id: `batch:${batch}:process:${step.operation}`,
          kind: "process",
          batch,
          station: destination,
          operation: step.operation,
          start: time,
          arrival: time,
          end: record.completed ?? time + settings[step.operation] * 60,
          attended: false,
        };
      }
      occupied.add(batch);
      if (destination === "bake" && oven.kind === "idle")
        oven = { kind: "loading", closeAt: time + settings.loadWindow * 60 };
      intervals.push(task);
      taskEvents.push({ kind: "started", time, task });
      checkpoints.add(time);
      checkpoints.add(task.end);
      item.state = { kind: "running", index, task };
    }
    const readyToBake = work.filter(readyForOven).sort(priority);
    const baking = readyToBake.filter(bakeStartsAt.bind(null, records, time));
    if (baking.length > 0) {
      if (baking.length !== readyToBake.length || oven.kind !== "loading")
        return mismatch(time, baking[0]!.batch.id, "A bake cycle is not whole");
      const first = records.get(`batch-${baking[0]!.batch.id}#0/bake`);
      oven = startBakeCycle(
        ledger,
        readyToBake,
        settings.traysPerBatch,
        time,
        first?.completed ?? time + settings.bake * 60,
      );
    }
    for (const item of readyToBake) {
      if (item.state.kind !== "pending") continue;
      waiting.push({
        batch: item.batch.id,
        location: "bake",
        station: "bake",
        ...loadedOvenWait({ settings, variant }, time),
      });
    }
    steps.push({ time, events: taskEvents.slice(emittedEvents) });
    emittedEvents = taskEvents.length;
    const future: number[] = [];
    if (oven.kind === "loading" && oven.closeAt > time)
      future.push(oven.closeAt);
    const nextStart = starts.find(after.bind(null, time));
    if (nextStart !== undefined) future.push(nextStart);
    for (const item of work) {
      if (item.batch.release > time) future.push(item.batch.release);
      if (item.state.kind === "running") {
        const task = item.state.task;
        future.push(task.end);
        if (task.kind === "transfer" && task.pickup > time)
          future.push(task.pickup);
      }
      if (item.state.kind === "pending") {
        const manual = manualTaskRule(
          input.manualTasks,
          item.batch.id,
          batchStep(item.batch, item.state.index),
          item.state.location,
        );
        if (manual !== null && manual.earliestStartSeconds > time)
          future.push(manual.earliestStartSeconds);
      }
    }
    if (variant === "outage")
      for (const boundary of [
        settings.outageStart * 60,
        settings.outageEnd * 60,
      ])
        if (boundary > time) future.push(boundary);
    if (future.length === 0) {
      for (const entry of waiting) unresolvedWaits.push({ ...entry, time });
      return settled({ ...data, kind: "blocked", unfinished }, steps, engine);
    }
    const next = Math.min(horizon, ...future);
    for (const entry of waiting)
      intervals.push({
        kind: "wait",
        batch: entry.batch,
        station: entry.station,
        start: time,
        end: next,
        location: entry.location,
        reason: entry.reason,
        label: entry.label,
      });
    checkpoints.add(next);
    time = next;
  }
}

/** The view must end as the engine run ended. */
function settled(
  run: Run,
  steps: readonly SimulationStep[],
  engine: RunState,
): Result<FloorRun, FloorRunError> {
  const expected =
    engine.status.kind === "completed"
      ? "complete"
      : engine.status.kind === "stopped-at-limit"
        ? "horizon"
        : engine.status.kind === "blocked"
          ? "blocked"
          : null;
  if (expected !== run.kind)
    return mismatch(
      run.end,
      run.unfinished?.[0] ?? "",
      `The engine run is ${engine.status.kind}; the view is ${run.kind}`,
    );
  return ok({ run, steps });
}

function startedAt(record: TaskRecord): number {
  return record.started;
}

function pendingWork(batch: Work["batch"]): Work {
  return { batch, state: { kind: "pending", index: 0, location: null } };
}

function bakeStartsAt(
  records: ReadonlyMap<string, TaskRecord>,
  time: number,
  item: Work,
): boolean {
  return records.get(`batch-${item.batch.id}#0/bake`)?.started === time;
}

function hasStation(id: StationId, resource: Readonly<{ id: StationId }>) {
  return resource.id === id;
}

function after(time: number, value: number): boolean {
  return value > time;
}

function notAfter(end: number, time: number): boolean {
  return time <= end;
}
