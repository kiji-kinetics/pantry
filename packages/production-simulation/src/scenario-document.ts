import { Type, type TSchema } from "typebox";
import {
  DecisionOutcomeSchema,
  DemandKindSchema,
  EvidenceProvenanceSchema,
  IntervalSchema,
  LogicalTimeSchema,
  LotDispositionSchema,
  MaterialQuantitySchema,
  MaterialUnitSchema,
  NaturalSchema,
  NullableConfigurationIdSchema,
  PositiveSchema,
  ReportingRoleSchema,
  SafeIntegerSchema,
  Sha256HexSchema,
  TickDurationSchema,
  TravelRouteSchema,
  WorkerIdsSchema,
  authoredIdSchema,
  checkSchema,
  decodeSchema,
  nullable,
  storedIdSchema,
  strictObject,
} from "./document-schemas.ts";
import type * as S from "./scenario.ts";
import { SCENARIO_SCHEMA_VERSION } from "./scenario.ts";

const TaskReferenceSchema = strictObject({
  source: authoredIdSchema("arrival-source"),
  sequence: NaturalSchema,
  key: authoredIdSchema("task-key"),
});

const DependencySchema = strictObject({
  task: TaskReferenceSchema,
  prerequisite: TaskReferenceSchema,
});

const SourceRevisionSchema = strictObject({
  id: authoredIdSchema("source"),
  revision: NaturalSchema,
  digest: Sha256HexSchema,
});

const ProductDefinitionSchema = strictObject({
  id: authoredIdSchema("product"),
  unit: MaterialUnitSchema,
});

const ReportingDestinationSchema = strictObject({
  id: authoredIdSchema("destination"),
  role: ReportingRoleSchema,
  product: authoredIdSchema("product"),
});

const ResourceClaimSchema = strictObject({
  resource: authoredIdSchema("resource"),
  units: PositiveSchema,
  configuration: NullableConfigurationIdSchema,
});

const ChangeoverSchema = strictObject({
  from: authoredIdSchema("configuration"),
  to: authoredIdSchema("configuration"),
  duration: TickDurationSchema,
  evidence: EvidenceProvenanceSchema,
  claims: Type.Array(ResourceClaimSchema),
});

const ResourceConfigurationSchema = strictObject({
  initial: authoredIdSchema("configuration"),
  changeovers: Type.Array(ChangeoverSchema),
});

const BatchProgramSchema = strictObject({
  id: authoredIdSchema("batch-program"),
  duration: TickDurationSchema,
  evidence: EvidenceProvenanceSchema,
});

const ResourceDefinitionSchema = Type.Union([
  strictObject({
    kind: Type.Literal("batch"),
    id: authoredIdSchema("resource"),
    capacity: PositiveSchema,
    configuration: Type.Null(),
    storage: authoredIdSchema("storage"),
    loadWindow: TickDurationSchema,
    programs: Type.Array(BatchProgramSchema),
  }),
  strictObject({
    kind: Type.Literal("capacity"),
    id: authoredIdSchema("resource"),
    capacity: PositiveSchema,
    configuration: nullable(ResourceConfigurationSchema),
  }),
  strictObject({
    kind: Type.Literal("worker"),
    id: authoredIdSchema("resource"),
    capacity: Type.Literal(1),
    configuration: Type.Null(),
    initialLocation: authoredIdSchema("location"),
    travel: Type.Array(TravelRouteSchema),
  }),
]);

const StorageCapacitySchema = Type.Union([
  strictObject({
    kind: Type.Literal("carriers"),
    slots: PositiveSchema,
  }),
  strictObject({
    kind: Type.Literal("material"),
    product: authoredIdSchema("product"),
    quantity: MaterialQuantitySchema,
  }),
]);

const StorageDefinitionSchema = strictObject({
  id: authoredIdSchema("storage"),
  capacity: StorageCapacitySchema,
  cell: nullable(authoredIdSchema("cell")),
});

const CarrierDefinitionSchema = strictObject({
  id: authoredIdSchema("carrier"),
  storage: authoredIdSchema("storage"),
});

const PhysicalCellDefinitionSchema = strictObject({
  id: authoredIdSchema("cell"),
  modelHash: Sha256HexSchema,
  controllerSourceHash: Sha256HexSchema,
  timestepMicroseconds: Type.Literal(2000),
  carrierSlots: Type.Union([Type.Literal(0), Type.Literal(1)]),
  holdModel: nullable(authoredIdSchema("hold-model")),
});

const InitialLotSchema = strictObject({
  id: authoredIdSchema("lot"),
  product: authoredIdSchema("product"),
  quantity: MaterialQuantitySchema,
  storage: authoredIdSchema("storage"),
});

