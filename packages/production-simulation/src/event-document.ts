import { isRecord } from "@kiji-kinetics/std";
import { Type, type TProperties, type TSchema } from "typebox";
import {
  AllocationKindSchema,
  DecisionOutcomeSchema,
  LogicalTimeSchema,
  MaterialQuantitySchema,
  NaturalSchema,
  PositiveSchema,
  ReportingRoleSchema,
  RunLimitSchema,
  SafeIntegerSchema,
  Sha256HexSchema,
  StepCountSchema,
  authoredIdSchema,
  checkSchema,
  checkTagged,
  decodeSchema,
  nullable,
  storedIdSchema,
  strictObject,
} from "./document-schemas.ts";
import { InvalidDocument } from "./document-values.ts";
import type { AcceptedEvent, DomainEvent, OrderKey } from "./events.ts";
import { CarrierDispositionSchema } from "./physics-document.ts";
import { TaskWaitSchema } from "./scheduling-history-document.ts";
import {
  STORAGE_CONTENTS_FIELDS,
  hasUniqueStorageContents,
} from "./storage-document.ts";

export const ArrivalOrderSchema = strictObject({
  time: LogicalTimeSchema,
  source: storedIdSchema("arrival-source"),
  sequence: NaturalSchema,
});

const DispatchOrderKeySchema = strictObject({
  time: LogicalTimeSchema,
  phase: Type.Literal("dispatch"),
  priority: SafeIntegerSchema,
  arrival: ArrivalOrderSchema,
  task: storedIdSchema("task"),
});

const ORDER_KEY_BY_ORIGIN: Readonly<Record<string, TSchema>> = {
  native: strictObject({
    time: LogicalTimeSchema,
    phase: Type.Literal("settle"),
    origin: Type.Literal("native"),
    cell: storedIdSchema("cell"),
    attempt: storedIdSchema("attempt"),
    step: StepCountSchema,
    controllerSequence: NaturalSchema,
  }),
  declared: strictObject({
    time: LogicalTimeSchema,
    phase: Type.Literal("settle"),
    origin: Type.Literal("declared"),
    arrival: ArrivalOrderSchema,
    task: storedIdSchema("task"),
    boundary: Type.Union([
      Type.Literal("pickup"),
      Type.Literal("placement"),
      Type.Literal("completion"),
    ]),
  }),
  hold: strictObject({
    time: LogicalTimeSchema,
    phase: Type.Literal("control"),
    origin: Type.Literal("hold"),
    cell: storedIdSchema("cell"),
  }),
  command: strictObject({
    time: LogicalTimeSchema,
    phase: Type.Literal("control"),
    origin: Type.Literal("command"),
    admission: PositiveSchema,
  }),
  availability: strictObject({
    time: LogicalTimeSchema,
    phase: Type.Literal("control"),
    origin: Type.Literal("availability"),
    cause: storedIdSchema("availability"),
    edge: Type.Union([Type.Literal("start"), Type.Literal("end")]),
  }),
  arrival: strictObject({
    time: LogicalTimeSchema,
    phase: Type.Literal("control"),
    origin: Type.Literal("arrival"),
    arrival: ArrivalOrderSchema,
  }),
};

export function readOrderKey(raw: unknown): OrderKey {
  if (isRecord(raw) && raw.phase === "dispatch") {
    return checkSchema<OrderKey>(DispatchOrderKeySchema, raw);
  }
  return checkTagged<OrderKey>(ORDER_KEY_BY_ORIGIN, raw, "origin");
}

const ACCEPTED_HEAD = {
  sequence: PositiveSchema,
  time: LogicalTimeSchema,
  execution: storedIdSchema("execution"),
};

function eventSchema<K extends DomainEvent["kind"], P extends TProperties>(
  kind: K,
  properties: P,
) {
  return strictObject({
    ...ACCEPTED_HEAD,
    kind: Type.Literal(kind),
    ...properties,
  });
}

