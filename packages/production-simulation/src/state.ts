import type { StrictUnion, Variant } from "@kiji-kinetics/type-utils";
import type { AdmittedScenario } from "./admission.ts";
import type {
  CommandReceipt,
  ControlCommand,
  RecoveryRequest,
} from "./commands.ts";
import type { AcceptedEvent, ArrivalOrder, OrderKey } from "./events.ts";
import type {
  ArrivalSourceId,
  AttemptId,
  AvailabilityId,
  BatchProgramId,
  CarrierId,
  CarrierRole,
  CellId,
  CommandId,
  ConfigurationId,
  ExecutionId,
  HostSessionId,
  LotId,
  LotKey,
  LocationId,
  ProductId,
  ResourceId,
  RunId,
  Sha256Hex,
  SnapshotId,
  StorageId,
  TaskId,
  TaskKey,
  WorkflowId,
  WorkflowInstanceId,
} from "./identity.ts";
import type {
  AttemptLifecycle,
  BoundaryCandidate,
  CarrierDisposition,
  CarrierSlot,
  CommittedCell,
  DispatchOrigin,
  ExecutionNeed,
  HoldState,
  NativeEvent,
  Terminal,
} from "./physics.ts";
import type { MaterialQuantity } from "./quantity.ts";
import type { Interval, LogicalTime, StepCount } from "./time.ts";

export type ExecutionIdentity = Readonly<{
  runId: RunId;
  executionId: ExecutionId;
  hostSession: HostSessionId;
  bundle: Sha256Hex | null;
  parent: Readonly<{
    snapshot: SnapshotId;
    execution: ExecutionId;
  }> | null;
}>;

export type RunPosition = Readonly<{
  time: LogicalTime;
  eventSequence: number;
  controlRevision: number;
  horizon: LogicalTime;
}>;

export type Blocker = StrictUnion<
  | Readonly<{
      kind: "batch-cycle";
      resource: ResourceId;
      reason: "loading" | "running" | "unloading" | "closed" | "program";
    }>
  | Readonly<{ kind: "release"; at: LogicalTime }>
  | Readonly<{
      kind: "workers";
      workers: readonly [ResourceId, ...ResourceId[]];
    }>
  | Readonly<{ kind: "prerequisite"; task: TaskId }>
  | Readonly<{ kind: "inspection"; task: TaskId }>
  | Readonly<{
      kind: "resource";
      resource: ResourceId;
      reason: "capacity" | "unavailable" | "held";
    }>
  | Readonly<{
      kind: "configuration";
      resource: ResourceId;
      required: ConfigurationId;
      current: ConfigurationId;
    }>
  | Readonly<{
      kind: "material";
      product: ProductId;
      missing: MaterialQuantity;
    }>
  | Readonly<{ kind: "carrier"; store: StorageId }>
  | Readonly<{ kind: "destination"; storage: StorageId }>
  | Readonly<{ kind: "cell-slot"; cell: CellId }>
  | Readonly<{ kind: "cell-state"; cell: CellId }>
>;

export type TaskSubject =
  | Readonly<{
      kind: "workflow";
      instance: WorkflowInstanceId;
      key: TaskKey;
    }>
  | Readonly<{
      kind: "changeover";
      resource: ResourceId;
      from: ConfigurationId;
      to: ConfigurationId;
      cause: TaskId;
    }>;

export type TaskState = Readonly<{
  id: TaskId;
  subject: TaskSubject;
}> &
  StrictUnion<
    | Readonly<{
        kind: "waiting";
        since: LogicalTime;
        blockers: readonly Blocker[];
      }>
    | Readonly<{
        kind: "skipped";
        completedAt: LogicalTime;
        inspection: TaskId;
        outcome: "accept" | "reject";
      }>
    | Readonly<{
        kind: "executing";
        startedAt: LogicalTime;
        attempt: AttemptId | null;
        completesAt: LogicalTime | null;
      }>
    | Readonly<{
        kind: "completed";
        startedAt: LogicalTime;
        completedAt: LogicalTime;
      }>
    | Readonly<{
        kind: "recovery-required";
        startedAt: LogicalTime;
        failedAt: LogicalTime;
        attempt: AttemptId;
        disposition: CarrierDisposition;
      }>
    | Readonly<{
        kind: "recovering";
        startedAt: LogicalTime;
        failedAt: LogicalTime;
        attempt: AttemptId;
        disposition: CarrierDisposition;
        recovery: RecoveryState;
      }>
    | Readonly<{
        kind: "recovery-failed";
        startedAt: LogicalTime;
        failedAt: LogicalTime;
        attempt: AttemptId;
        disposition: CarrierDisposition;
        recovery: RecoveryState;
      }>
    | Readonly<{
        kind: "failed";
        startedAt: LogicalTime;
        failedAt: LogicalTime;
        attempt: AttemptId;
        disposition: CarrierDisposition;
        resolvedAt: LogicalTime;
      }>
    | Readonly<{ kind: "cancelled"; cause: TaskId; cancelledAt: LogicalTime }>
  >;