const NativeOperationSchema = strictObject({
  cell: authoredIdSchema("cell"),
  skill: authoredIdSchema("skill"),
  parameters: Sha256HexSchema,
});

const WorkerPreferenceSchema = strictObject({
  worker: authoredIdSchema("resource"),
  at: authoredIdSchema("location"),
});

const DecisionGuardSchema = strictObject({
  inspection: authoredIdSchema("task-key"),
  outcome: DecisionOutcomeSchema,
});

const DecisionRuleSchema = Type.Union([
  strictObject({
    kind: Type.Literal("scripted"),
    outcomes: Type.Array(DecisionOutcomeSchema, { minItems: 1 }),
  }),
  Type.Refine(
    strictObject({
      kind: Type.Literal("measurement"),
      lot: authoredIdSchema("lot-key"),
      minimum: Type.Number(),
      maximum: Type.Number(),
    }),
    (value) => value.minimum <= value.maximum,
  ),
]);

const DeclaredExecutorSchema = strictObject({
  kind: Type.Literal("declared"),
  duration: TickDurationSchema,
  evidence: EvidenceProvenanceSchema,
});

const AttendedExecutorSchema = Type.Codec(
  strictObject({
    kind: Type.Literal("attended"),
    duration: TickDurationSchema,
    evidence: EvidenceProvenanceSchema,
    workers: WorkerIdsSchema,
    preference: Type.Optional(Type.Array(WorkerPreferenceSchema)),
    start: authoredIdSchema("location"),
    finish: authoredIdSchema("location"),
  }),
)
  .Decode((value) => {
    const { preference, ...rest } = value;
    return preference === undefined ? rest : { ...rest, preference };
  })
  .Encode((value) => value);

const InspectionExecutorSchema = Type.Codec(
  strictObject({
    kind: Type.Literal("inspection"),
    when: Type.Optional(DecisionGuardSchema),
    rule: Type.Optional(DecisionRuleSchema),
  }),
)
  .Decode((value) => {
    const { when, rule, ...rest } = value;
    return {
      ...rest,
      ...(when === undefined ? {} : { when }),
      ...(rule === undefined ? {} : { rule }),
    };
  })
  .Encode((value) => value);

const TaskExecutorSchema: TSchema = Type.Union([
  strictObject({
    kind: Type.Literal("after-inspection"),
    inspection: authoredIdSchema("task-key"),
    outcome: DecisionOutcomeSchema,
    work: Type.Union([DeclaredExecutorSchema, AttendedExecutorSchema]),
  }),
  InspectionExecutorSchema,
  strictObject({
    kind: Type.Literal("batch"),
    resource: authoredIdSchema("resource"),
    program: authoredIdSchema("batch-program"),
    carrier: authoredIdSchema("carrier-role"),
    load: authoredIdSchema("task-key"),
    unload: authoredIdSchema("task-key"),
  }),
  AttendedExecutorSchema,
  DeclaredExecutorSchema,
  strictObject({
    kind: Type.Literal("native"),
    operation: NativeOperationSchema,
  }),
]);

const MaterialInputSchema = Type.Union([
  strictObject({
    kind: Type.Literal("pool"),
    product: authoredIdSchema("product"),
    quantity: MaterialQuantitySchema,
  }),
  strictObject({
    kind: Type.Literal("lot"),
    lot: authoredIdSchema("lot-key"),
    quantity: MaterialQuantitySchema,
  }),
]);

const LotHolderSchema = Type.Union([
  strictObject({
    kind: Type.Literal("storage"),
    storage: authoredIdSchema("storage"),
  }),
  strictObject({
    kind: Type.Literal("carrier"),
    carrier: authoredIdSchema("carrier-role"),
  }),
]);

const MaterialOutputSchema = Type.Union([
  strictObject({
    kind: Type.Literal("inspection-exit"),
    inspections: Type.Array(authoredIdSchema("task-key")),
    product: authoredIdSchema("product"),
    quantity: MaterialQuantitySchema,
    destination: authoredIdSchema("destination"),
    rejectedProduct: authoredIdSchema("product"),
    rejectedDestination: authoredIdSchema("destination"),
  }),
  strictObject({
    kind: Type.Literal("lot"),
    lot: authoredIdSchema("lot-key"),
    product: authoredIdSchema("product"),
    quantity: MaterialQuantitySchema,
    holder: LotHolderSchema,
    disposition: LotDispositionSchema,
    report: nullable(authoredIdSchema("destination")),
  }),
  strictObject({
    kind: Type.Literal("exit"),
    product: authoredIdSchema("product"),
    quantity: MaterialQuantitySchema,
    destination: authoredIdSchema("destination"),
  }),
  strictObject({
    kind: Type.Literal("measured-lot"),
    lot: authoredIdSchema("lot-key"),
    product: authoredIdSchema("product"),
    measurement: authoredIdSchema("measurement"),
    bound: MaterialQuantitySchema,
    holder: LotHolderSchema,
    disposition: LotDispositionSchema,
    report: nullable(authoredIdSchema("destination")),
  }),
  strictObject({
    kind: Type.Literal("measured-exit"),
    product: authoredIdSchema("product"),
    measurement: authoredIdSchema("measurement"),
    bound: MaterialQuantitySchema,
    destination: authoredIdSchema("destination"),
  }),
]);

