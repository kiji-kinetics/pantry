import type { CellId, DigestError, IdError } from "./identity.ts";
import type { QuantityError } from "./quantity.ts";
import type { IntervalError, TimeError } from "./time.ts";
import type {
  AttemptAddress,
  BoundaryCandidate,
  BoundaryRequest,
  CellStart,
  CheckpointRef,
  ExecutionBundle,
  OperationDispatch,
  RestResult,
  Segment,
  StartOutcome,
  Terminal,
} from "./physics.ts";
import type { Result } from "./result.ts";
import type { CompiledScenario } from "./scenario.ts";
import type { StepCount } from "./time.ts";
import type { Sha256Hex } from "./identity.ts";

export type RecipeAdapter<Snapshot, Problem> = Readonly<{
  compile(snapshot: Snapshot): Result<CompiledScenario, readonly Problem[]>;
}>;

export type ValueProblem = Readonly<{
  where: string;
  error: TimeError | IntervalError | QuantityError | IdError | DigestError;
}>;

export type ExecutionFailure = Readonly<{
  code:
    | "unsupported_bundle"
    | "invalid_checkpoint"
    | "incompatible_start"
    | "unknown_cell"
    | "unresponsive"
    | "boundary_rejected";
  detail: string;
}>;

export type AdvanceStop = "allowance" | "event" | "failure" | "completed";

export type AdvanceResult = Readonly<{
  stop: AdvanceStop;
  segment: Segment;
  digest: Sha256Hex;
  recording: string;
}> &
  (
    | Readonly<{ stop: "allowance" | "event"; terminal?: never }>
    | Readonly<{ stop: "failure" | "completed"; terminal: Terminal }>
  );

export type ExecutionAdapter = Readonly<{
  bundle: ExecutionBundle;
  open(
    cell: CellId,
    start: CellStart,
  ): Promise<Result<CheckpointRef, ExecutionFailure>>;
  start(
    dispatch: OperationDispatch,
  ): Promise<Result<StartOutcome, ExecutionFailure>>;
  advance(
    attempt: AttemptAddress,
    steps: StepCount,
  ): Promise<Result<AdvanceResult, ExecutionFailure>>;
  rest(
    cell: CellId,
    predecessor: Sha256Hex,
    steps: StepCount,
    stopAtHold: boolean,
  ): Promise<Result<RestResult, ExecutionFailure>>;
  prepareBoundary(
    request: BoundaryRequest,
  ): Promise<Result<BoundaryCandidate, ExecutionFailure>>;
  commitBoundary(
    candidate: BoundaryCandidate,
  ): Promise<Result<CheckpointRef, ExecutionFailure>>;
  discardBoundary(
    candidate: BoundaryCandidate,
  ): Promise<Result<CheckpointRef, ExecutionFailure>>;
  exportCheckpoint(
    cell: CellId,
  ): Promise<
    Result<
      Readonly<{ checkpoint: CheckpointRef; content: string }>,
      ExecutionFailure
    >
  >;
  dispose(cell: CellId): Promise<Result<null, ExecutionFailure>>;
}>;
