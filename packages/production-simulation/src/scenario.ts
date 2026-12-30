import type { StrictUnion, Variant } from "@kiji-kinetics/type-utils";
import type {
  ArrivalSourceId,
  AvailabilityId,
  BatchProgramId,
  CarrierId,
  CarrierRole,
  CellId,
  ConfigurationId,
  DestinationId,
  HoldModelId,
  LotId,
  LotKey,
  LocationId,
  MeasurementId,
  ProductId,
  ResourceId,
  ScenarioId,
  Sha256Hex,
  SkillId,
  SourceId,
  StorageId,
  TaskKey,
  WorkflowId,
} from "./identity.ts";
import type { MaterialQuantity, MaterialUnit } from "./quantity.ts";
import type {
  Interval,
  LogicalTime,
  TICK_MICROSECONDS,
  TickDuration,
} from "./time.ts";

export type Provenance = "model" | "measured" | "assumed";

export const DISPATCH_POLICY = "priority-arrival-task/1";
export const SCENARIO_SCHEMA_VERSION = 5;
export const MAX_EVENT_CAP = 50_000;

export type SourceRevision = Readonly<{
  id: SourceId;
  revision: number;
  digest: Sha256Hex;
}>;

export type ProductDefinition = Readonly<{
  id: ProductId;
  unit: MaterialUnit;
}>;

export type ReportingRole =
  "final-output" | "intermediate-stock" | "rejected-output" | "loss";
export type ReportingDestination = Readonly<{
  id: DestinationId;
  role: ReportingRole;
  product: ProductId;
}>;

export type ResourceClaim = Readonly<{
  resource: ResourceId;
  units: number;
  configuration: ConfigurationId | null;
}>;

export type Changeover = Readonly<{
  from: ConfigurationId;
  to: ConfigurationId;
  duration: TickDuration;
  evidence: Provenance;
  claims: readonly ResourceClaim[];
}>;

export type TravelRoute = Readonly<{
  from: LocationId;
  to: LocationId;
  duration: TickDuration;
  evidence: Provenance;
}>;

export type BatchProgram = Readonly<{
  id: BatchProgramId;
  duration: TickDuration;
  evidence: Provenance;
}>;

export type ResourceDefinition = Readonly<{ id: ResourceId }> &
  StrictUnion<
    | Readonly<{
        kind: "batch";
        capacity: number;
        configuration: null;
        storage: StorageId;
        loadWindow: TickDuration;
        programs: readonly BatchProgram[];
      }>
    | Readonly<{
        kind: "capacity";
        capacity: number;
        configuration: Readonly<{
          initial: ConfigurationId;
          changeovers: readonly Changeover[];
        }> | null;
      }>
    | Readonly<{
        kind: "worker";
        capacity: 1;
        configuration: null;
        initialLocation: LocationId;
        travel: readonly TravelRoute[];
      }>
  >;

export type StorageCapacity =
  | Readonly<{ kind: "carriers"; slots: number; product?: never }>
  | Readonly<{
      kind: "material";
      product: ProductId;
      quantity: MaterialQuantity;
      slots?: never;
    }>;

export type StorageDefinition = Readonly<{
  id: StorageId;
  capacity: StorageCapacity;
  cell: CellId | null;
}>;

export type CarrierDefinition = Readonly<{
  id: CarrierId;
  storage: StorageId;
}>;

export type PhysicalCellDefinition = Readonly<{
  id: CellId;
  modelHash: Sha256Hex;
  controllerSourceHash: Sha256Hex;
  timestepMicroseconds: typeof TICK_MICROSECONDS;
  carrierSlots: 0 | 1;
  holdModel: HoldModelId | null;
}>;

export type InitialLot = Readonly<{
  id: LotId;
  product: ProductId;
  quantity: MaterialQuantity;
  storage: StorageId;
}>;

export type NativeOperation = Readonly<{
  cell: CellId;
  skill: SkillId;
  parameters: Sha256Hex;
}>;

export type DecisionOutcome = "accept" | "reject";

export type DecisionGuard = Readonly<{
  inspection: TaskKey;
  outcome: DecisionOutcome;
}>;

export type DecisionRule = StrictUnion<
  | Readonly<{
      kind: "scripted";
      outcomes: readonly [DecisionOutcome, ...DecisionOutcome[]];
    }>
  | Readonly<{
      kind: "measurement";
      lot: LotKey;
      minimum: number;
      maximum: number;
    }>
>;

export type UnconditionalExecutor = StrictUnion<
  | Readonly<{
      kind: "inspection";
      when?: DecisionGuard;
      rule?: DecisionRule;
    }>
  | Readonly<{
      kind: "batch";
      resource: ResourceId;
      program: BatchProgramId;
      carrier: CarrierRole;
      load: TaskKey;
      unload: TaskKey;
    }>
  | Readonly<{
      kind: "declared";
      duration: TickDuration;
      evidence: Provenance;
    }>
  | Readonly<{
      kind: "attended";
      duration: TickDuration;
      evidence: Provenance;
      workers: readonly [ResourceId, ...ResourceId[]];
      preference?: readonly WorkerPreference[];
      start: LocationId;
      finish: LocationId;
    }>
  | Readonly<{
      kind: "native";
      operation: NativeOperation;
    }>
>;

export type WorkerPreference = Readonly<{ worker: ResourceId; at: LocationId }>;

export type TaskExecutor = StrictUnion<
  | UnconditionalExecutor
  | Readonly<{
      kind: "after-inspection";
      inspection: TaskKey;
      outcome: "accept" | "reject";
      work: Variant<UnconditionalExecutor, "declared" | "attended">;
    }>
