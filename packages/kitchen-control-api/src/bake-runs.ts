import { Type, type Static, type TSchema } from "typebox";
import {
  recordParser,
  NonNegativeInteger,
  PositiveInteger,
} from "@kiji-kinetics/contract-schema";

const text = Type.String({ minLength: 1 });
const time = NonNegativeInteger;
const seconds = Type.Number();
function nullable<T extends TSchema>(schema: T) {
  return Type.Union([schema, Type.Null()]);
}

const placeSchema = Type.Object({
  station: Type.Union([
    Type.Literal("cold_rack"),
    Type.Literal("oven"),
    Type.Literal("cooling_rack"),
  ]),
  shelf: PositiveInteger,
});

const taskSchema = Type.Union([
  Type.Object({
    kind: Type.Literal("move_mould_group"),
    mouldGroup: PositiveInteger,
    from: placeSchema,
    to: placeSchema,
  }),
  Type.Object({
    kind: Type.Literal("bake"),
    programSeconds: PositiveInteger,
    temperatureC: PositiveInteger,
  }),
]);

const carrierAt = Type.Union([
  Type.Literal("source"),
  Type.Literal("tool"),
  Type.Literal("destination"),
  Type.Literal("unknown"),
]);

const stepKind = Type.Union([
  Type.Literal("load"),
  Type.Literal("bake"),
  Type.Literal("unload"),
]);

const taskViewSchema = Type.Object({
  key: text,
  kind: stepKind,
  mouldGroup: nullable(PositiveInteger),
  sourceKey: text,
  task: taskSchema,
  requestId: nullable(text),
  state: Type.Union([
    Type.Literal("planned"),
    Type.Literal("ready"),
    Type.Literal("dispatched"),
    Type.Literal("accepted"),
    Type.Literal("running"),
    Type.Literal("completed"),
    Type.Literal("rejected"),
    Type.Literal("failed"),
  ]),
  planned: Type.Object({ startSeconds: seconds, endSeconds: seconds }),
  observed: Type.Object({
    startSeconds: nullable(seconds),
    endSeconds: nullable(seconds),
    observedSeconds: nullable(seconds),
  }),
  phase: nullable(Type.String()),
  progress: nullable(Type.Number()),
  carrierAt: nullable(carrierAt),
  reason: nullable(Type.String()),
});
export type BakeRunTaskView = Static<typeof taskViewSchema>;

const positionSchema = Type.Union([
  Type.Object({ kind: Type.Literal("place"), place: placeSchema }),
  Type.Object({ kind: Type.Literal("tool"), sourceKey: text }),
  Type.Object({ kind: Type.Literal("unknown") }),
]);

const viewSchema = Type.Object({
  runId: text,
  status: text,
  logicalSeconds: seconds,
  tasks: Type.Array(taskViewSchema),
  groups: Type.Array(
    Type.Object({
      mouldGroup: PositiveInteger,
      position: positionSchema,
      basis: Type.Union([
        Type.Literal("declared"),
        Type.Literal("receipt"),
        Type.Literal("observed"),
      ]),
    }),
  ),
  disposition: nullable(
    Type.Object({
      kind: Type.Literal("disposition"),
      step: text,
      requestId: Type.String(),
      sourceKey: text,
      carrierAt,
      reason: text,
    }),
  ),
});
export type BakeRunView = Static<typeof viewSchema>;

const shadowMatchSchema = Type.Object({
  observationId: text,
  sourceKey: text,
  task: taskSchema,
  state: nullable(
    Type.Union([
      Type.Literal("started"),
      Type.Literal("completed"),
      Type.Literal("failed"),
    ]),
  ),
  carrierAt: nullable(carrierAt),
  reason: nullable(Type.String()),
  observed: Type.Object({
    startSeconds: nullable(seconds),
    endSeconds: nullable(seconds),
  }),
  planned: nullable(
    Type.Object({
      key: text,
      sourceKey: text,
      startSeconds: seconds,
      endSeconds: seconds,
    }),
  ),
  sameCobot: nullable(Type.Boolean()),
  difference: Type.Object({
    startSeconds: nullable(seconds),
    endSeconds: nullable(seconds),
  }),
});
export type BakeShadowMatch = Static<typeof shadowMatchSchema>;

export const bakeRunModeSchema = Type.Union([
  Type.Literal("shadow"),
  Type.Literal("approval"),
]);

export const bakeRunHoldSchema = Type.Object({
  code: Type.Union([
    Type.Literal("failed_attempt"),
    Type.Literal("result_unknown"),
    Type.Literal("stale_evidence"),
    Type.Literal("evidence_lost"),
    Type.Literal("device_fault"),
    Type.Literal("device_not_ready"),
    Type.Literal("dispatch_unsent"),
    Type.Literal("dispatch_refused"),
    Type.Literal("device_revoked"),
    Type.Literal("engine_stop"),
  ]),
  message: text,
  step: nullable(text),
  requestId: nullable(text),
  sourceKey: nullable(text),
  at: time,
});
export type BakeRunHold = Static<typeof bakeRunHoldSchema>;

