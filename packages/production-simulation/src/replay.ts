import { isRecord } from "@kiji-kinetics/std";
import type { CommandRejection, ControlCommand } from "./commands.ts";
import * as d from "./document-values.ts";
import type { AcceptedEvent } from "./events.ts";
import type {
  CellId,
  ExecutionId,
  Sha256Hex,
  SnapshotId,
  TaskId,
} from "./identity.ts";
import { err, ok, type Result } from "./result.ts";
import {
  storedCellConfiguration,
  type CellConfiguration,
} from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import type { CompiledScenario, TaskDefinition } from "./scenario.ts";
import type { RunState, RunStatus } from "./state.ts";
import { TICK_MICROSECONDS, type LogicalTime } from "./time.ts";

export function cellConfiguration(
  raw: unknown,
): Result<CellConfiguration, string> {
  const configuration = storedCellConfiguration(raw);
  return configuration.ok ? ok(configuration.value) : err(configuration.error);
}

export function reboundDefinition(saved: unknown, present: unknown): unknown {
  if (!isRecord(saved) || !isRecord(present)) return null;
  const rebound: Record<string, unknown> = { ...present, ...saved };
  for (const [key, value] of Object.entries(present))
    if (key === "execution" || key.endsWith("Hash")) rebound[key] = value;
  return rebound;
}

export function sameCell(saved: unknown, present: unknown): boolean {
  return (
    isRecord(saved) &&
    isRecord(present) &&
    saved.fixture === present.fixture &&
    saved.cellId === present.cellId &&
    saved.robot === present.robot
  );
}

export type CellBinding = Readonly<{
  modelHash: Sha256Hex;
  controllerSourceHash: Sha256Hex;
}>;

function reboundTask(
  task: TaskDefinition,
  saved: ReadonlyMap<CellId, Sha256Hex>,
  present: ReadonlyMap<CellId, CellBinding>,
): TaskDefinition {
  if (task.executor.kind !== "native") return task;
  const operation = task.executor.operation;
  const binding = present.get(operation.cell);
  if (
    binding === undefined ||
    operation.parameters !== saved.get(operation.cell)
  )
    return task;
  return {
    ...task,
    executor: {
      kind: "native",
      operation: { ...operation, parameters: binding.modelHash },
    },
  };
}

export function rebindScenario(
  scenario: CompiledScenario,
  present: ReadonlyMap<CellId, CellBinding>,
): CompiledScenario {
  const saved = new Map<CellId, Sha256Hex>();
  const cells = [];
  for (const cell of scenario.cells) {
    saved.set(cell.id, cell.modelHash);
    const binding = present.get(cell.id);
    cells.push(binding === undefined ? cell : { ...cell, ...binding });
  }
  const workflows = [];
  for (const workflow of scenario.workflows) {
    const tasks = [];
    for (const task of workflow.tasks)
      tasks.push(reboundTask(task, saved, present));
    workflows.push({ ...workflow, tasks });
  }
  return { ...scenario, cells, workflows };
}

type Transition = "task-started" | "task-completed" | "task-failed";

type ReplayDifference = Readonly<{
  task: string;
  transition: Transition;
  saved: number | null;
  replayed: number | null;
}>;

function transitions(
  events: readonly AcceptedEvent[],
): Map<
  string,
  Readonly<{ task: TaskId; kind: Transition; time: LogicalTime }>
> {
  const found = new Map<
    string,
    Readonly<{ task: TaskId; kind: Transition; time: LogicalTime }>
  >();
  for (const event of events)
    if (
      event.kind === "task-started" ||
      event.kind === "task-completed" ||
      event.kind === "task-failed"
    ) {
      const key = `${event.kind} ${event.task}`;
      if (!found.has(key))
        found.set(key, {
          task: event.task,
          kind: event.kind,
          time: event.time,
        });
    }
  return found;
}

function replayDifference(
  saved: readonly AcceptedEvent[],
  replayed: readonly AcceptedEvent[],
): ReplayDifference | null {
  const before = transitions(saved);
  const after = transitions(replayed);
  let first: ReplayDifference | null = null;
  let firstAt = Number.POSITIVE_INFINITY;
  for (const [key, entry] of before) {
    const other = after.get(key);
    if (other?.time === entry.time) continue;
    const at = Math.min(entry.time, other?.time ?? entry.time);
    if (at < firstAt) {
      firstAt = at;
      first = {
        task: entry.task,
        transition: entry.kind,
        saved: entry.time,
        replayed: other?.time ?? null,
      };
    }
  }
  for (const [key, entry] of after) {
    if (before.has(key) || entry.time >= firstAt) continue;
    firstAt = entry.time;
    first = {
      task: entry.task,
      transition: entry.kind,
      saved: null,
      replayed: entry.time,
    };
  }
  return first;
}

