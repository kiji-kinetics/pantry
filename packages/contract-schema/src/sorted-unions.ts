import type { StaticDecode, TSchema } from "typebox";
import { Settings } from "typebox/system";
import {
  Check,
  Clean,
  Clone,
  Convert,
  DecodeError,
  DecodeUnsafe,
  Default,
  Errors,
  UnionPrioritySort,
} from "typebox/value";

const sortedSchemas = new WeakMap<TSchema, TSchema>();
let sortOff = false;

function sortedUnions(schema: TSchema): TSchema {
  let sorted = sortedSchemas.get(schema);
  if (sorted === undefined) {
    sorted = UnionPrioritySort(schema);
    sortedSchemas.set(schema, sorted);
  }
  return sorted;
}

export function cleanValue(schema: TSchema, value: unknown): unknown {
  if (sortOff) return Clean(sortedUnions(schema), value);
  if (!Settings.Get().unionPrioritySort) return Clean(schema, value);
  sortOff = true;
  Settings.Set({ unionPrioritySort: false });
  try {
    return Clean(sortedUnions(schema), value);
  } finally {
    Settings.Set({ unionPrioritySort: true });
    sortOff = false;
  }
}

export function decodeValue(schema: TSchema, value: unknown): unknown {
  if (sortOff) return DecodeUnsafe({}, sortedUnions(schema), value);
  if (!Settings.Get().unionPrioritySort) return DecodeUnsafe({}, schema, value);
  sortOff = true;
  Settings.Set({ unionPrioritySort: false });
  try {
    return DecodeUnsafe({}, sortedUnions(schema), value);
  } finally {
    Settings.Set({ unionPrioritySort: true });
    sortOff = false;
  }
}

export function decodeChecked<T extends TSchema>(
  schema: T,
  value: unknown,
): StaticDecode<T> {
  const cleaned = cleanValue(
    schema,
    Convert(schema, Default(schema, Clone(value))),
  );
  if (!Check(schema, cleaned))
    throw new DecodeError(cleaned, Errors(schema, cleaned));
  return decodeValue(schema, cleaned) as StaticDecode<T>;
}