const seenSchema = Type.Union([
  Type.Literal("source"),
  Type.Literal("tool"),
  Type.Literal("destination"),
  Type.Literal("lost"),
]);
export type BakeRunSeen = Static<typeof seenSchema>;

export const bakeRunSettlementSchema = Type.Object({
  holdCode: bakeRunHoldSchema.properties.code,
  step: nullable(text),
  decision: Type.Union([Type.Literal("continue"), Type.Literal("stop")]),
  seen: nullable(seenSchema),
  by: text,
  at: time,
});
export type BakeRunSettlement = Static<typeof bakeRunSettlementSchema>;

const role = Type.Union([
  Type.Literal("owner"),
  Type.Literal("admin"),
  Type.Literal("operator"),
]);

export const bakeRunApprovalSchema = Type.Object({
  by: text,
  role,
  via: Type.Union([Type.Literal("portal"), Type.Literal("slack")]),
  at: time,
});

const runStateSchema = Type.Union([
  Type.Literal("not_started"),
  Type.Literal("running"),
  Type.Literal("paused"),
  Type.Literal("held"),
  Type.Literal("completed"),
  Type.Literal("stopped"),
  Type.Literal("checked"),
]);
export type BakeRunState = Static<typeof runStateSchema>;

const runSchema = Type.Object({
  runId: text,
  proposalId: Type.String({ pattern: "^bake_[a-f0-9]{24}$" }),
  productName: text,
  mode: bakeRunModeSchema,
  state: runStateSchema,
  problem: nullable(Type.Object({ code: text, message: text })),
  hold: nullable(bakeRunHoldSchema),
  approval: nullable(bakeRunApprovalSchema),
  devices: Type.Array(
    Type.Object({
      deviceId: text,
      sourceKey: text,
      name: text,
      role: Type.Union([Type.Literal("cobot"), Type.Literal("oven")]),
      pausedByRun: Type.Boolean(),
    }),
  ),
  oven: nullable(
    Type.Object({
      programSeconds: PositiveInteger,
      temperatureC: PositiveInteger,
    }),
  ),
  startedAt: nullable(time),
  endedAt: nullable(time),
  check: nullable(
    Type.Object({
      by: text,
      role,
      at: time,
      goodPieces: NonNegativeInteger,
      receiptId: text,
    }),
  ),
  dispatches: Type.Array(
    Type.Object({
      requestId: text,
      step: text,
      deviceId: text,
      sourceKey: text,
      task: taskSchema,
      state: Type.Union([
        Type.Literal("written"),
        Type.Literal("refused"),
        Type.Literal("sent"),
        Type.Literal("unsent"),
      ]),
      writtenAt: time,
      sentAt: nullable(time),
    }),
  ),
  unloadRisk: nullable(
    Type.Object({
      step: text,
      lateSeconds: Type.Number({ minimum: 0 }),
      graceSeconds: Type.Number({ minimum: 0 }),
      notifiedAt: nullable(time),
    }),
  ),
  settlements: Type.Array(bakeRunSettlementSchema),
  view: nullable(viewSchema),
  shadow: nullable(
    Type.Object({
      matches: Type.Array(shadowMatchSchema),
      unobserved: Type.Array(text),
    }),
  ),
});
export type BakeRunRecord = Static<typeof runSchema>;

const readSchema = Type.Object({
  ok: Type.Literal(true),
  run: runSchema,
  access: Type.Object({ mayOperate: Type.Boolean() }),
});
export type BakeRunRead = Static<typeof readSchema>;

const actionInputSchema = Type.Union([
  Type.Object(
    {
      action: Type.Union([
        Type.Literal("start"),
        Type.Literal("pause"),
        Type.Literal("resume"),
        Type.Literal("stop"),
      ]),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      action: Type.Literal("settle"),
      decision: Type.Union([Type.Literal("continue"), Type.Literal("stop")]),
      seen: Type.Optional(seenSchema),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      action: Type.Literal("check"),
      goodPieces: Type.Integer({ minimum: 0, maximum: 10_000 }),
    },
    { additionalProperties: false },
  ),
]);
export type BakeRunActionInput = Static<typeof actionInputSchema>;

const decodeRead = recordParser(readSchema);
const decodeAction = recordParser(actionInputSchema);

export function parseBakeRunRead(value: unknown): BakeRunRead {
  const result = decodeRead(value);
  if (!result.ok) throw new Error("The bake run answer is not valid.");
  return result.value;
}

export function parseBakeRunActionInput(
  value: unknown,
): BakeRunActionInput | null {
  const result = decodeAction(value);
  return result.ok ? result.value : null;
}