const ACCEPTED_EVENT_SCHEMAS: Readonly<Record<DomainEvent["kind"], TSchema>> = {
  "waiting-changed": eventSchema("waiting-changed", {
    waiting: Type.Array(TaskWaitSchema),
  }),
  "storage-changed": Type.Refine(
    eventSchema("storage-changed", {
      storage: storedIdSchema("storage"),
      ...STORAGE_CONTENTS_FIELDS,
    }),
    hasUniqueStorageContents,
  ),
  "resource-claimed": eventSchema("resource-claimed", {
    resource: storedIdSchema("resource"),
    task: storedIdSchema("task"),
    allocation: AllocationKindSchema,
    units: PositiveSchema,
  }),
  "resource-released": eventSchema("resource-released", {
    resource: storedIdSchema("resource"),
    task: storedIdSchema("task"),
  }),
  "batch-member-rejected": eventSchema("batch-member-rejected", {
    resource: storedIdSchema("resource"),
    cycle: PositiveSchema,
    task: storedIdSchema("task"),
    carrier: storedIdSchema("carrier"),
    recovery: storedIdSchema("task"),
  }),
  "batch-admitted": eventSchema("batch-admitted", {
    resource: storedIdSchema("resource"),
    cycle: PositiveSchema,
    program: authoredIdSchema("batch-program"),
    task: storedIdSchema("task"),
    carrier: storedIdSchema("carrier"),
    closeAt: LogicalTimeSchema,
  }),
  "batch-started": eventSchema("batch-started", {
    resource: storedIdSchema("resource"),
    cycle: PositiveSchema,
    program: authoredIdSchema("batch-program"),
    completesAt: LogicalTimeSchema,
  }),
  "batch-completed": eventSchema("batch-completed", {
    resource: storedIdSchema("resource"),
    cycle: PositiveSchema,
  }),
  "batch-cleared": eventSchema("batch-cleared", {
    resource: storedIdSchema("resource"),
    cycle: PositiveSchema,
  }),
  "worker-assigned": eventSchema("worker-assigned", {
    worker: storedIdSchema("resource"),
    task: storedIdSchema("task"),
    from: authoredIdSchema("location"),
    start: authoredIdSchema("location"),
    finish: authoredIdSchema("location"),
    arrivesAt: LogicalTimeSchema,
    completesAt: LogicalTimeSchema,
  }),
  "instance-arrived": eventSchema("instance-arrived", {
    instance: storedIdSchema("workflow-instance"),
    source: storedIdSchema("arrival-source"),
    arrival: NaturalSchema,
  }),
  "decision-taken": eventSchema("decision-taken", {
    task: storedIdSchema("task"),
    outcome: DecisionOutcomeSchema,
  }),
  "task-skipped": eventSchema("task-skipped", {
    task: storedIdSchema("task"),
    inspection: storedIdSchema("task"),
    outcome: DecisionOutcomeSchema,
  }),
  "task-started": eventSchema("task-started", {
    task: storedIdSchema("task"),
    attempt: nullable(storedIdSchema("attempt")),
  }),
  "task-completed": eventSchema("task-completed", {
    task: storedIdSchema("task"),
    attempt: nullable(storedIdSchema("attempt")),
  }),
  "task-failed": eventSchema("task-failed", {
    task: storedIdSchema("task"),
    attempt: storedIdSchema("attempt"),
    disposition: CarrierDispositionSchema,
  }),
  "recovery-started": eventSchema("recovery-started", {
    task: storedIdSchema("task"),
    attempt: storedIdSchema("attempt"),
    command: storedIdSchema("command"),
  }),
  "recovery-completed": eventSchema("recovery-completed", {
    task: storedIdSchema("task"),
    attempt: storedIdSchema("attempt"),
  }),
  "recovery-failed": eventSchema("recovery-failed", {
    task: storedIdSchema("task"),
    attempt: storedIdSchema("attempt"),
  }),
  "carrier-acquired": eventSchema("carrier-acquired", {
    carrier: storedIdSchema("carrier"),
    instance: storedIdSchema("workflow-instance"),
    role: storedIdSchema("carrier-role"),
  }),
  "carrier-released": eventSchema("carrier-released", {
    carrier: storedIdSchema("carrier"),
    instance: storedIdSchema("workflow-instance"),
  }),
  "carrier-picked-up": eventSchema("carrier-picked-up", {
    carrier: storedIdSchema("carrier"),
    task: storedIdSchema("task"),
    from: storedIdSchema("storage"),
  }),
  "carrier-placed": eventSchema("carrier-placed", {
    carrier: storedIdSchema("carrier"),
    task: storedIdSchema("task"),
    to: storedIdSchema("storage"),
  }),
  "lot-produced": eventSchema("lot-produced", {
    lot: storedIdSchema("lot"),
    product: storedIdSchema("product"),
    quantity: MaterialQuantitySchema,
    task: storedIdSchema("task"),
  }),
  "lot-consumed": eventSchema("lot-consumed", {
    lot: storedIdSchema("lot"),
    quantity: MaterialQuantitySchema,
    task: storedIdSchema("task"),
  }),
  "lot-released": eventSchema("lot-released", {
    lot: storedIdSchema("lot"),
    task: storedIdSchema("task"),
  }),
  "quantity-reported": eventSchema("quantity-reported", {
    destination: storedIdSchema("destination"),
    role: ReportingRoleSchema,
    product: storedIdSchema("product"),
    quantity: MaterialQuantitySchema,
    task: storedIdSchema("task"),
  }),
  "order-completed": eventSchema("order-completed", {
    instance: storedIdSchema("workflow-instance"),
  }),
  "configuration-changed": eventSchema("configuration-changed", {
    resource: storedIdSchema("resource"),
    from: storedIdSchema("configuration"),
    to: storedIdSchema("configuration"),
    task: storedIdSchema("task"),
  }),
  "availability-changed": eventSchema("availability-changed", {
    resource: storedIdSchema("resource"),
    available: Type.Boolean(),
    cause: storedIdSchema("availability"),
  }),
  "command-admitted": eventSchema("command-admitted", {
    command: storedIdSchema("command"),
    controlRevision: PositiveSchema,
  }),
  "arrivals-closed": eventSchema("arrivals-closed", {
    source: storedIdSchema("arrival-source"),
  }),
  "cell-committed": eventSchema("cell-committed", {
    cell: storedIdSchema("cell"),
    checkpoint: Sha256HexSchema,
    boundary: nullable(storedIdSchema("boundary")),
  }),
  "cell-hold": eventSchema("cell-hold", {
    cell: storedIdSchema("cell"),
    state: Type.Union([Type.Literal("entered"), Type.Literal("left")]),
    model: storedIdSchema("hold-model"),
  }),
  "limit-reached": eventSchema("limit-reached", {
    limit: RunLimitSchema,
  }),
};

// Only events that may hold a MaterialQuantity need Value.Decode to freeze quantities.
const CODEC_EVENT_KINDS = new Set<string>([
  "waiting-changed",
  "lot-produced",
  "lot-consumed",
  "quantity-reported",
]);

export function acceptedEvent(raw: unknown): AcceptedEvent {
  if (!isRecord(raw)) {
    throw new InvalidDocument("Invalid simulation document");
  }
  const kind = raw.kind;
  if (
    typeof kind !== "string" ||
    !Object.hasOwn(ACCEPTED_EVENT_SCHEMAS, kind)
  ) {
    throw new InvalidDocument("Unknown simulation document variant");
  }
  const schema = ACCEPTED_EVENT_SCHEMAS[kind as DomainEvent["kind"]];
  return CODEC_EVENT_KINDS.has(kind)
    ? decodeSchema<AcceptedEvent>(schema, raw)
    : checkSchema<AcceptedEvent>(schema, raw);
}