const MoveTimingSchema = Type.Union([
  strictObject({ kind: Type.Literal("native") }),
  strictObject({
    kind: Type.Literal("declared"),
    pickupAfter: TickDurationSchema,
    placementAfter: TickDurationSchema,
  }),
]);

const CarrierStepSchema = Type.Union([
  strictObject({
    kind: Type.Literal("acquire"),
    role: authoredIdSchema("carrier-role"),
    from: authoredIdSchema("storage"),
  }),
  strictObject({
    kind: Type.Literal("move"),
    role: authoredIdSchema("carrier-role"),
    from: authoredIdSchema("storage"),
    to: authoredIdSchema("storage"),
    timing: MoveTimingSchema,
  }),
  strictObject({
    kind: Type.Literal("release"),
    role: authoredIdSchema("carrier-role"),
  }),
]);

const TaskDefinitionSchema = strictObject({
  key: authoredIdSchema("task-key"),
  priority: SafeIntegerSchema,
  releaseAfter: TickDurationSchema,
  prerequisites: Type.Array(storedIdSchema("task-key")),
  claims: Type.Array(ResourceClaimSchema),
  executor: TaskExecutorSchema,
  inputs: Type.Array(MaterialInputSchema),
  outputs: Type.Array(MaterialOutputSchema),
  releases: Type.Array(storedIdSchema("lot-key")),
  carriers: Type.Array(CarrierStepSchema),
});

const WorkflowDefinitionSchema = strictObject({
  id: authoredIdSchema("workflow"),
  revision: Sha256HexSchema,
  demand: DemandKindSchema,
  tasks: Type.Array(TaskDefinitionSchema),
});

const ExplicitArrivalSchema = strictObject({
  time: LogicalTimeSchema,
  quantity: PositiveSchema,
});

const ArrivalLimitSchema = Type.Union([
  strictObject({
    kind: Type.Literal("count"),
    count: PositiveSchema,
  }),
  strictObject({
    kind: Type.Literal("until"),
    end: LogicalTimeSchema,
  }),
]);

const ArrivalSourceSchema = Type.Union([
  strictObject({
    kind: Type.Literal("explicit"),
    id: authoredIdSchema("arrival-source"),
    workflow: authoredIdSchema("workflow"),
    arrivals: Type.Array(ExplicitArrivalSchema),
  }),
  strictObject({
    kind: Type.Literal("periodic"),
    id: authoredIdSchema("arrival-source"),
    workflow: authoredIdSchema("workflow"),
    first: LogicalTimeSchema,
    interval: TickDurationSchema,
    limit: ArrivalLimitSchema,
  }),
]);

const AvailabilityIntervalSchema = strictObject({
  id: authoredIdSchema("availability"),
  resource: authoredIdSchema("resource"),
  interval: IntervalSchema,
});

const CompiledScenarioSchema = strictObject({
  schemaVersion: Type.Literal(SCENARIO_SCHEMA_VERSION),
  id: authoredIdSchema("scenario"),
  policy: Type.Literal("priority-arrival-task/1"),
  sources: Type.Array(SourceRevisionSchema),
  limits: strictObject({
    horizon: LogicalTimeSchema,
    eventCap: PositiveSchema,
  }),
  products: Type.Array(ProductDefinitionSchema),
  destinations: Type.Array(ReportingDestinationSchema),
  resources: Type.Array(ResourceDefinitionSchema),
  storages: Type.Array(StorageDefinitionSchema),
  carriers: Type.Array(CarrierDefinitionSchema),
  cells: Type.Array(PhysicalCellDefinitionSchema),
  stock: Type.Array(InitialLotSchema),
  workflows: Type.Array(WorkflowDefinitionSchema),
  arrivals: Type.Array(ArrivalSourceSchema),
  dependencies: Type.Array(DependencySchema),
  availability: Type.Array(AvailabilityIntervalSchema),
});

/** Decodes the wire shape once; admission then checks its domain relationships. */
export function readScenario(raw: unknown): S.CompiledScenario {
  return decodeSchema<S.CompiledScenario>(CompiledScenarioSchema, raw);
}

export function readTravelRoute(raw: unknown): S.TravelRoute {
  return checkSchema<S.TravelRoute>(TravelRouteSchema, raw);
}
