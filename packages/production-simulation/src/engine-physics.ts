import { sameJson } from "@kiji-kinetics/std";
import { cellAttempt } from "./cell-phase.ts";
import { sameSlot, slotAfter } from "./engine-carriers.ts";
import { freeze, held, stepCell, thaw, type Draft } from "./engine-draft.ts";
import { advanceRun, completionFits } from "./engine.ts";
import type { BoundaryId, Sha256Hex } from "./identity.ts";
import {
  admitSegment,
  type AttemptAddress,
  type BoundaryCandidate,
  type RestResult,
  type Segment,
  type SegmentRejection,
  type StartOutcome,
  type Terminal,
} from "./physics.ts";
import { err, ok, type Result } from "./result.ts";
import type {
  CellAttempt,
  CellState,
  ExecutionIdentity,
  RunState,
} from "./state.ts";
import {
  advance as later,
  nativeEventTime,
  stepsDuration,
  type LogicalTime,
  type StepCount,
} from "./time.ts";

export type EvidenceRejection =
  | SegmentRejection
  | "not_awaited"
  | "steps_differ"
  | "checkpoint_differs"
  | "slot_differs"
  | "conflicting_boundary"
  | "boundary_not_committed"
  | "measurement_invalid";

function sameAddress(
  identity: ExecutionIdentity,
  cell: CellState,
  attempt: CellAttempt,
  address: AttemptAddress,
): boolean {
  return (
    address.runId === identity.runId &&
    address.executionId === identity.executionId &&
    address.cellId === cell.id &&
    address.attemptId === attempt.id
  );
}

function cellOf(run: RunState, address: AttemptAddress): CellState | null {
  for (const cell of run.cells) if (cell.id === address.cellId) return cell;
  return null;
}

function resume(
  draft: Draft,
  cell: CellState,
  until: LogicalTime = cell.committed.boundary,
): RunState {
  draft.status = { kind: "advancing" };
  return advanceRun(freeze(draft), until);
}

export function acceptStart(
  run: RunState,
  address: AttemptAddress,
  outcome: StartOutcome,
): Result<RunState, EvidenceRejection> {
  const cell = cellOf(run, address);
  if (
    run.status.kind !== "awaiting-execution" ||
    run.status.need.kind !== "start" ||
    cell === null ||
    cell.phase.kind !== "dispatched" ||
    !sameAddress(run.identity, cell, cell.phase.attempt, address)
  )
    return err("not_awaited");
  const draft = thaw(run);
  const started = stepCell(draft, cell, { kind: "started" });
  if (outcome.kind === "started") return ok(resume(draft, started));
  draft.status = { kind: "advancing" };
  return acceptTerminal(freeze(draft), outcome.terminal);
}

export function acceptSegment(
  run: RunState,
  segment: Segment,
  digest: Sha256Hex,
): Result<RunState, EvidenceRejection> {
  const cell = cellOf(run, segment);
  const bundle = run.identity.bundle;
  const attempt = cell === null ? null : cellAttempt(cell);
  if (cell === null || attempt === null || bundle === null)
    return err("stale_attempt");
  let modelHash: Sha256Hex | null = null;
  for (const definition of run.definition.scenario.cells)
    if (definition.id === cell.id) modelHash = definition.modelHash;
  if (modelHash === null) return err("stale_attempt");
  const admission = admitSegment(
    {
      runId: run.identity.runId,
      executionId: run.identity.executionId,
      cellId: cell.id,
      attemptId: attempt.id,
      nextSequence: attempt.segments.length,
      checkpoint: cell.committed.checkpoint.digest,
      checkpointStep: cell.committed.checkpoint.step,
      step: attempt.steps,
      bundle,
      modelHash,
      accepted: attempt.segments,
    },
    segment,
    digest,
  );
  if (admission.kind === "duplicate") return ok(run);
  if (admission.kind === "rejected") return err(admission.reason);
  if (
    run.status.kind !== "awaiting-execution" ||
    run.status.need.kind !== "advance" ||
    (cell.phase.kind !== "started" && cell.phase.kind !== "running")
  )
    return err("not_awaited");
  const steps = (segment.steps.end - segment.steps.start) as StepCount;
  if (steps > run.status.need.steps) return err("exceeds_allowance");
  for (const event of segment.events)
    if (event.step !== segment.steps.end) return err("event_inside_segment");

  const draft = thaw(run);
  const boundary = nativeEventTime(attempt.dispatchedAt, segment.steps.end);
  for (const event of segment.events)
    if (event.kind === "pickup" || event.kind === "carrier-removed")
      draft.scheduled.push({
        kind: "native-event",
        task: attempt.task,
        event,
        order: {
          time: boundary,
          phase: "settle",
          origin: "native",
          cell: cell.id,
          attempt: attempt.id,
          step: event.step,
          controllerSequence: event.controllerSequence,
        },
      });
  return ok(
    resume(
      draft,
      stepCell(draft, cell, {
        kind: "segment",
        digest,
        checkpoint: segment.checkpoint,
        boundary,
        end: segment.steps.end,
        steps,
      }),
    ),
  );
}

