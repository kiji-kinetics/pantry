import { Type, type TSchema } from "typebox";
import { PositiveInteger } from "@kiji-kinetics/contract-schema";
import { currencyCodeTextSchema } from "./fields.ts";
import { ReadonlyOpenObject } from "./wire-objects.ts";

export function Nullable<T extends TSchema>(schema: T) {
  return Type.Union([schema, Type.Null()]);
}

export { wireMoneySchema } from "./api-common.ts";

export const positiveWireMoneySchema = ReadonlyOpenObject({
  amountMinor: PositiveInteger,
  currency: currencyCodeTextSchema,
});

type ParseResult<T> =
  Readonly<{ ok: true; value: T }> | Readonly<{ ok: false }>;

export function ParsedBy<T>(parse: (value: unknown) => ParseResult<T>) {
  return Type.Unsafe<T>(
    Type.Codec(Type.Refine(Type.Unknown(), parses.bind(null, parse), notParsed))
      .Decode(parsedValue.bind(null, parse))
      .Encode(encodedValue),
  );
}

function parses<T>(
  parse: (value: unknown) => ParseResult<T>,
  value: unknown,
): boolean {
  return parse(value).ok;
}

function notParsed(): string {
  return "is invalid";
}

function parsedValue<T>(
  parse: (value: unknown) => ParseResult<T>,
  value: unknown,
): T {
  const parsed = parse(value);
  if (!parsed.ok) throw new TypeError(notParsed());
  return parsed.value;
}

function encodedValue(value: unknown): unknown {
  return value;
}