export type RecoveryState = RecoveryRequest &
  Readonly<{
    command: CommandId;
    attempt: AttemptId;
    carrier: CarrierId;
    startedAt: LogicalTime;
    arrivesAt: LogicalTime;
    removesAt: LogicalTime;
    phase: "handling" | "returning";
  }>;

export type Allocation = Readonly<{
  task: TaskId;
  units: number;
  kind: "occupied" | "held";
  since: LogicalTime;
}>;

export type WorkerAssignment = Readonly<{
  task: TaskId;
  from: LocationId;
  start: LocationId;
  finish: LocationId;
  arrivesAt: LogicalTime;
  completesAt: LogicalTime;
}>;

export type ResourcePosition = StrictUnion<
  | Readonly<{ kind: "fixed" }>
  | Readonly<{ kind: "idle"; at: LocationId }>
  | (Readonly<{ kind: "assigned" }> & WorkerAssignment)
>;

export type ResourceState = Readonly<{
  id: ResourceId;
  position: ResourcePosition;
  batch: BatchState | null;
  configuration: ConfigurationId | null;
  changeovers: number;
  allocations: readonly Allocation[];
  withheld: readonly Readonly<{
    cause: AvailabilityId | CommandId;
    interval: Interval;
  }>[];
}>;

export type BatchMember = Readonly<{ task: TaskId; carrier: CarrierId }>;
export type BatchState = Readonly<{ sequence: number }> &
  StrictUnion<
    | Readonly<{ kind: "idle" }>
    | Readonly<{
        kind: "loading";
        program: BatchProgramId;
        openedAt: LogicalTime;
        closeAt: LogicalTime;
        members: readonly [BatchMember, ...BatchMember[]];
      }>
    | Readonly<{
        kind: "running";
        program: BatchProgramId;
        startedAt: LogicalTime;
        completesAt: LogicalTime;
        members: readonly [BatchMember, ...BatchMember[]];
      }>
    | Readonly<{
        kind: "unloading";
        program: BatchProgramId;
        completedAt: LogicalTime;
        members: readonly [BatchMember, ...BatchMember[]];
      }>
  >;

export type StorageState = Readonly<{
  id: StorageId;
  occupants: readonly CarrierId[];
  reservations: readonly Readonly<{ task: TaskId; carrier: CarrierId }>[];
}>;

export type CarrierCustody =
  | Readonly<{ kind: "stored"; storage: StorageId }>
  | Readonly<{
      kind: "transport";
      task: TaskId;
      from: StorageId;
      to: StorageId;
    }>
  | Readonly<{ kind: "unknown"; task: TaskId; lastKnown: StorageId }>;

export type CarrierState = Readonly<{
  id: CarrierId;
  custody: CarrierCustody;
  bound: Readonly<{
    instance: WorkflowInstanceId;
    role: CarrierRole;
  }> | null;
}>;

export type LotState = Readonly<{
  id: LotId;
  product: ProductId;
  remaining: MaterialQuantity;
  claims: readonly Readonly<{ task: TaskId; quantity: MaterialQuantity }>[];
  lineage: readonly LotId[];
  origin:
    | Readonly<{ kind: "initial-stock" }>
    | Readonly<{ kind: "produced"; task: TaskId; at: LogicalTime }>;
  disposition: "held" | "released";
  holder:
    | Readonly<{ kind: "storage"; storage: StorageId }>
    | Readonly<{ kind: "carrier"; carrier: CarrierId }>;
}>;

export type WorkflowInstanceState = Readonly<{
  id: WorkflowInstanceId;
  workflow: WorkflowId;
  demand: "order" | "production";
  arrival: ArrivalOrder;
  carriers: readonly Readonly<{ role: CarrierRole; carrier: CarrierId }>[];
  lots: readonly Readonly<{ key: LotKey; lot: LotId }>[];
}> &
  StrictUnion<
    | Readonly<{ kind: "open" }>
    | Readonly<{ kind: "completed"; completedAt: LogicalTime }>
    | Readonly<{ kind: "failed"; failedAt: LogicalTime; cause: TaskId }>
  >;

export type ArrivalSourceState = Readonly<{
  id: ArrivalSourceId;
  next: number;
}> &
  StrictUnion<
    | Readonly<{ kind: "open" }>
    | Readonly<{ kind: "exhausted" }>
    | Readonly<{ kind: "closed"; closedAt: LogicalTime; command: CommandId }>
  >;

export type CellAttempt = Readonly<{
  id: AttemptId;
  task: TaskId;
  dispatchedAt: LogicalTime;
  startingCheckpoint: Sha256Hex;
  origin: DispatchOrigin;
  steps: StepCount;
  segments: readonly Sha256Hex[];
}>;

export type SettledHold = Variant<HoldState, "settled">;