export function acceptTerminal(
  run: RunState,
  terminal: Terminal,
): Result<RunState, EvidenceRejection> {
  const cell = cellOf(run, terminal);
  const attempt = cell === null ? null : cellAttempt(cell);
  if (
    cell === null ||
    attempt === null ||
    !sameAddress(run.identity, cell, attempt, terminal)
  )
    return err("stale_attempt");
  if (cell.phase.kind === "ended" || cell.phase.kind === "faulted") {
    for (const scheduled of run.scheduled)
      if (
        scheduled.kind === "native-terminal" &&
        scheduled.task === attempt.task
      )
        return sameJson(scheduled.terminal, terminal)
          ? ok(run)
          : err("conflicting_duplicate");
    return err("stale_attempt");
  }
  if (cell.phase.kind !== "started" && cell.phase.kind !== "running")
    return err("not_awaited");
  if (terminal.steps !== attempt.steps) return err("steps_differ");
  if (
    terminal.checkpoint !== null &&
    terminal.checkpoint.digest !== cell.committed.checkpoint.digest
  )
    return err("checkpoint_differs");

  const draft = thaw(run);
  if (
    terminal.outcome === "completed" &&
    !completionFits(draft, attempt.task, terminal.measurements)
  )
    return err("measurement_invalid");
  const time = nativeEventTime(attempt.dispatchedAt, terminal.steps);
  draft.scheduled.push({
    kind: "native-terminal",
    task: attempt.task,
    terminal,
    order: {
      time,
      phase: "settle",
      origin: "native",
      cell: cell.id,
      attempt: attempt.id,
      step: terminal.steps,
      controllerSequence: Number.MAX_SAFE_INTEGER,
    },
  });
  return ok(
    resume(
      draft,
      stepCell(draft, cell, {
        kind: "terminal",
        end:
          terminal.outcome === "completed"
            ? {
                kind: "completed",
                checkpoint: terminal.checkpoint,
                steps: terminal.steps,
              }
            : {
                kind: "failed",
                steps: terminal.steps,
                disposition: terminal.disposition,
                retained:
                  terminal.checkpoint === null
                    ? { kind: "none" }
                    : { kind: "checkpoint", checkpoint: terminal.checkpoint },
              },
      }),
    ),
  );
}

export function acceptRest(
  run: RunState,
  rest: RestResult,
): Result<RunState, EvidenceRejection> {
  if (
    run.status.kind !== "awaiting-execution" ||
    run.status.need.kind !== "rest" ||
    run.status.need.cellId !== rest.cellId
  )
    return err("not_awaited");
  const need = run.status.need;
  const draft = thaw(run);
  const cell = held(draft.cells, rest.cellId, "cell");
  if (
    rest.predecessor !== need.predecessor ||
    rest.predecessor !== cell.committed.checkpoint.digest
  )
    return err("predecessor_differs");
  const steps = (rest.checkpoint.step -
    cell.committed.checkpoint.step) as StepCount;
  if (steps < 1) return err("steps_not_contiguous");
  if (steps > need.steps) return err("exceeds_allowance");
  if (
    rest.recording.cellId !== cell.id ||
    rest.recording.predecessor !== rest.predecessor ||
    rest.recording.checkpoint !== rest.checkpoint.digest
  )
    return err("checkpoint_differs");
  if (
    rest.recording.steps.start !== cell.committed.checkpoint.step ||
    rest.recording.steps.end !== rest.checkpoint.step
  )
    return err("steps_differ");
  const boundary = later(cell.committed.boundary, stepsDuration(steps));
  const rested = {
    kind: "rested",
    checkpoint: rest.checkpoint,
    boundary,
    steps,
  } as const;
  const offer = rest.settled;
  if (
    cell.phase.kind === "faulted" ||
    offer === null ||
    held(draft.index.cells, cell.id, "cell definition").holdModel !==
      offer.model
  )
    return ok(resume(draft, stepCell(draft, cell, { ...rested, hold: null })));
  const until = later(boundary, offer.qualified);
  draft.scheduled.push({
    kind: "hold-entry",
    cell: cell.id,
    order: { time: boundary, phase: "control", origin: "hold", cell: cell.id },
  });
  draft.scheduled.push({
    kind: "hold-expiry",
    cell: cell.id,
    order: { time: until, phase: "control", origin: "hold", cell: cell.id },
  });
  return ok(
    resume(
      draft,
      stepCell(draft, cell, {
        ...rested,
        hold: {
          kind: "settled" as const,
          model: offer.model,
          enteredAt: boundary,
          until,
        },
      }),
    ),
  );
}

