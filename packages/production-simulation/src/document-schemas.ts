import { isRecord } from "@kiji-kinetics/std";
import { Type, type TProperties, type TSchema } from "typebox";
import { Value } from "typebox/value";
import { InvalidDocument } from "./document-values.ts";
import {
  parseId,
  parseSha256Hex,
  parseStoredId,
  type IdKind,
} from "./identity.ts";
import type { MaterialQuantity, MaterialUnit } from "./quantity.ts";
import { MAX_LOGICAL_MICROSECONDS, TICK_MICROSECONDS } from "./time.ts";

/**
 * Shared TypeBox 1.x schemas and O(1) tagged-union decoders for the engine's
 * document readers (Refactor 18 F40). Every helper uses `Value.Check` /
 * `Value.Decode` (no `TypeCompiler`, so Workers and CSP browsers run cleanly)
 * and throws `InvalidDocument` with the failing path on refusal.
 */

export function strictObject<T extends TProperties>(properties: T) {
  return Type.Object(properties, { additionalProperties: false });
}

export function nullable<T extends TSchema>(schema: T) {
  return Type.Union([schema, Type.Null()]);
}

function formatError(schema: TSchema, raw: unknown): string {
  const first = Value.Errors(schema, raw)[0];
  if (first === undefined) return "Invalid simulation document";
  const path = first.instancePath ? `${first.instancePath}: ` : "";
  return `${path}${first.message}`;
}

export function checkSchema<T>(schema: TSchema, raw: unknown): T {
  if (!Value.Check(schema, raw)) {
    throw new InvalidDocument(formatError(schema, raw));
  }
  return raw as T;
}

export function decodeSchema<T>(schema: TSchema, raw: unknown): T {
  if (!Value.Check(schema, raw)) {
    throw new InvalidDocument(formatError(schema, raw));
  }
  return Value.Decode(schema, raw) as T;
}

function resolveTaggedSchema(
  schemas: Readonly<Record<string, TSchema>>,
  raw: unknown,
  tag: string,
): TSchema {
  if (!isRecord(raw)) {
    throw new InvalidDocument("Invalid simulation document");
  }
  const key = raw[tag];
  if (typeof key !== "string" || !Object.hasOwn(schemas, key)) {
    throw new InvalidDocument("Unknown simulation document variant");
  }
  return schemas[key]!;
}

export function checkTagged<T>(
  schemas: Readonly<Record<string, TSchema>>,
  raw: unknown,
  tag = "kind",
): T {
  return checkSchema<T>(resolveTaggedSchema(schemas, raw, tag), raw);
}

export function decodeTagged<T>(
  schemas: Readonly<Record<string, TSchema>>,
  raw: unknown,
  tag = "kind",
): T {
  return decodeSchema<T>(resolveTaggedSchema(schemas, raw, tag), raw);
}

export const SafeIntegerSchema = Type.Integer({
  minimum: Number.MIN_SAFE_INTEGER,
  maximum: Number.MAX_SAFE_INTEGER,
});

export const NaturalSchema = Type.Integer({
  minimum: 0,
  maximum: Number.MAX_SAFE_INTEGER,
});

export const PositiveSchema = Type.Integer({
  minimum: 1,
  maximum: Number.MAX_SAFE_INTEGER,
});

export const NonNegativeFiniteSchema = Type.Number({ minimum: 0 });

const MAX_STEPS = MAX_LOGICAL_MICROSECONDS / TICK_MICROSECONDS;

export const LogicalTimeSchema = Type.Integer({
  minimum: 0,
  maximum: MAX_LOGICAL_MICROSECONDS,
  multipleOf: TICK_MICROSECONDS,
});

export const TickDurationSchema = Type.Integer({
  minimum: 0,
  maximum: MAX_LOGICAL_MICROSECONDS,
  multipleOf: TICK_MICROSECONDS,
});

export const RecoveryHandlingSchema = Type.Integer({
  minimum: TICK_MICROSECONDS,
  maximum: 300_000_000,
  multipleOf: TICK_MICROSECONDS,
});

export const StepCountSchema = Type.Integer({
  minimum: 0,
  maximum: MAX_STEPS,
});

export const Sha256HexSchema = Type.Refine(
  Type.String(),
  (value) => parseSha256Hex(value).ok,
);

const AUTHORED_ID_CACHE = new Map<IdKind, TSchema>();
const STORED_ID_CACHE = new Map<IdKind, TSchema>();

export function authoredIdSchema<K extends IdKind>(kind: K): TSchema {
  let cached = AUTHORED_ID_CACHE.get(kind);
  if (cached === undefined) {
    cached = Type.Refine(Type.String(), (value) => parseId(kind, value).ok);
    AUTHORED_ID_CACHE.set(kind, cached);
  }
  return cached;
}

export function storedIdSchema<K extends IdKind>(kind: K): TSchema {
  let cached = STORED_ID_CACHE.get(kind);
  if (cached === undefined) {
    cached = Type.Refine(
      Type.String(),
      (value) => parseStoredId(kind, value).ok,
    );
    STORED_ID_CACHE.set(kind, cached);
  }
  return cached;
}

export const IntervalSchema = Type.Refine(
  strictObject({
    start: LogicalTimeSchema,
    end: LogicalTimeSchema,
  }),
  (value) => value.end > value.start,
);

export const MaterialUnitSchema = Type.Union([
  Type.Literal("each"),
  Type.Literal("milligram"),
  Type.Literal("microliter"),
]);

export const MaterialQuantitySchema = Type.Codec(
  strictObject({
    amount: NaturalSchema,
    unit: MaterialUnitSchema,
  }),
)
  .Decode(
    (value) =>
      Object.freeze({
        amount: value.amount,
        unit: value.unit as MaterialUnit,
      }) as MaterialQuantity,
  )
  .Encode((value) => ({
    amount: value.amount,
    unit: value.unit,
  }));

export const EvidenceProvenanceSchema = Type.Union([
  Type.Literal("model"),
  Type.Literal("measured"),
  Type.Literal("assumed"),
]);

export const DecisionOutcomeSchema = Type.Union([
  Type.Literal("accept"),
  Type.Literal("reject"),
]);

export const ReportingRoleSchema = Type.Union([
  Type.Literal("final-output"),
  Type.Literal("intermediate-stock"),
  Type.Literal("rejected-output"),
  Type.Literal("loss"),
]);

export const DemandKindSchema = Type.Union([
  Type.Literal("order"),
  Type.Literal("production"),
]);

export const RunLimitSchema = Type.Union([
  Type.Literal("horizon"),
  Type.Literal("events"),
]);

export const AllocationKindSchema = Type.Union([
  Type.Literal("occupied"),
  Type.Literal("held"),
]);

export const LotDispositionSchema = Type.Union([
  Type.Literal("released"),
  Type.Literal("held"),
]);

export const NullableConfigurationIdSchema = nullable(
  authoredIdSchema("configuration"),
);

export const TravelRouteSchema = strictObject({
  from: authoredIdSchema("location"),
  to: authoredIdSchema("location"),
  duration: TickDurationSchema,
  evidence: EvidenceProvenanceSchema,
});

export const WorkerIdsSchema = Type.Array(storedIdSchema("resource"), {
  minItems: 1,
});