export type AttemptEnd = Variant<AttemptLifecycle, "completed" | "failed">;

export type CellPhase = StrictUnion<
  | Readonly<{ kind: "idle"; prepared: readonly BoundaryCandidate[] }>
  | Readonly<{
      kind: "held";
      hold: SettledHold;
      prepared: readonly BoundaryCandidate[];
    }>
  | Readonly<{ kind: "dispatched"; attempt: CellAttempt }>
  | Readonly<{ kind: "started"; attempt: CellAttempt }>
  | Readonly<{ kind: "running"; attempt: CellAttempt }>
  | Readonly<{ kind: "ended"; attempt: CellAttempt; end: AttemptEnd }>
  | Readonly<{
      kind: "faulted";
      attempt: CellAttempt;
      failure: Variant<AttemptLifecycle, "failed">;
      since: LogicalTime;
    }>
>;

export type CellState = Readonly<{
  id: CellId;
  slot: CarrierSlot;
  committed: CommittedCell;
  phase: CellPhase;
}>;

export type StoredCellState = Readonly<{
  id: CellId;
  slot: CarrierSlot;
  committed: CommittedCell;
  pending: null;
  hold: HoldState;
  attempt:
    | (CellAttempt &
        Readonly<{
          lifecycle: AttemptLifecycle;
        }>)
    | null;
  prepared: readonly BoundaryCandidate[];
}>;

export type ScheduledEvent = Readonly<{ order: OrderKey }> &
  StrictUnion<
    | Readonly<{
        kind: "task-boundary";
        task: TaskId;
        carrierStep: number | null;
      }>
    | Readonly<{ kind: "native-event"; task: TaskId; event: NativeEvent }>
    | Readonly<{ kind: "native-terminal"; task: TaskId; terminal: Terminal }>
    | Readonly<{
        kind: "availability-edge";
        resource: ResourceId;
        cause: AvailabilityId | CommandId;
      }>
    | Readonly<{ kind: "command"; command: CommandId }>
    | Readonly<{ kind: "hold-expiry"; cell: CellId }>
    | Readonly<{ kind: "hold-entry"; cell: CellId }>
  >;

export type RunStatus = StrictUnion<
  | Readonly<{ kind: "ready" }>
  | Readonly<{ kind: "advancing" }>
  | Readonly<{ kind: "awaiting-inspection"; task: TaskId }>
  | Readonly<{ kind: "awaiting-execution"; need: ExecutionNeed }>
  | Readonly<{ kind: "paused"; command: CommandId; boundary: LogicalTime }>
  | Readonly<{ kind: "blocked"; tasks: readonly [TaskId, ...TaskId[]] }>
  | Readonly<{ kind: "completed"; completedAt: LogicalTime }>
  | Readonly<{
      kind: "stopped-at-limit";
      limit: "horizon" | "events";
      unfinished: readonly TaskId[];
    }>
>;

export type RunState = Readonly<{
  identity: ExecutionIdentity;
  definition: AdmittedScenario;
  position: RunPosition;
  status: RunStatus;
  arrivals: readonly ArrivalSourceState[];
  instances: readonly WorkflowInstanceState[];
  tasks: readonly TaskState[];
  resources: readonly ResourceState[];
  storages: readonly StorageState[];
  carriers: readonly CarrierState[];
  lots: readonly LotState[];
  cells: readonly CellState[];
  scheduled: readonly ScheduledEvent[];
  commands: readonly Readonly<{
    command: ControlCommand;
    receipt: CommandReceipt;
  }>[];
  events: readonly AcceptedEvent[];
}>;

export type StoredRunState = Readonly<
  Omit<RunState, "cells"> & { cells: readonly StoredCellState[] }
>;

export type DrainStatus =
  | Readonly<{ kind: "drained"; at: LogicalTime }>
  | Readonly<{
      kind: "draining";
      openSources: readonly ArrivalSourceId[];
      openInstances: readonly WorkflowInstanceId[];
      boundCarriers: readonly CarrierId[];
    }>
  | Readonly<{
      kind: "blocked";
      tasks: readonly [TaskId, ...TaskId[]];
    }>;

export function drainStatus(run: RunState): DrainStatus {
  if (run.status.kind === "blocked")
    return { kind: "blocked", tasks: run.status.tasks };
  const openSources: ArrivalSourceId[] = [];
  for (const source of run.arrivals)
    if (source.kind === "open") openSources.push(source.id);
  const openInstances: WorkflowInstanceId[] = [];
  for (const instance of run.instances)
    if (instance.kind === "open") openInstances.push(instance.id);
  const boundCarriers: CarrierId[] = [];
  for (const carrier of run.carriers)
    if (carrier.bound !== null || carrier.custody.kind !== "stored")
      boundCarriers.push(carrier.id);
  return openSources.length + openInstances.length + boundCarriers.length === 0
    ? { kind: "drained", at: run.position.time }
    : { kind: "draining", openSources, openInstances, boundCarriers };
}
