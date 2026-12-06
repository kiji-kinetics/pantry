import { Type, type TSchema } from "typebox";
import {
  LogicalTimeSchema,
  MaterialQuantitySchema,
  NaturalSchema,
  PositiveSchema,
  Sha256HexSchema,
  StepCountSchema,
  authoredIdSchema,
  nullable,
  storedIdSchema,
  strictObject,
} from "./document-schemas.ts";
import type * as P from "./physics.ts";

export const CheckpointRefSchema = strictObject({
  digest: Sha256HexSchema,
  byteLength: PositiveSchema,
  step: StepCountSchema,
});

export const CarrierDispositionSchema = Type.Union([
  Type.Literal("source"),
  Type.Literal("tool"),
  Type.Literal("destination"),
  Type.Literal("unknown"),
]);

const NATIVE_EVENT_BASE = {
  step: StepCountSchema,
  controllerSequence: NaturalSchema,
};

const NATIVE_EVENT_SCHEMAS: Readonly<Record<P.NativeEvent["kind"], TSchema>> = {
  pickup: strictObject({
    kind: Type.Literal("pickup"),
    ...NATIVE_EVENT_BASE,
  }),
  placement: strictObject({
    kind: Type.Literal("placement"),
    ...NATIVE_EVENT_BASE,
  }),
  "carrier-removed": strictObject({
    kind: Type.Literal("carrier-removed"),
    ...NATIVE_EVENT_BASE,
  }),
  failure: strictObject({
    kind: Type.Literal("failure"),
    ...NATIVE_EVENT_BASE,
    disposition: CarrierDispositionSchema,
    reason: Type.String(),
  }),
};

export const NativeEventSchema = Type.Union(
  Object.values(NATIVE_EVENT_SCHEMAS),
);

const MeasurementSchema = strictObject({
  measurement: authoredIdSchema("measurement"),
  quantity: MaterialQuantitySchema,
});

const TERMINAL_HEAD = {
  kind: Type.Literal("terminal"),
  runId: storedIdSchema("run"),
  executionId: storedIdSchema("execution"),
  cellId: storedIdSchema("cell"),
  attemptId: storedIdSchema("attempt"),
  sequence: NaturalSchema,
  steps: StepCountSchema,
  segments: Type.Array(NaturalSchema),
};

// Documents saved before measured outputs omit `measurements`; normalize to [].
const CompletedTerminalSchema = Type.Codec(
  strictObject({
    ...TERMINAL_HEAD,
    outcome: Type.Literal("completed"),
    checkpoint: CheckpointRefSchema,
    measurements: Type.Optional(Type.Array(MeasurementSchema)),
  }),
)
  .Decode((value) => ({
    ...value,
    measurements: value.measurements ?? [],
  }))
  .Encode((value) => value);

const FailedTerminalSchema = strictObject({
  ...TERMINAL_HEAD,
  outcome: Type.Literal("failed"),
  checkpoint: nullable(CheckpointRefSchema),
  disposition: CarrierDispositionSchema,
});

export const TerminalSchema = Type.Union([
  CompletedTerminalSchema,
  FailedTerminalSchema,
]);

const RecoveryBoundarySchema = Type.Union([
  strictObject({ kind: Type.Literal("none") }),
  strictObject({
    kind: Type.Literal("checkpoint"),
    checkpoint: CheckpointRefSchema,
  }),
]);

export const AttemptLifecycleSchema = Type.Union([
  strictObject({ kind: Type.Literal("dispatched") }),
  strictObject({ kind: Type.Literal("running") }),
  strictObject({
    kind: Type.Literal("completed"),
    checkpoint: CheckpointRefSchema,
    steps: StepCountSchema,
  }),
  strictObject({
    kind: Type.Literal("failed"),
    steps: StepCountSchema,
    disposition: CarrierDispositionSchema,
    retained: RecoveryBoundarySchema,
  }),
]);

export const CarrierSlotSchema = Type.Union([
  strictObject({
    kind: Type.Literal("inactive"),
    generation: NaturalSchema,
  }),
  strictObject({
    kind: Type.Literal("active"),
    generation: NaturalSchema,
    carrier: storedIdSchema("carrier"),
  }),
]);

export const HoldStateSchema = Type.Union([
  strictObject({ kind: Type.Literal("evolving") }),
  strictObject({
    kind: Type.Literal("unresolved"),
    since: LogicalTimeSchema,
  }),
  strictObject({
    kind: Type.Literal("settled"),
    model: storedIdSchema("hold-model"),
    enteredAt: LogicalTimeSchema,
    until: LogicalTimeSchema,
  }),
]);

export const DispatchOriginSchema = Type.Union([
  strictObject({ kind: Type.Literal("original") }),
  strictObject({
    kind: Type.Literal("continuation"),
    sourceExecution: storedIdSchema("execution"),
    sourceAttempt: storedIdSchema("attempt"),
    resumeFrom: CheckpointRefSchema,
  }),
]);
