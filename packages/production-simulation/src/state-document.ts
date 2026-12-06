import { isRecord } from "@kiji-kinetics/std";
import { Type, type TSchema } from "typebox";
import type { AdmittedScenario } from "./admission.ts";
import { BlockerSchema } from "./blocker-document.ts";
import { cellFromStored } from "./cell-phase.ts";
import type { CommandReceipt, ControlCommand } from "./commands.ts";
import {
  AllocationKindSchema,
  DecisionOutcomeSchema,
  DemandKindSchema,
  EvidenceProvenanceSchema,
  IntervalSchema,
  LogicalTimeSchema,
  LotDispositionSchema,
  MaterialQuantitySchema,
  NaturalSchema,
  NullableConfigurationIdSchema,
  PositiveSchema,
  RecoveryHandlingSchema,
  RunLimitSchema,
  Sha256HexSchema,
  StepCountSchema,
  TickDurationSchema,
  TravelRouteSchema,
  authoredIdSchema,
  checkSchema,
  checkTagged,
  decodeSchema,
  decodeTagged,
  nullable,
  storedIdSchema,
  strictObject,
} from "./document-schemas.ts";
import { InvalidDocument, array, requireValue } from "./document-values.ts";
import {
  ArrivalOrderSchema,
  acceptedEvent,
  readOrderKey,
} from "./event-document.ts";
import {
  AttemptLifecycleSchema,
  CarrierDispositionSchema,
  CarrierSlotSchema,
  CheckpointRefSchema,
  DispatchOriginSchema,
  HoldStateSchema,
  NativeEventSchema,
  TerminalSchema,
} from "./physics-document.ts";
import type * as S from "./state.ts";
import {
  STORAGE_CONTENTS_FIELDS,
  hasUniqueStorageContents,
} from "./storage-document.ts";

const ParentExecutionSchema = strictObject({
  snapshot: storedIdSchema("snapshot"),
  execution: storedIdSchema("execution"),
});

const ExecutionIdentitySchema = strictObject({
  runId: storedIdSchema("run"),
  executionId: storedIdSchema("execution"),
  hostSession: storedIdSchema("host-session"),
  bundle: nullable(Sha256HexSchema),
  parent: nullable(ParentExecutionSchema),
});

const PositionSchema = strictObject({
  time: LogicalTimeSchema,
  eventSequence: NaturalSchema,
  controlRevision: NaturalSchema,
  horizon: LogicalTimeSchema,
});

// Hosts only publish saves at a completed boundary (5 resumable status kinds).
const RUN_STATUS_SCHEMAS: Readonly<Record<string, TSchema>> = {
  "awaiting-inspection": strictObject({
    kind: Type.Literal("awaiting-inspection"),
    task: storedIdSchema("task"),
  }),
  paused: strictObject({
    kind: Type.Literal("paused"),
    command: storedIdSchema("command"),
    boundary: LogicalTimeSchema,
  }),
  blocked: strictObject({
    kind: Type.Literal("blocked"),
    tasks: Type.Array(storedIdSchema("task"), { minItems: 1 }),
  }),
  completed: strictObject({
    kind: Type.Literal("completed"),
    completedAt: LogicalTimeSchema,
  }),
  "stopped-at-limit": strictObject({
    kind: Type.Literal("stopped-at-limit"),
    limit: RunLimitSchema,
    unfinished: Type.Array(storedIdSchema("task")),
  }),
};

const TASK_SUBJECT_SCHEMAS: Readonly<Record<S.TaskSubject["kind"], TSchema>> = {
  workflow: strictObject({
    kind: Type.Literal("workflow"),
    instance: storedIdSchema("workflow-instance"),
    key: storedIdSchema("task-key"),
  }),
  changeover: strictObject({
    kind: Type.Literal("changeover"),
    resource: storedIdSchema("resource"),
    from: storedIdSchema("configuration"),
    to: storedIdSchema("configuration"),
    cause: storedIdSchema("task"),
  }),
};

