import { hasLoneSurrogate, isRecord } from "@kiji-kinetics/std";
import type { Static, TSchema } from "typebox";
import { Value } from "typebox/value";

export type MessageRejection = Readonly<{
  kind: "validation_rejected";
  code: string;
  reason: string;
  details: null;
}>;

export type MessageParseResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; error: MessageRejection }>;

export function messageError(code: string, reason: string): MessageRejection {
  return { kind: "validation_rejected", code, reason, details: null };
}

export function parseShape<Schema extends TSchema>(
  schema: Schema,
  input: unknown,
): MessageParseResult<Static<Schema>> {
  if (Value.Check(schema, input))
    return { ok: true, value: input as Static<Schema> };
  const [first] = Value.Errors(schema, input);
  return {
    ok: false,
    error: messageError(
      "invalid_request",
      first === undefined
        ? "value does not match the contract"
        : `${first.instancePath || "/"} ${first.message}`,
    ),
  };
}

export function admitJson(input: unknown): MessageParseResult<unknown> {
  return containsLoneSurrogate(input)
    ? {
        ok: false,
        error: messageError("invalid_request", "lone surrogate in a string"),
      }
    : { ok: true, value: input };
}

function containsLoneSurrogate(value: unknown): boolean {
  if (typeof value === "string") return hasLoneSurrogate(value);
  if (Array.isArray(value)) return value.some(containsLoneSurrogate);
  if (!isRecord(value)) return false;
  for (const [key, member] of Object.entries(value))
    if (hasLoneSurrogate(key) || containsLoneSurrogate(member)) return true;
  return false;
}