type ReplayStep = Readonly<{
  command: ControlCommand;
  at: LogicalTime;
  wait: "time" | "condition";
  beforeStart: boolean;
  continued: boolean;
}>;

export type ReplayPlan = Readonly<{
  parent: Readonly<{ snapshot: SnapshotId; execution: ExecutionId }>;
  definition: Sha256Hex;
  steps: readonly ReplayStep[];
  end: Readonly<{ time: LogicalTime; status: RunStatus["kind"] }>;
  events: readonly AcceptedEvent[];
}>;

export function replayPlan(saved: RunState, snapshot: SnapshotId): ReplayPlan {
  const steps: ReplayStep[] = [];
  const accepted = [];
  for (const entry of saved.commands)
    if (entry.receipt.status === "accepted") accepted.push(entry);
  for (const [index, { command, receipt }] of accepted.entries()) {
    if (receipt.status !== "accepted") continue;
    const later =
      accepted[index + 1]?.command.executionId ?? saved.identity.executionId;
    const immediate =
      command.kind === "pause" ||
      command.kind === "resume" ||
      command.kind === "recover" ||
      command.kind === "inspect";
    const at =
      immediate || receipt.effectiveAt < TICK_MICROSECONDS
        ? receipt.effectiveAt
        : ((receipt.effectiveAt - TICK_MICROSECONDS) as LogicalTime);
    steps.push({
      command,
      at,
      wait:
        command.kind === "inspect" || command.kind === "recover"
          ? "condition"
          : "time",
      beforeStart: !immediate && receipt.effectiveAt === 0,
      continued: command.kind === "pause" && later !== command.executionId,
    });
  }
  return {
    parent: { snapshot, execution: saved.identity.executionId },
    definition: saved.definition.digest,
    steps,
    end: { time: saved.position.time, status: saved.status.kind },
    events: saved.events,
  };
}

type ReplayRefusal = Readonly<{
  commandId: string;
  kind: ControlCommand["kind"];
  reason: CommandRejection;
}>;

export type ReplayCursor = Readonly<{
  index: number;
  phase: "approach" | "submit" | "retry" | "release";
  attempts: number;
  rejection: CommandRejection | null;
  refused: readonly ReplayRefusal[];
}>;

export const REPLAY_START: ReplayCursor = {
  index: 0,
  phase: "approach",
  attempts: 0,
  rejection: null,
  refused: [],
};

const PAUSE_ATTEMPTS = 64;

export type ReplayAction =
  | Readonly<{ kind: "drive"; until: LogicalTime; turns: "budget" | "one" }>
  | Readonly<{ kind: "submit"; command: ControlCommand }>
  | Readonly<{ kind: "release" }>
  | Readonly<{ kind: "done" }>;

export function releasePause(run: RunState): RunState {
  return run.status.kind === "paused"
    ? { ...run, status: { kind: "advancing" } }
    : run;
}

export function afterReplayRelease(cursor: ReplayCursor): ReplayCursor {
  return {
    index: cursor.index + 1,
    phase: "approach",
    attempts: 0,
    rejection: null,
    refused: cursor.refused,
  };
}

function canAdvance(run: RunState): boolean {
  const status = run.status.kind;
  return (
    status === "ready" ||
    status === "advancing" ||
    status === "awaiting-execution"
  );
}

function addressed(
  plan: ReplayPlan,
  command: ControlCommand,
  run: RunState,
): ControlCommand {
  const target = {
    runId: run.identity.runId,
    executionId: run.identity.executionId,
    hostSession: run.identity.hostSession,
    expectedControlRevision: run.position.controlRevision,
  };
  if (command.kind === "inspect" && command.definition === plan.definition)
    return { ...command, ...target, definition: run.definition.digest };
  return { ...command, ...target };
}

function waitLimit(plan: ReplayPlan, index: number, run: RunState): number {
  for (let next = index + 1; next < plan.steps.length; next += 1) {
    const step = plan.steps[next];
    if (step !== undefined && step.wait === "time") return step.at;
  }
  return run.position.horizon;
}

function furthestBoundary(run: RunState): LogicalTime {
  let until = run.position.time + TICK_MICROSECONDS;
  for (const cell of run.cells)
    if (cell.committed.boundary > until) until = cell.committed.boundary;
  if (until > run.position.horizon) until = run.position.horizon;
  return until as LogicalTime;
}

export function nextReplayAction(
  plan: ReplayPlan,
  cursor: ReplayCursor,
  run: RunState,
): ReplayAction {
  const step = plan.steps[cursor.index];
  if (step === undefined) {
    if (plan.end.status === "paused" || !canAdvance(run))
      return { kind: "done" };
    return { kind: "drive", until: run.position.horizon, turns: "budget" };
  }
  if (cursor.phase === "release") return { kind: "release" };
  const unstarted = run.status.kind === "ready" && !step.beforeStart;
  if (
    cursor.phase === "approach" &&
    canAdvance(run) &&
    (unstarted || run.position.time < step.at)
  )
    return { kind: "drive", until: step.at, turns: "budget" };
  if (cursor.phase === "retry" && canAdvance(run))
    return {
      kind: "drive",
      until:
        step.wait === "condition"
          ? (Math.min(
              waitLimit(plan, cursor.index, run),
              run.position.horizon,
            ) as LogicalTime)
          : furthestBoundary(run),
      turns: "one",
    };
  return { kind: "submit", command: addressed(plan, step.command, run) };
}