export function committedBoundary(
  run: RunState,
  boundary: BoundaryId,
): Sha256Hex | null {
  for (const event of run.events)
    if (event.kind === "cell-committed" && event.boundary === boundary)
      return event.checkpoint;
  return null;
}

export function supplyBoundary(
  run: RunState,
  candidate: BoundaryCandidate,
): Result<RunState, EvidenceRejection> {
  const committed = committedBoundary(run, candidate.boundary);
  if (committed !== null)
    return committed === candidate.checkpoint.digest
      ? ok(run)
      : err("conflicting_boundary");
  if (
    run.status.kind !== "awaiting-execution" ||
    run.status.need.kind !== "boundary" ||
    run.status.need.request.boundary !== candidate.boundary ||
    run.status.need.request.cellId !== candidate.cellId
  )
    return err("not_awaited");
  const request = run.status.need.request;
  const draft = thaw(run);
  const cell = held(draft.cells, candidate.cellId, "cell");
  if (
    candidate.predecessor !== request.predecessor ||
    candidate.predecessor !== cell.committed.checkpoint.digest
  )
    return err("predecessor_differs");
  const slot = slotAfter(cell.slot, request.operation);
  if (slot === null || !sameSlot(slot, candidate.slot))
    return err("slot_differs");
  if (candidate.checkpoint.step !== cell.committed.checkpoint.step)
    return err("steps_differ");
  if (
    candidate.recording.kind !== request.operation.kind ||
    candidate.recording.cellId !== cell.id ||
    candidate.recording.predecessor !== candidate.predecessor ||
    candidate.recording.checkpoint !== candidate.checkpoint.digest
  )
    return err("checkpoint_differs");
  if (candidate.recording.step !== candidate.checkpoint.step)
    return err("steps_differ");
  const advanced = resume(
    draft,
    stepCell(draft, cell, { kind: "boundary-prepared", candidate }),
    run.status.need.at,
  );
  if (
    committedBoundary(advanced, candidate.boundary) ===
    candidate.checkpoint.digest
  )
    return ok(advanced);
  if (
    advanced.status.kind === "awaiting-execution" &&
    advanced.status.need.kind === "boundary" &&
    advanced.status.need.at === run.status.need.at &&
    advanced.status.need.request.cellId !== candidate.cellId
  )
    return ok(advanced);
  return err("boundary_not_committed");
}

export type ContinuationError =
  "run_differs" | "execution_not_new" | "parent_differs" | "bundle_differs";

export function continueRun(
  saved: RunState,
  identity: ExecutionIdentity,
): Result<RunState, ContinuationError> {
  if (identity.runId !== saved.identity.runId) return err("run_differs");
  if (identity.executionId === saved.identity.executionId)
    return err("execution_not_new");
  if (
    identity.parent === null ||
    identity.parent.execution !== saved.identity.executionId
  )
    return err("parent_differs");
  if (identity.bundle !== saved.identity.bundle) return err("bundle_differs");
  const draft = thaw(saved);
  for (const cell of saved.cells)
    stepCell(draft, cell, {
      kind: "continued",
      sourceExecution: saved.identity.executionId,
    });
  const cells = freeze(draft).cells;
  const status = saved.status.kind;
  return ok({
    ...saved,
    identity,
    cells,
    status:
      status === "paused" || status === "awaiting-execution"
        ? { kind: "advancing" }
        : saved.status,
  });
}