const TaskSubjectSchema = Type.Union(Object.values(TASK_SUBJECT_SCHEMAS));

export function readTaskSubject(raw: unknown): S.TaskSubject {
  return checkTagged<S.TaskSubject>(TASK_SUBJECT_SCHEMAS, raw);
}

const RecoveryAttendanceSchema = Type.Union([
  strictObject({ kind: Type.Literal("in-place") }),
  strictObject({
    kind: Type.Literal("worker"),
    location: storedIdSchema("location"),
  }),
]);

const RecoveryReportSchema = strictObject({
  product: storedIdSchema("product"),
  destination: storedIdSchema("destination"),
});

const RECOVERY_REQUEST_FIELDS = {
  task: storedIdSchema("task"),
  resource: storedIdSchema("resource"),
  storage: storedIdSchema("storage"),
  handling: RecoveryHandlingSchema,
  attendance: RecoveryAttendanceSchema,
  evidence: EvidenceProvenanceSchema,
  reports: Type.Array(RecoveryReportSchema),
};

const RecoveryStateSchema = strictObject({
  ...RECOVERY_REQUEST_FIELDS,
  command: storedIdSchema("command"),
  attempt: storedIdSchema("attempt"),
  carrier: storedIdSchema("carrier"),
  startedAt: LogicalTimeSchema,
  arrivesAt: LogicalTimeSchema,
  removesAt: LogicalTimeSchema,
  phase: Type.Union([Type.Literal("handling"), Type.Literal("returning")]),
});

const TASK_HEAD = {
  id: storedIdSchema("task"),
  subject: TaskSubjectSchema,
};

const TASK_FAILED_BASE = {
  ...TASK_HEAD,
  startedAt: LogicalTimeSchema,
  failedAt: LogicalTimeSchema,
  attempt: storedIdSchema("attempt"),
  disposition: CarrierDispositionSchema,
};

const TASK_STATE_SCHEMAS: Readonly<Record<S.TaskState["kind"], TSchema>> = {
  skipped: strictObject({
    ...TASK_HEAD,
    kind: Type.Literal("skipped"),
    completedAt: LogicalTimeSchema,
    inspection: storedIdSchema("task"),
    outcome: DecisionOutcomeSchema,
  }),
  waiting: strictObject({
    ...TASK_HEAD,
    kind: Type.Literal("waiting"),
    since: LogicalTimeSchema,
    blockers: Type.Array(BlockerSchema),
  }),
  executing: strictObject({
    ...TASK_HEAD,
    kind: Type.Literal("executing"),
    startedAt: LogicalTimeSchema,
    attempt: nullable(storedIdSchema("attempt")),
    completesAt: nullable(LogicalTimeSchema),
  }),
  completed: strictObject({
    ...TASK_HEAD,
    kind: Type.Literal("completed"),
    startedAt: LogicalTimeSchema,
    completedAt: LogicalTimeSchema,
  }),
  "recovery-required": strictObject({
    ...TASK_FAILED_BASE,
    kind: Type.Literal("recovery-required"),
  }),
  recovering: strictObject({
    ...TASK_FAILED_BASE,
    kind: Type.Literal("recovering"),
    recovery: RecoveryStateSchema,
  }),
  "recovery-failed": strictObject({
    ...TASK_FAILED_BASE,
    kind: Type.Literal("recovery-failed"),
    recovery: RecoveryStateSchema,
  }),
  failed: strictObject({
    ...TASK_FAILED_BASE,
    kind: Type.Literal("failed"),
    resolvedAt: LogicalTimeSchema,
  }),
  cancelled: strictObject({
    ...TASK_HEAD,
    kind: Type.Literal("cancelled"),
    cause: storedIdSchema("task"),
    cancelledAt: LogicalTimeSchema,
  }),
};

