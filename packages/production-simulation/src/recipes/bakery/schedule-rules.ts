// The rules that the schedule planner and the floor view of an engine run
// share: the order of the batches, the manual task rules and the reason that a
// batch waits. A rule here decides no start; it names what a run shows.
import type { ProductionManualTask } from "@kiji-kinetics/bakery-model/bakery-production-scenario";
import type { Settings, StationId } from "@kiji-kinetics/bakery-model/bakery";
import { assertNever, compareCodePoints } from "@kiji-kinetics/std";
import { outageResourceName } from "./run-faults.ts";
import { staffRoleProfileFor, stationZone } from "./kitchen-zones.ts";
import { station, stationLabel, stations } from "./schedule-layout.ts";
import type { Point, ResolvedScheduleLayout } from "./schedule-layout.ts";
import { clock, outageAt } from "./schedule-queries.ts";
import type {
  BatchProcedure,
  HumanId,
  Interval,
  OvenCycle,
  OvenState,
  Process,
  ResolvedRunInput,
  Run,
  RunModel,
  StationResource,
  Step,
  TaskEvent,
  Wait,
  Work,
} from "./schedule-types.ts";

/** Why a batch waits, as a wait interval shows it. */
export type WaitCause = Pick<Wait, "reason" | "label">;

export function isBakingStep(step: Step): boolean {
  return step.kind === "process" && step.operation === "bake";
}

export function batchStep(batch: BatchProcedure, index: number): Step {
  const step = batch.steps[index];
  if (step === undefined)
    throw new Error(`Missing step ${index} for batch ${batch.id}`);
  return step;
}

/** The order in which waiting batches get a station, a baker and the oven. */
export function priority(a: Work, b: Work): number {
  return (
    a.batch.deadline - b.batch.deadline ||
    a.batch.release - b.batch.release ||
    compareCodePoints(a.batch.id, b.batch.id)
  );
}

export function runModel(input: ResolvedRunInput): RunModel {
  const shared = {
    settings: input.settings,
    manualTasks: input.manualTasks,
    variant: input.variant,
    faults: input.faults,
    unit: input.unit,
    batches: input.batches,
    resources: input.resources,
    stationResources: input.stationResources,
    workcellResources: input.workcellResources,
    ...(input.layout === undefined ? {} : { layout: input.layout }),
  };
  switch (input.source) {
    case "financier":
      return {
        ...shared,
        source: "financier",
        fingerprint: null,
        workcells: [],
      };
    case "production":
      return {
        ...shared,
        source: "production",
        fingerprint: input.fingerprint,
        workcells: input.workcells,
      };
    default:
      return assertNever(input, "Unexpected simulator state");
  }
}

export function manualTaskRule(
  rules: readonly ProductionManualTask[],
  batchId: string,
  step: Step,
  location: StationId | null,
): ProductionManualTask | null {
  let id: string;
  switch (step.kind) {
    case "process":
      id = `batch:${batchId}:process:${step.operation}`;
      break;
    case "transfer":
      id = `batch:${batchId}:transfer:${location}:${step.station}`;
      break;
    case "handoff":
    case "native":
    case "planned":
      return null;
    default:
      return assertNever(step, "Unexpected simulator state");
  }
  return rules.find(hasManualTaskId.bind(null, id)) ?? null;
}
function hasManualTaskId(id: string, task: ProductionManualTask): boolean {
  return task.bakeryTaskId === id;
}

export function notCompletedTask(
  completed: ReadonlySet<string>,
  id: string,
): boolean {
  return !completed.has(id);
}

/** How many batches a station holds at one time. */
export function stationCapacity(
  resource: StationResource,
  settings: Settings,
): number {
  return resource.unit === "trays"
    ? Math.floor(resource.capacity / settings.traysPerBatch)
    : resource.capacity;
}

/** A manual rule holds its task until its start time and its prerequisites. */
export function manualWait(
  manual: ProductionManualTask | null,
  time: number,
  completed: ReadonlySet<string>,
): WaitCause | null {
  if (manual === null) return null;
  if (time < manual.earliestStartSeconds)
    return {
      reason: "start",
      label: `Earliest task start ${clock(manual.earliestStartSeconds)}`,
    };
  if (!manual.dependsOn.every(completed.has.bind(completed)))
    return {
      reason: "dependency",
      label: `Waiting for ${manual.dependsOn.filter(notCompletedTask.bind(null, completed)).join(", ")}`,
    };
  return null;
}

/** A tray group cannot enter an oven that bakes, unloads, closed or is out. */
export function ovenEntryWait(
  oven: OvenState,
  run: Pick<Run, "settings" | "variant">,
  time: number,
): WaitCause | null {
  if (
    oven.kind === "baking" ||
    oven.kind === "unloading" ||
    (oven.kind === "loading" && time >= oven.closeAt)
  )
    return { reason: "cycle", label: "Waiting for the next oven cycle" };
  if (outageAt(run, time)) return ovenOutage(run.settings);
  return null;
}

/** A loaded batch waits for the bake cycle that it shares. */
export function loadedOvenWait(
  run: Pick<Run, "settings" | "variant">,
  time: number,
): WaitCause {
  return outageAt(run, time)
    ? ovenOutage(run.settings)
    : { reason: "cycle", label: "Loaded; waiting for the shared bake cycle" };
}

