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

/**
 * The cell lifecycle. `cellStep` is the one function that changes a cell;
 * the engine names what happened, and the step refuses an event that the
 * cell's phase does not allow.
 *
 * ```
 * idle ⇄ held                      (rested with a hold offer; woke)
 * idle → dispatched                (dispatched)
 * faulted → dispatched             (dispatched: a recovery attempt)
 * dispatched → started | running   (started: original | continuation)
 * started | running → running      (segment)
 * started | running → ended        (terminal)
 * ended → idle | faulted           (settled: completed | failed)
 * ```
 */
export type CellEvent = StrictUnion<
  /**
   * An idle or faulted cell advanced under its held servo targets. A hold
   * offer that the scenario qualifies makes an idle cell held.
   */
  | Readonly<{
      kind: "rested";
      checkpoint: CheckpointRef;
      boundary: LogicalTime;
      steps: StepCount;
      hold: SettledHold | null;
    }>
  /** A settled hold ends: the held span is factory time, never steps. */
  | Readonly<{ kind: "woke"; at: LogicalTime }>
  /** A carrier admission or removal is prepared against this state. */
  | Readonly<{ kind: "boundary-prepared"; candidate: BoundaryCandidate }>
  /** The prepared change commits: the slot and the checkpoint change together. */
  | Readonly<{
      kind: "boundary-committed";
      slot: CarrierSlot;
      checkpoint: CheckpointRef;
    }>
  | Readonly<{ kind: "dispatched"; attempt: CellAttempt }>
  /** The controller accepted the plan of the dispatched attempt. */
  | Readonly<{ kind: "started" }>
  | Readonly<{
      kind: "segment";
      digest: Sha256Hex;
      checkpoint: CheckpointRef;
      boundary: LogicalTime;
      /** The attempt's steps since dispatch, through the segment's end. */
      end: StepCount;
      /** The steps of this segment. */
      steps: StepCount;
    }>
  | Readonly<{ kind: "terminal"; end: AttemptEnd }>
  /** The end of the attempt applies at its own logical time. */
  | Readonly<{ kind: "settled"; at: LogicalTime }>
  /** A recovery's human handoff takes the carrier out of the world. */
  | Readonly<{ kind: "carrier-removed" }>
  /**
   * A new execution continues a saved run. A candidate belongs to the host
   * that prepared it, and an operation in progress dispatches again as a
   * continuation of the saved one.
   */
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
      // A continuation starts inside its restored world, which is its
      // checkpoint. An original start loads the operation at `start`.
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
        // A saved cell reads as running: the save took its loaded state.
        case "started":
          return refuse(cell, event);
        default:
          return assertNever(phase, "Unexpected cell phase");
      }
    default:
      return assertNever(event, "Unexpected cell event");
  }
}

/**
 * The saved form of a started cell: the controller's state after the start,
 * at the same step, with the operation loaded. It reads as running from that
 * state, so the next segment names it as its predecessor.
 */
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

/** The attempt the cell holds in its phase, or null. */
export function cellAttempt(cell: CellState): CellAttempt | null {
  const phase = cell.phase;
  return phase.kind === "idle" || phase.kind === "held" ? null : phase.attempt;
}

/** Whether the cell runs an operation that can still report an event. */
export function cellOperates(cell: CellState): boolean {
  const kind = cell.phase.kind;
  return kind === "dispatched" || kind === "started" || kind === "running";
}

/** The boundary changes prepared against the cell and not yet committed. */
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

/** The stored shape of a cell. */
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

/** The stored shape of a run, for a save or a host reply. */
export function storedRun(run: RunState): StoredRunState {
  return { ...run, cells: run.cells.map(storedCell) };
}

export type StoredCellProblem = Readonly<{
  code: "cell_shape";
  hold: HoldState["kind"];
  lifecycle: AttemptLifecycle["kind"] | null;
}>;

/**
 * Reads a stored cell into its phase. A stored attempt that runs reads as
 * `running`: the stored state is the controller's state at its boundary.
 */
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

/** Reads a run in the stored shape. A cell that makes no phase is refused. */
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
