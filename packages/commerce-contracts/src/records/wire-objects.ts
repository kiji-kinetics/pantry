import {
  Type,
  type Static,
  type TArray,
  type TImmutable,
  type TProperties,
  type TSchema,
} from "typebox";
import { Settings } from "typebox/system";
import {
  OpenObject,
  StrictObject,
  recordParser,
  type ContractDecodeResult,
} from "@kiji-kinetics/contract-schema";

type ReadonlyProperties<Properties extends TProperties> = {
  [Key in keyof Properties]: ReturnType<typeof Type.Readonly<Properties[Key]>>;
};

const readonlyMarker = Object.getOwnPropertyDescriptor(
  Type.Readonly(Type.Never()),
  "~readonly",
)!;
const immutableMarker = Object.getOwnPropertyDescriptor(
  Type.Immutable(Type.Never()),
  "~immutable",
)!;

function readonlyProperties<Properties extends TProperties>(
  properties: Properties,
): ReadonlyProperties<Properties> {
  const result: Record<string, TSchema> = {};
  for (const [key, value] of Object.entries(properties)) {
    const descriptors = Object.getOwnPropertyDescriptors(value);
    descriptors["~readonly"] = {
      ...readonlyMarker,
      enumerable: Settings.Get().enumerableKind,
    };
    const schema = Object.defineProperties({}, descriptors);
    result[key] = Settings.Get().immutableTypes
      ? Object.freeze(schema)
      : schema;
  }
  return result as ReadonlyProperties<Properties>;
}

export function ReadonlyStrictObject<Properties extends TProperties>(
  properties: Properties,
) {
  return StrictObject(readonlyProperties(properties));
}

export function ReadonlyOpenObject<Properties extends TProperties>(
  properties: Properties,
) {
  return OpenObject(readonlyProperties(properties));
}

export function ImmutableArray<Item extends TSchema>(
  item: Item,
  options: Readonly<{
    minItems?: number;
    maxItems?: number;
    uniqueItems?: boolean;
    default?: readonly never[];
  }> = {},
) {
  const descriptors = Object.getOwnPropertyDescriptors(
    Type.Array(item, options),
  );
  descriptors["~immutable"] = {
    ...immutableMarker,
    enumerable: Settings.Get().enumerableKind,
  };
  const schema = Object.defineProperties({}, descriptors) as TImmutable<
    TArray<Item>
  >;
  return Settings.Get().immutableTypes ? Object.freeze(schema) : schema;
}

export const Absent = Type.Optional(Type.Never());

export function wireRecordParser<T extends TSchema>(
  schema: T,
): (input: unknown) => ContractDecodeResult<Static<T>> {
  return recordParser(schema);
}