function readTaskState(raw: unknown): S.TaskState {
  if (!isRecord(raw) || typeof raw.kind !== "string") {
    throw new InvalidDocument("Invalid simulation document");
  }
  const schema = Object.hasOwn(TASK_STATE_SCHEMAS, raw.kind)
    ? TASK_STATE_SCHEMAS[raw.kind as S.TaskState["kind"]]
    : undefined;
  if (schema === undefined) {
    throw new InvalidDocument("Unknown simulation document variant");
  }
  return raw.kind === "waiting"
    ? decodeSchema<S.TaskState>(schema, raw)
    : checkSchema<S.TaskState>(schema, raw);
}

const AllocationSchema = strictObject({
  task: storedIdSchema("task"),
  units: PositiveSchema,
  kind: AllocationKindSchema,
  since: LogicalTimeSchema,
});

const WithheldSchema = strictObject({
  cause: storedIdSchema("availability"),
  interval: IntervalSchema,
});

const BatchMemberSchema = strictObject({
  task: storedIdSchema("task"),
  carrier: storedIdSchema("carrier"),
});

const BatchMembersSchema = Type.Array(BatchMemberSchema, { minItems: 1 });

const BatchStateSchema = Type.Union([
  strictObject({
    kind: Type.Literal("idle"),
    sequence: NaturalSchema,
  }),
  strictObject({
    kind: Type.Literal("loading"),
    sequence: PositiveSchema,
    program: authoredIdSchema("batch-program"),
    openedAt: LogicalTimeSchema,
    closeAt: LogicalTimeSchema,
    members: BatchMembersSchema,
  }),
  strictObject({
    kind: Type.Literal("running"),
    sequence: PositiveSchema,
    program: authoredIdSchema("batch-program"),
    startedAt: LogicalTimeSchema,
    completesAt: LogicalTimeSchema,
    members: BatchMembersSchema,
  }),
  strictObject({
    kind: Type.Literal("unloading"),
    sequence: PositiveSchema,
    program: authoredIdSchema("batch-program"),
    completedAt: LogicalTimeSchema,
    members: BatchMembersSchema,
  }),
]);

const ResourcePositionSchema = Type.Union([
  strictObject({ kind: Type.Literal("fixed") }),
  strictObject({
    kind: Type.Literal("idle"),
    at: authoredIdSchema("location"),
  }),
  strictObject({
    kind: Type.Literal("assigned"),
    task: storedIdSchema("task"),
    from: authoredIdSchema("location"),
    start: authoredIdSchema("location"),
    finish: authoredIdSchema("location"),
    arrivesAt: LogicalTimeSchema,
    completesAt: LogicalTimeSchema,
  }),
]);

const ResourceStateSchema = strictObject({
  id: storedIdSchema("resource"),
  position: ResourcePositionSchema,
  batch: nullable(BatchStateSchema),
  configuration: NullableConfigurationIdSchema,
  changeovers: NaturalSchema,
  allocations: Type.Array(AllocationSchema),
  withheld: Type.Array(WithheldSchema),
});

const StorageStateSchema = Type.Refine(
  strictObject({
    id: storedIdSchema("storage"),
    ...STORAGE_CONTENTS_FIELDS,
  }),
  hasUniqueStorageContents,
);

const CarrierCustodySchema = Type.Union([
  strictObject({
    kind: Type.Literal("stored"),
    storage: storedIdSchema("storage"),
  }),
  strictObject({
    kind: Type.Literal("transport"),
    task: storedIdSchema("task"),
    from: storedIdSchema("storage"),
    to: storedIdSchema("storage"),
  }),
  strictObject({
    kind: Type.Literal("unknown"),
    task: storedIdSchema("task"),
    lastKnown: storedIdSchema("storage"),
  }),
]);

const CarrierStateSchema = strictObject({
  id: storedIdSchema("carrier"),
  custody: CarrierCustodySchema,
  bound: nullable(
    strictObject({
      instance: storedIdSchema("workflow-instance"),
      role: storedIdSchema("carrier-role"),
    }),
  ),
});