>;

export function executionWork(executor: TaskExecutor): UnconditionalExecutor {
  return executor.kind === "after-inspection" ? executor.work : executor;
}

export type MaterialInput =
  | Readonly<{
      kind: "pool";
      product: ProductId;
      quantity: MaterialQuantity;
      lot?: never;
    }>
  | Readonly<{
      kind: "lot";
      lot: LotKey;
      quantity: MaterialQuantity;
      product?: never;
    }>;

export type LotHolder =
  | Readonly<{ kind: "storage"; storage: StorageId; carrier?: never }>
  | Readonly<{ kind: "carrier"; carrier: CarrierRole; storage?: never }>;

export type MaterialOutput = StrictUnion<
  | Readonly<{
      kind: "inspection-exit";
      inspections: readonly TaskKey[];
      product: ProductId;
      quantity: MaterialQuantity;
      destination: DestinationId;
      rejectedProduct: ProductId;
      rejectedDestination: DestinationId;
    }>
  | Readonly<{
      kind: "lot";
      lot: LotKey;
      product: ProductId;
      quantity: MaterialQuantity;
      holder: LotHolder;
      disposition: "released" | "held";
      report: DestinationId | null;
      destination?: never;
    }>
  | Readonly<{
      kind: "exit";
      product: ProductId;
      quantity: MaterialQuantity;
      destination: DestinationId;
      lot?: never;
      holder?: never;
      disposition?: never;
      report?: never;
    }>
  | Readonly<{
      kind: "measured-lot";
      lot: LotKey;
      product: ProductId;
      measurement: MeasurementId;
      bound: MaterialQuantity;
      holder: LotHolder;
      disposition: "released" | "held";
      report: DestinationId | null;
      destination?: never;
    }>
  | Readonly<{
      kind: "measured-exit";
      product: ProductId;
      measurement: MeasurementId;
      bound: MaterialQuantity;
      destination: DestinationId;
      lot?: never;
      holder?: never;
      disposition?: never;
      report?: never;
    }>
>;

export function outputCeiling(output: MaterialOutput): MaterialQuantity {
  return output.kind === "measured-lot" || output.kind === "measured-exit"
    ? output.bound
    : output.quantity;
}

export type MoveTiming =
  | Readonly<{
      kind: "declared";
      pickupAfter: TickDuration;
      placementAfter: TickDuration;
    }>
  | Readonly<{ kind: "native"; pickupAfter?: never; placementAfter?: never }>;

export type CarrierStep =
  | Readonly<{
      kind: "acquire";
      role: CarrierRole;
      from: StorageId;
      to?: never;
      timing?: never;
    }>
  | Readonly<{
      kind: "move";
      role: CarrierRole;
      from: StorageId;
      to: StorageId;
      timing: MoveTiming;
    }>
  | Readonly<{
      kind: "release";
      role: CarrierRole;
      from?: never;
      to?: never;
      timing?: never;
    }>;

export type TaskDefinition = Readonly<{
  key: TaskKey;
  priority: number;
  releaseAfter: TickDuration;
  prerequisites: readonly TaskKey[];
  claims: readonly ResourceClaim[];
  executor: TaskExecutor;
  inputs: readonly MaterialInput[];
  outputs: readonly MaterialOutput[];
  releases: readonly LotKey[];
  carriers: readonly CarrierStep[];
}>;

export type WorkflowDefinition = Readonly<{
  id: WorkflowId;
  revision: Sha256Hex;
  demand: "order" | "production";
  tasks: readonly TaskDefinition[];
}>;

export type ArrivalSource = Readonly<{
  id: ArrivalSourceId;
  workflow: WorkflowId;
}> &
  (
    | Readonly<{
        kind: "explicit";
        arrivals: readonly Readonly<{ time: LogicalTime; quantity: number }>[];
        first?: never;
        interval?: never;
        limit?: never;
      }>
    | Readonly<{
        kind: "periodic";
        first: LogicalTime;
        interval: TickDuration;
        limit:
          | Readonly<{ kind: "count"; count: number }>
          | Readonly<{ kind: "until"; end: LogicalTime }>;
        arrivals?: never;
      }>
  );

export type AvailabilityInterval = Readonly<{
  id: AvailabilityId;
  resource: ResourceId;
  interval: Interval;
}>;

export type RunLimits = Readonly<{
  horizon: LogicalTime;
  eventCap: number;
}>;

export type InstanceTaskReference = Readonly<{
  source: ArrivalSourceId;
  sequence: number;
  key: TaskKey;
}>;

export type InstanceDependency = Readonly<{
  task: InstanceTaskReference;
  prerequisite: InstanceTaskReference;
}>;

export type CompiledScenario = Readonly<{
  schemaVersion: typeof SCENARIO_SCHEMA_VERSION;
  id: ScenarioId;
  policy: typeof DISPATCH_POLICY;
  sources: readonly SourceRevision[];
  limits: RunLimits;
  products: readonly ProductDefinition[];
  destinations: readonly ReportingDestination[];
  resources: readonly ResourceDefinition[];
  storages: readonly StorageDefinition[];
  carriers: readonly CarrierDefinition[];
  cells: readonly PhysicalCellDefinition[];
  stock: readonly InitialLot[];
  workflows: readonly WorkflowDefinition[];
  arrivals: readonly ArrivalSource[];
  dependencies: readonly InstanceDependency[];
  availability: readonly AvailabilityInterval[];
}>;
