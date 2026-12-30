import { Type, type TSchema } from "typebox";
import { codePointCount, isRecord, utf8ByteLength } from "@kiji-kinetics/std";

export type TextLimitUnit = "code_points" | "utf8_bytes";

const TEXT_LIMIT_CHECKS = new WeakSet<(value: unknown) => boolean>();

export function textLimit<const Schema extends object>(
  schema: Schema,
  unit: TextLimitUnit = "code_points",
): Schema {
  const limit = (schema as Readonly<{ maxLength?: unknown }>).maxLength;
  if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 0)
    throw new TypeError("textLimit needs a string schema with a maxLength");
  const size = unit === "code_points" ? codePointCount : utf8ByteLength;
  const words = unit === "code_points" ? "characters" : "UTF-8 bytes";
  const check = (value: unknown) =>
    typeof value !== "string" || size(value) <= limit;
  TEXT_LIMIT_CHECKS.add(check);
  return Type.Refine(
    schema as unknown as TSchema,
    check,
    () => `Expected at most ${limit} ${words}`,
  ) as unknown as Schema;
}

type Refinement = Readonly<{ check: (value: unknown) => boolean }>;

export function holdsTextLimits(schema: unknown, value: unknown): boolean {
  if (!isRecord(schema)) return true;
  const refinements = schema["~refine"];
  if (
    Array.isArray(refinements) &&
    !(refinements as readonly Refinement[]).every(
      (refinement) =>
        !TEXT_LIMIT_CHECKS.has(refinement.check) || refinement.check(value),
    )
  )
    return false;
  const branches = [schema.anyOf, schema.oneOf].find(Array.isArray);
  if (branches !== undefined) {
    const admitting = (branches as readonly unknown[]).filter((branch) =>
      admits(branch, value),
    );
    if (
      admitting.length > 0 &&
      !admitting.some((branch) => holdsTextLimits(branch, value))
    )
      return false;
  }
  if (Array.isArray(value))
    return value.every((item) => holdsTextLimits(schema.items, item));
  if (isRecord(value) && isRecord(schema.properties)) {
    const properties = schema.properties;
    return Object.keys(value).every((key) =>
      Object.hasOwn(properties, key)
        ? holdsTextLimits(properties[key], value[key])
        : true,
    );
  }
  return true;
}

function admits(branch: unknown, value: unknown): boolean {
  if (!isRecord(branch)) return false;
  const declared = branch.type;
  if (declared === undefined) return true;
  const types = Array.isArray(declared) ? declared : [declared];
  return types.some((type) => jsonTypeHolds(type, value));
}

function jsonTypeHolds(type: unknown, value: unknown): boolean {
  switch (type) {
    case "null":
      return value === null;
    case "string":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    case "number":
      return typeof value === "number";
    case "integer":
      return Number.isInteger(value);
    case "array":
      return Array.isArray(value);
    case "object":
      return isRecord(value);
    default:
      return false;
  }
}