function skipped(
  plan: ReplayPlan,
  cursor: ReplayCursor,
  rejection: CommandRejection,
): ReplayCursor {
  const step = plan.steps[cursor.index];
  if (step === undefined) return cursor;
  return {
    index: cursor.index + 1,
    phase: "approach",
    attempts: 0,
    rejection: null,
    refused: [
      ...cursor.refused,
      {
        commandId: step.command.commandId,
        kind: step.command.kind,
        reason: rejection,
      },
    ],
  };
}

export function afterReplayDrive(
  plan: ReplayPlan,
  cursor: ReplayCursor,
  drive: Readonly<{ yielded: boolean; moved: boolean }>,
): ReplayCursor {
  if (cursor.phase === "approach" && drive.yielded) return cursor;
  if (cursor.phase === "retry" && !drive.moved && cursor.rejection !== null)
    return skipped(plan, cursor, cursor.rejection);
  return { ...cursor, phase: "submit" };
}

export function afterReplaySubmit(
  plan: ReplayPlan,
  cursor: ReplayCursor,
  run: RunState,
  rejection: CommandRejection | null,
): ReplayCursor {
  const step = plan.steps[cursor.index];
  if (step === undefined) return cursor;
  if (rejection === null)
    return step.continued
      ? { ...cursor, phase: "release", attempts: 0, rejection: null }
      : afterReplayRelease(cursor);
  const attempts = cursor.attempts + 1;
  const waits =
    step.wait === "condition"
      ? (rejection === "inspection_unavailable" ||
          rejection === "recovery_unavailable" ||
          rejection === "recovery_resource_busy" ||
          rejection === "recovery_destination_full") &&
        run.position.time < waitLimit(plan, cursor.index, run)
      : rejection === "boundary_unsettled" && attempts < PAUSE_ATTEMPTS;
  if (waits && canAdvance(run))
    return { ...cursor, phase: "retry", attempts, rejection };
  return skipped(plan, cursor, rejection);
}

export type ReplayReport = Readonly<{
  snapshot: string;
  commands: number;
  applied: number;
  saved: Readonly<{ time: number; status: string }>;
}> &
  (
    | Readonly<{ state: "replaying"; refused?: never; difference?: never }>
    | Readonly<{
        state: "replayed";
        refused: readonly Readonly<{
          commandId: string;
          kind: string;
          reason: string;
        }>[];
        difference: ReplayDifference | null;
      }>
  );

function readRefusal(raw: unknown) {
  const r = d.record(raw, ["commandId", "kind", "reason"]);
  return {
    commandId: d.text(r.commandId),
    kind: d.text(r.kind),
    reason: d.text(r.reason),
  };
}

function readDifference(raw: unknown): ReplayDifference {
  const r = d.record(raw, ["task", "transition", "saved", "replayed"]);
  return {
    task: d.text(r.task),
    transition: d.choice(
      r.transition,
      "task-started",
      "task-completed",
      "task-failed",
    ),
    saved: d.nullable(r.saved, d.natural),
    replayed: d.nullable(r.replayed, d.natural),
  };
}

export function readReplayReport(raw: unknown): ReplayReport | null {
  if (raw === undefined) return null;
  d.requireValue(isRecord(raw));
  const saved = d.record(raw.saved, ["time", "status"]);
  const head = {
    snapshot: d.text(raw.snapshot),
    commands: d.natural(raw.commands),
    applied: d.natural(raw.applied),
    saved: { time: d.natural(saved.time), status: d.text(saved.status) },
  };
  if (d.choice(raw.state, "replaying", "replayed") === "replaying")
    return { ...head, state: "replaying" };
  return {
    ...head,
    state: "replayed",
    refused: d.array(raw.refused, readRefusal),
    difference: d.nullable(raw.difference, readDifference),
  };
}

export function replayReport(
  plan: ReplayPlan,
  cursor: ReplayCursor,
  run: RunState,
  done: boolean,
): ReplayReport {
  const head = {
    snapshot: plan.parent.snapshot,
    commands: plan.steps.length,
    applied: cursor.index - cursor.refused.length,
    saved: plan.end,
  };
  if (!done) return { ...head, state: "replaying" };
  return {
    ...head,
    state: "replayed",
    refused: cursor.refused,
    difference: replayDifference(plan.events, run.events),
  };
}
