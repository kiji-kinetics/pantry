import type {
  ArrivalSourceId,
  CellId,
  CommandId,
  ExecutionId,
  HostSessionId,
  ResourceId,
  RunId,
  TaskId,
  StorageId,
  ProductId,
  DestinationId,
  LocationId,
  LotId,
  Sha256Hex,
} from "./identity.ts";
import type { CheckpointRef } from "./physics.ts";
import type { Interval, LogicalTime, TickDuration } from "./time.ts";
import type { Provenance, TravelRoute } from "./scenario.ts";
import type { StrictUnion } from "@kiji-kinetics/type-utils";

export type RecoveryRequest = Readonly<{
  task: TaskId;
  resource: ResourceId;
  storage: StorageId;
  handling: TickDuration;
  attendance: StrictUnion<
    | Readonly<{ kind: "in-place" }>
    | Readonly<{ kind: "worker"; location: LocationId }>
  >;
  evidence: Provenance;
  reports: readonly Readonly<{
    product: ProductId;
    destination: DestinationId;
  }>[];
}>;

export type CommandTarget = Readonly<{
  commandId: CommandId;
  runId: RunId;
  executionId: ExecutionId;
  hostSession: HostSessionId;
  expectedControlRevision: number;
}>;

export type InspectionRequest = Readonly<{
  task: TaskId;
  definition: Sha256Hex;
  lots: readonly LotId[];
  outcome: "accept" | "reject";
  note: string;
}>;

export type ControlCommand = CommandTarget &
  StrictUnion<
    | Readonly<{
        kind: "withhold-resource";
        resource: ResourceId;
        interval: Interval;
      }>
    | Readonly<{
        kind: "update-worker-travel";
        resource: ResourceId;
        travel: readonly TravelRoute[];
      }>
    | Readonly<{ kind: "close-arrivals"; source: ArrivalSourceId }>
    | Readonly<{ kind: "extend-horizon"; horizon: LogicalTime }>
    | (Readonly<{ kind: "inspect" }> & InspectionRequest)
    | Readonly<{ kind: "pause" }>
    | Readonly<{ kind: "resume" }>
    | (Readonly<{ kind: "recover" }> & RecoveryRequest)
  >;

export type CommandRejection =
  | "inspection_unavailable"
  | "inspection_binding_mismatch"
  | "inspection_already_recorded"
  | "wrong_run"
  | "wrong_execution"
  | "wrong_host_session"
  | "stale_control_revision"
  | "conflicting_payload"
  | "unknown_target"
  | "invalid_worker_travel"
  | "inside_accepted_history"
  | "horizon_not_extended"
  | "not_paused"
  | "already_paused"
  | "not_advancing"
  | "boundary_unsettled"
  | "run_finished"
  | "recovery_unavailable"
  | "recovery_resource_busy"
  | "recovery_destination_full";

export type CommandReceipt = Readonly<{
  commandId: CommandId;
  runId: RunId;
  executionId: ExecutionId;
}> &
  (
    | Readonly<{
        status: "accepted";
        controlRevision: number;
        eventSequence: number;
        effectiveAt: LogicalTime;
        reason?: never;
      }>
    | Readonly<{
        status: "rejected";
        reason: CommandRejection;
        controlRevision?: never;
        eventSequence?: never;
        effectiveAt?: never;
      }>
  );

export type PauseSettlement = Readonly<{ commandId: CommandId }> &
  (
    | Readonly<{
        kind: "settled";
        boundary: LogicalTime;
        cells: readonly Readonly<{ cell: CellId; checkpoint: CheckpointRef }>[];
      }>
    | Readonly<{
        kind: "recovery-required";
        cells: readonly CellId[];
        boundary?: never;
      }>
  );