const LotStateSchema = strictObject({
  id: storedIdSchema("lot"),
  product: storedIdSchema("product"),
  remaining: MaterialQuantitySchema,
  claims: Type.Array(
    strictObject({
      task: storedIdSchema("task"),
      quantity: MaterialQuantitySchema,
    }),
  ),
  lineage: Type.Array(storedIdSchema("lot")),
  origin: Type.Union([
    strictObject({ kind: Type.Literal("initial-stock") }),
    strictObject({
      kind: Type.Literal("produced"),
      task: storedIdSchema("task"),
      at: LogicalTimeSchema,
    }),
  ]),
  disposition: LotDispositionSchema,
  holder: Type.Union([
    strictObject({
      kind: Type.Literal("storage"),
      storage: storedIdSchema("storage"),
    }),
    strictObject({
      kind: Type.Literal("carrier"),
      carrier: storedIdSchema("carrier"),
    }),
  ]),
});

const INSTANCE_HEAD = {
  id: storedIdSchema("workflow-instance"),
  workflow: storedIdSchema("workflow"),
  demand: DemandKindSchema,
  arrival: ArrivalOrderSchema,
  carriers: Type.Array(
    strictObject({
      role: storedIdSchema("carrier-role"),
      carrier: storedIdSchema("carrier"),
    }),
  ),
  lots: Type.Array(
    strictObject({
      key: storedIdSchema("lot-key"),
      lot: storedIdSchema("lot"),
    }),
  ),
};

const INSTANCE_SCHEMAS: Readonly<
  Record<S.WorkflowInstanceState["kind"], TSchema>
> = {
  open: strictObject({ ...INSTANCE_HEAD, kind: Type.Literal("open") }),
  completed: strictObject({
    ...INSTANCE_HEAD,
    kind: Type.Literal("completed"),
    completedAt: LogicalTimeSchema,
  }),
  failed: strictObject({
    ...INSTANCE_HEAD,
    kind: Type.Literal("failed"),
    failedAt: LogicalTimeSchema,
    cause: storedIdSchema("task"),
  }),
};

const ARRIVAL_HEAD = {
  id: storedIdSchema("arrival-source"),
  next: NaturalSchema,
};

const ARRIVAL_SCHEMAS: Readonly<Record<S.ArrivalSourceState["kind"], TSchema>> =
  {
    open: strictObject({ ...ARRIVAL_HEAD, kind: Type.Literal("open") }),
    exhausted: strictObject({
      ...ARRIVAL_HEAD,
      kind: Type.Literal("exhausted"),
    }),
    closed: strictObject({
      ...ARRIVAL_HEAD,
      kind: Type.Literal("closed"),
      closedAt: LogicalTimeSchema,
      command: storedIdSchema("command"),
    }),
  };

const StoredAttemptSchema = strictObject({
  id: storedIdSchema("attempt"),
  task: storedIdSchema("task"),
  dispatchedAt: LogicalTimeSchema,
  startingCheckpoint: Sha256HexSchema,
  origin: DispatchOriginSchema,
  lifecycle: AttemptLifecycleSchema,
  steps: StepCountSchema,
  segments: Type.Array(Sha256HexSchema),
});

const StoredCellSchema = strictObject({
  id: storedIdSchema("cell"),
  slot: CarrierSlotSchema,
  committed: strictObject({
    checkpoint: CheckpointRefSchema,
    boundary: LogicalTimeSchema,
    clock: strictObject({
      origin: LogicalTimeSchema,
      steps: StepCountSchema,
      held: TickDurationSchema,
    }),
  }),
  pending: Type.Null(),
  hold: HoldStateSchema,
  attempt: nullable(StoredAttemptSchema),
  prepared: Type.Array(Type.Unknown(), { maxItems: 0 }),
});

function readCell(raw: unknown): S.CellState {
  const stored = checkSchema<S.StoredCellState>(StoredCellSchema, raw);
  const read = cellFromStored(stored);
  requireValue(read.ok);
  return read.value;
}

