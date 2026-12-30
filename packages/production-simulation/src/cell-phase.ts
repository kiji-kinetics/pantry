import { assertNever } from "@kiji-kinetics/std";
import type { StrictUnion } from "@kiji-kinetics/type-utils";
import type { ExecutionId, Sha256Hex } from "./identity.ts";
import type {
  AttemptLifecycle,
  BoundaryCandidate,
  CarrierSlot,
  CheckpointRef,
  HoldState,
} from "./physics.ts";
import { err, ok, type Result } from "./result.ts";
import type {
  AttemptEnd,
  CellAttempt,
  CellPhase,
  CellState,
  RunState,
  SettledHold,
  StoredCellState,
  StoredRunState,
} from "./state.ts";
import {
  addSteps,
  elapsed,
  type LogicalTime,
  type StepCount,
  type TickDuration,
} from "./time.ts";

export type CellEvent = StrictUnion<
  | Readonly<{
      kind: "rested";
      checkpoint: CheckpointRef;
      boundary: LogicalTime;
      steps: StepCount;
      hold: SettledHold | null;
    }>
  | Readonly<{ kind: "woke"; at: LogicalTime }>
  | Readonly<{ kind: "boundary-prepared"; candidate: BoundaryCandidate }>
  | Readonly<{
      kind: "boundary-committed";
      slot: CarrierSlot;
      checkpoint: CheckpointRef;
    }>
  | Readonly<{ kind: "dispatched"; attempt: CellAttempt }>
  | Readonly<{ kind: "started" }>
  | Readonly<{
      kind: "segment";
      digest: Sha256Hex;
      checkpoint: CheckpointRef;
      boundary: LogicalTime;
      end: StepCount;
      steps: StepCount;
    }>
  | Readonly<{ kind: "terminal"; end: AttemptEnd }>
  | Readonly<{ kind: "settled"; at: LogicalTime }>
  | Readonly<{ kind: "carrier-removed" }>
  | Readonly<{ kind: "continued"; sourceExecution: ExecutionId }>
>;

export type CellStepError = Readonly<{
  code: "phase_differs";
  phase: CellPhase["kind"];
  event: CellEvent["kind"];
}>;

function refuse(
  cell: CellState,
  event: CellEvent,
): Result<never, CellStepError> {
  return err({
    code: "phase_differs",
    phase: cell.phase.kind,
    event: event.kind,
  });
}

export function cellStep(
  cell: CellState,
  event: CellEvent,
): Result<CellState, CellStepError> {
  const phase = cell.phase;
  switch (event.kind) {
    case "rested": {
      if (phase.kind !== "idle" && phase.kind !== "faulted")
        return refuse(cell, event);
      if (phase.kind === "faulted" && event.hold !== null)
        return refuse(cell, event);
      const committed = {
        checkpoint: event.checkpoint,
        boundary: event.boundary,
        clock: {
          ...cell.committed.clock,
          steps: addSteps(cell.committed.clock.steps, event.steps),
        },
      };
      if (phase.kind === "faulted") return ok({ ...cell, committed });
      return ok({
        ...cell,
        committed,
        phase:
          event.hold === null
            ? phase
            : { kind: "held", hold: event.hold, prepared: phase.prepared },
      });
    }
    case "woke":
      if (phase.kind !== "held") return refuse(cell, event);
      return ok({
        ...cell,
        committed: {
          ...cell.committed,
          boundary: event.at,
          clock: {
            ...cell.committed.clock,
            held: (cell.committed.clock.held +
              elapsed(cell.committed.boundary, event.at)) as TickDuration,
          },
        },
        phase: { kind: "idle", prepared: phase.prepared },
      });
    case "boundary-prepared":
      if (phase.kind !== "idle" && phase.kind !== "held")
        return refuse(cell, event);
      return ok({ ...cell, phase: { ...phase, prepared: [event.candidate] } });
    case "boundary-committed":
      if (phase.kind !== "idle") return refuse(cell, event);
      return ok({
        ...cell,
        slot: event.slot,
        committed: { ...cell.committed, checkpoint: event.checkpoint },
        phase: { kind: "idle", prepared: [] },
      });
    case "dispatched":
      if (phase.kind !== "idle" && phase.kind !== "faulted")
        return refuse(cell, event);
      return ok({
        ...cell,
        phase: { kind: "dispatched", attempt: event.attempt },
      });
    case "started":
      if (phase.kind !== "dispatched") return refuse(cell, event);
      return ok({
        ...cell,
        phase: {
          kind:
            phase.attempt.origin.kind === "continuation"
              ? "running"
              : "started",
          attempt: phase.attempt,
        },
      });
    case "segment":
      if (phase.kind !== "started" && phase.kind !== "running")
        return refuse(cell, event);
      return ok({
        ...cell,
        committed: {
          checkpoint: event.checkpoint,
          boundary: event.boundary,
          clock: {
            ...cell.committed.clock,
            steps: addSteps(cell.committed.clock.steps, event.steps),
          },
        },
        phase: {
          kind: "running",
          attempt: {
            ...phase.attempt,
            steps: event.end,
            segments: [...phase.attempt.segments, event.digest],
          },
        },
      });
    case "terminal":
      if (phase.kind !== "started" && phase.kind !== "running")
        return refuse(cell, event);
      return ok({
        ...cell,
        phase: { kind: "ended", attempt: phase.attempt, end: event.end },
      });
    case "settled":
      if (phase.kind !== "ended") return refuse(cell, event);
      return ok({
        ...cell,
        phase:
          phase.end.kind === "completed"
            ? { kind: "idle", prepared: [] }
            : {
                kind: "faulted",
                attempt: phase.attempt,
                failure: phase.end,
                since: event.at,
              },
      });
    case "carrier-removed":
      if (
        phase.kind !== "started" &&
        phase.kind !== "running" &&
        phase.kind !== "ended"
      )
        return refuse(cell, event);
      return ok({
        ...cell,
        slot: { kind: "inactive", generation: cell.slot.generation },
      });
    case "continued":
      switch (phase.kind) {
        case "idle":
        case "held":
          return ok({ ...cell, phase: { ...phase, prepared: [] } });
        case "running":
          return ok({
            ...cell,
            phase: {
              kind: "dispatched",
              attempt: {
                ...phase.attempt,
                origin: {
                  kind: "continuation",
                  sourceExecution: event.sourceExecution,
                  sourceAttempt: phase.attempt.id,
                  resumeFrom: cell.committed.checkpoint,
                },
              },
            },
          });
        case "dispatched":
        case "ended":
        case "faulted":
          return ok(cell);
        case "started":
          return refuse(cell, event);
        default:
          return assertNever(phase, "Unexpected cell phase");
      }
    default:
      return assertNever(event, "Unexpected cell event");
  }
}