function ovenOutage(settings: Settings): WaitCause {
  return {
    reason: "outage",
    label: `Oven unavailable until ${clock(settings.outageEnd * 60)}`,
  };
}

export function stationFullWait(
  destination: StationId,
  occupied: ReadonlySet<string>,
  batchId: string,
  capacity: number,
): WaitCause | null {
  if (occupied.has(batchId) || occupied.size < capacity) return null;
  return {
    reason: "station",
    label: `${stationLabel(destination)} full: batch ${[...occupied].join(", ")}`,
  };
}

/** No baker can take an attended step now. */
export function workerWait(
  step: Step,
  manual: ProductionManualTask | null,
  absent: HumanId | null,
  outageEnd: number,
): WaitCause {
  if (step.kind === "handoff")
    return {
      reason: "worker",
      label: `Assigned baker ${step.operation.workerId} is busy`,
    };
  const assigned = manual?.workerId ?? null;
  // Kept from the planner: a manual rule with no assigned baker gives the
  // reason "outage" while no baker is absent. Refactor 18 changes no result.
  const reason: WaitCause["reason"] =
    manual !== null && manual.workerId === absent ? "outage" : "worker";
  if (assigned === null) return { reason, label: "All workers are busy" };
  if (absent !== null && assigned === absent)
    return {
      reason,
      label: `${outageResourceName(absent)} unavailable until ${clock(outageEnd)}`,
    };
  return { reason, label: `Assigned baker ${assigned} is busy` };
}

/**
 * How well a baker at `position` fits a task at `target` on an edited floor
 * plan: the baker's zone, then a preferred station, then the shorter way. The
 * highest score gets the task; the earlier baker wins an equal score.
 */
export function bakerScore(
  baker: HumanId,
  position: Point,
  target: StationId,
  layout: ResolvedScheduleLayout,
): number {
  const profile = staffRoleProfileFor(baker);
  const to = station(target, layout).handoff;
  let score = 0;
  if (profile.zone === stationZone(target)) score += 100;
  if (profile.preferredStations.includes(target)) score += 50;
  score -= Math.hypot(position[0] - to[0], position[1] - to[1]) * 4;
  return score;
}

/** What a run shows as it goes. The planner and the floor view fill it. */
export type RunLedger = Readonly<{
  intervals: Interval[];
  completions: { batch: string; time: number }[];
  /** The batches that hold a place at each station. */
  reservations: Map<StationId, Set<string>>;
  checkpoints: Set<number>;
  cycles: OvenCycle[];
  taskEvents: TaskEvent[];
  completedTasks: Set<string>;
}>;

export function runLedger(): RunLedger {
  const reservations = new Map<StationId, Set<string>>();
  for (const item of stations) reservations.set(item.id, new Set());
  return {
    intervals: [],
    completions: [],
    reservations,
    checkpoints: new Set<number>([0]),
    cycles: [],
    taskEvents: [],
    completedTasks: new Set<string>(),
  };
}

/** A batch ends its step at `at`: the next step waits, or the batch is done. */
export function advanceWork(
  ledger: RunLedger,
  item: Work,
  at: StationId,
  time: number,
): void {
  if (item.state.kind !== "running")
    throw new Error(`Batch ${item.batch.id} has no running step`);
  const index = item.state.index + 1;
  if (index === item.batch.steps.length) {
    ledger.reservations.get(at)!.delete(item.batch.id);
    ledger.completions.push({ batch: item.batch.id, time });
    item.state = { kind: "complete", completion: time };
  } else {
    item.state = { kind: "pending", index, location: at };
  }
}

/** The loaded batches bake as one cycle until `end`; returns the oven state. */
export function startBakeCycle(
  ledger: RunLedger,
  loaded: readonly Work[],
  traysPerBatch: number,
  time: number,
  end: number,
): OvenState {
  ledger.cycles.push({
    id: ledger.cycles.length + 1,
    batches: loaded.map(workId),
    trays: loaded.length * traysPerBatch,
    start: time,
    end,
  });
  for (const item of loaded) {
    if (item.state.kind !== "pending")
      throw new Error(`Batch ${item.batch.id} is not loaded`);
    const task: Process = {
      id: `batch:${item.batch.id}:process:bake`,
      kind: "process",
      batch: item.batch.id,
      station: "bake",
      operation: "bake",
      start: time,
      arrival: time,
      end,
      attended: false,
    };
    ledger.intervals.push(task);
    ledger.taskEvents.push({ kind: "started", time, task });
    item.state = { kind: "running", index: item.state.index, task };
  }
  ledger.checkpoints.add(time);
  ledger.checkpoints.add(end);
  return { kind: "baking", end };
}

/** A baker carries this batch out of the oven. */
export function unloadingOven(item: Work): boolean {
  return (
    item.state.kind === "running" &&
    item.state.task.kind === "transfer" &&
    item.state.task.from === "bake"
  );
}

export function readyForOven(item: Work): boolean {
  return (
    item.state.kind === "pending" &&
    isBakingStep(batchStep(item.batch, item.state.index))
  );
}

export function notComplete(item: Work): boolean {
  return item.state.kind !== "complete";
}

export function workId(item: Work): string {
  return item.batch.id;
}

export function isPending(item: Work): boolean {
  return item.state.kind === "pending";
}

export function numeric(a: number, b: number): number {
  return a - b;
}