const SCHEDULED_SCHEMAS: Readonly<Record<S.ScheduledEvent["kind"], TSchema>> = {
  "task-boundary": strictObject({
    kind: Type.Literal("task-boundary"),
    order: Type.Unknown(),
    task: storedIdSchema("task"),
    carrierStep: nullable(NaturalSchema),
  }),
  "native-event": strictObject({
    kind: Type.Literal("native-event"),
    order: Type.Unknown(),
    task: storedIdSchema("task"),
    event: NativeEventSchema,
  }),
  "native-terminal": strictObject({
    kind: Type.Literal("native-terminal"),
    order: Type.Unknown(),
    task: storedIdSchema("task"),
    terminal: TerminalSchema,
  }),
  "availability-edge": strictObject({
    kind: Type.Literal("availability-edge"),
    order: Type.Unknown(),
    resource: storedIdSchema("resource"),
    cause: storedIdSchema("availability"),
  }),
  command: strictObject({
    kind: Type.Literal("command"),
    order: Type.Unknown(),
    command: storedIdSchema("command"),
  }),
  "hold-entry": strictObject({
    kind: Type.Literal("hold-entry"),
    order: Type.Unknown(),
    cell: storedIdSchema("cell"),
  }),
  "hold-expiry": strictObject({
    kind: Type.Literal("hold-expiry"),
    order: Type.Unknown(),
    cell: storedIdSchema("cell"),
  }),
};

function readScheduledEvent(raw: unknown): S.ScheduledEvent {
  if (!isRecord(raw) || typeof raw.kind !== "string") {
    throw new InvalidDocument("Invalid simulation document");
  }
  const schema = Object.hasOwn(SCHEDULED_SCHEMAS, raw.kind)
    ? SCHEDULED_SCHEMAS[raw.kind as S.ScheduledEvent["kind"]]
    : undefined;
  if (schema === undefined) {
    throw new InvalidDocument("Unknown simulation document variant");
  }
  const decoded =
    raw.kind === "native-terminal"
      ? decodeSchema<S.ScheduledEvent>(schema, raw)
      : checkSchema<S.ScheduledEvent>(schema, raw);
  readOrderKey(decoded.order);
  return decoded;
}

const COMMAND_TARGET = {
  commandId: storedIdSchema("command"),
  runId: storedIdSchema("run"),
  executionId: storedIdSchema("execution"),
  hostSession: storedIdSchema("host-session"),
  expectedControlRevision: NaturalSchema,
};

// Trims UTF-16 note length to 1..1000 (do not use TypeBox minLength/maxLength).
const TrimmedNoteSchema = Type.Codec(
  Type.Refine(Type.String(), (value) => {
    const length = value.trim().length;
    return length > 0 && length <= 1000;
  }),
)
  .Decode((value) => value.trim())
  .Encode((value) => value);

const CONTROL_COMMAND_SCHEMAS: Readonly<
  Record<ControlCommand["kind"], TSchema>
> = {
  inspect: strictObject({
    ...COMMAND_TARGET,
    kind: Type.Literal("inspect"),
    task: storedIdSchema("task"),
    definition: Sha256HexSchema,
    lots: Type.Array(storedIdSchema("lot")),
    outcome: DecisionOutcomeSchema,
    note: TrimmedNoteSchema,
  }),
  pause: strictObject({
    ...COMMAND_TARGET,
    kind: Type.Literal("pause"),
  }),
  resume: strictObject({
    ...COMMAND_TARGET,
    kind: Type.Literal("resume"),
  }),
  "withhold-resource": strictObject({
    ...COMMAND_TARGET,
    kind: Type.Literal("withhold-resource"),
    resource: storedIdSchema("resource"),
    interval: IntervalSchema,
  }),
  "update-worker-travel": strictObject({
    ...COMMAND_TARGET,
    kind: Type.Literal("update-worker-travel"),
    resource: storedIdSchema("resource"),
    travel: Type.Array(TravelRouteSchema),
  }),
  "close-arrivals": strictObject({
    ...COMMAND_TARGET,
    kind: Type.Literal("close-arrivals"),
    source: storedIdSchema("arrival-source"),
  }),
  "extend-horizon": strictObject({
    ...COMMAND_TARGET,
    kind: Type.Literal("extend-horizon"),
    horizon: LogicalTimeSchema,
  }),
  recover: strictObject({
    ...COMMAND_TARGET,
    kind: Type.Literal("recover"),
    ...RECOVERY_REQUEST_FIELDS,
  }),
};