export function loadedCell(
  cell: CellState,
  loaded: CheckpointRef,
): Result<CellState, CellStepError> {
  const phase = cell.phase;
  if (
    phase.kind !== "started" ||
    loaded.step !== cell.committed.checkpoint.step ||
    phase.attempt.steps !== 0
  )
    return err({ code: "phase_differs", phase: phase.kind, event: "started" });
  return ok({
    ...cell,
    committed: { ...cell.committed, checkpoint: loaded },
    phase: { kind: "running", attempt: phase.attempt },
  });
}

export function cellAttempt(cell: CellState): CellAttempt | null {
  const phase = cell.phase;
  return phase.kind === "idle" || phase.kind === "held" ? null : phase.attempt;
}

export function cellOperates(cell: CellState): boolean {
  const kind = cell.phase.kind;
  return kind === "dispatched" || kind === "started" || kind === "running";
}

export function cellPrepared(cell: CellState): readonly BoundaryCandidate[] {
  const phase = cell.phase;
  return phase.kind === "idle" || phase.kind === "held" ? phase.prepared : [];
}

function storedHold(phase: CellPhase): HoldState {
  switch (phase.kind) {
    case "held":
      return phase.hold;
    case "faulted":
      return { kind: "unresolved", since: phase.since };
    case "idle":
    case "dispatched":
    case "started":
    case "running":
    case "ended":
      return { kind: "evolving" };
    default:
      return assertNever(phase, "Unexpected cell phase");
  }
}

function storedLifecycle(phase: CellPhase): AttemptLifecycle | null {
  switch (phase.kind) {
    case "idle":
    case "held":
      return null;
    case "dispatched":
      return { kind: "dispatched" };
    case "started":
    case "running":
      return { kind: "running" };
    case "ended":
      return phase.end;
    case "faulted":
      return phase.failure;
    default:
      return assertNever(phase, "Unexpected cell phase");
  }
}

export function storedCell(cell: CellState): StoredCellState {
  const attempt = cellAttempt(cell);
  const lifecycle = storedLifecycle(cell.phase);
  return {
    id: cell.id,
    slot: cell.slot,
    committed: cell.committed,
    pending: null,
    hold: storedHold(cell.phase),
    attempt:
      attempt === null || lifecycle === null ? null : { ...attempt, lifecycle },
    prepared: cellPrepared(cell),
  };
}

export function storedRun(run: RunState): StoredRunState {
  return { ...run, cells: run.cells.map(storedCell) };
}

export type StoredCellProblem = Readonly<{
  code: "cell_shape";
  hold: HoldState["kind"];
  lifecycle: AttemptLifecycle["kind"] | null;
}>;

export function cellFromStored(
  stored: StoredCellState,
): Result<CellState, StoredCellProblem> {
  const { id, slot, committed, hold, prepared } = stored;
  const problem = err({
    code: "cell_shape" as const,
    hold: hold.kind,
    lifecycle: stored.attempt?.lifecycle.kind ?? null,
  });
  if (stored.attempt === null) {
    if (hold.kind === "evolving")
      return ok({ id, slot, committed, phase: { kind: "idle", prepared } });
    if (hold.kind === "settled")
      return ok({
        id,
        slot,
        committed,
        phase: { kind: "held", hold, prepared },
      });
    return problem;
  }
  const { lifecycle, ...attempt } = stored.attempt;
  if (prepared.length > 0) return problem;
  if (hold.kind === "unresolved")
    return lifecycle.kind === "failed"
      ? ok({
          id,
          slot,
          committed,
          phase: {
            kind: "faulted",
            attempt,
            failure: lifecycle,
            since: hold.since,
          },
        })
      : problem;
  if (hold.kind === "settled") return problem;
  switch (lifecycle.kind) {
    case "dispatched":
      return ok({
        id,
        slot,
        committed,
        phase: { kind: "dispatched", attempt },
      });
    case "running":
      return ok({ id, slot, committed, phase: { kind: "running", attempt } });
    case "completed":
    case "failed":
      return ok({
        id,
        slot,
        committed,
        phase: { kind: "ended", attempt, end: lifecycle },
      });
    default:
      return assertNever(lifecycle, "Unexpected attempt lifecycle");
  }
}

export function runFromStored(
  stored: StoredRunState,
): Result<RunState, StoredCellProblem> {
  const cells: CellState[] = [];
  for (const cell of stored.cells) {
    const read = cellFromStored(cell);
    if (!read.ok) return read;
    cells.push(read.value);
  }
  return ok({ ...stored, cells });
}