export function readControlCommand(raw: unknown): ControlCommand {
  return decodeTagged<ControlCommand>(CONTROL_COMMAND_SCHEMAS, raw);
}

// Only admitted commands are retained for deduplication.
const CommandReceiptSchema = strictObject({
  commandId: storedIdSchema("command"),
  runId: storedIdSchema("run"),
  executionId: storedIdSchema("execution"),
  status: Type.Literal("accepted"),
  controlRevision: PositiveSchema,
  eventSequence: NaturalSchema,
  effectiveAt: LogicalTimeSchema,
});

const CommandEntryWireSchema = strictObject({
  command: Type.Unknown(),
  receipt: CommandReceiptSchema,
});

function readCommandEntry(raw: unknown): S.RunState["commands"][number] {
  const entry = checkSchema<{ command: unknown; receipt: CommandReceipt }>(
    CommandEntryWireSchema,
    raw,
  );
  return {
    command: readControlCommand(entry.command),
    receipt: entry.receipt,
  };
}

const RunStateEnvelopeSchema = strictObject({
  identity: ExecutionIdentitySchema,
  definition: Type.Unknown(),
  position: PositionSchema,
  status: Type.Unknown(),
  arrivals: Type.Array(Type.Unknown()),
  instances: Type.Array(Type.Unknown()),
  tasks: Type.Array(Type.Unknown()),
  resources: Type.Array(ResourceStateSchema),
  storages: Type.Array(StorageStateSchema),
  carriers: Type.Array(CarrierStateSchema),
  lots: Type.Array(LotStateSchema),
  cells: Type.Array(Type.Unknown()),
  scheduled: Type.Array(Type.Unknown()),
  commands: Type.Array(Type.Unknown()),
  events: Type.Array(Type.Unknown()),
});

type DecodedStateEnvelope = Readonly<{
  identity: S.ExecutionIdentity;
  definition: unknown;
  position: S.RunState["position"];
  status: unknown;
  arrivals: readonly unknown[];
  instances: readonly unknown[];
  tasks: readonly unknown[];
  resources: readonly S.ResourceState[];
  storages: readonly S.StorageState[];
  carriers: readonly S.CarrierState[];
  lots: readonly S.LotState[];
  cells: readonly unknown[];
  scheduled: readonly unknown[];
  commands: readonly unknown[];
  events: readonly unknown[];
}>;

export function readState(
  raw: unknown,
  definition: AdmittedScenario,
): S.RunState {
  const r = decodeSchema<DecodedStateEnvelope>(RunStateEnvelopeSchema, raw);
  return {
    identity: r.identity,
    definition,
    position: r.position,
    status: checkTagged<S.RunStatus>(RUN_STATUS_SCHEMAS, r.status),
    arrivals: array(r.arrivals, (item) =>
      checkTagged<S.ArrivalSourceState>(ARRIVAL_SCHEMAS, item),
    ),
    instances: array(r.instances, (item) =>
      checkTagged<S.WorkflowInstanceState>(INSTANCE_SCHEMAS, item),
    ),
    tasks: array(r.tasks, readTaskState),
    resources: r.resources,
    storages: r.storages,
    carriers: r.carriers,
    lots: r.lots,
    cells: array(r.cells, readCell),
    scheduled: array(r.scheduled, readScheduledEvent),
    commands: array(r.commands, readCommandEntry),
    events: array(r.events, acceptedEvent),
  };
}
