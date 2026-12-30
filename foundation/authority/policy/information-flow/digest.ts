import { isRecord, sha256Hex } from "@kiji-kinetics/std";

export async function digestCanonical(value: unknown): Promise<string> {
  return sha256Hex(serializeCanonical(value));
}

export function serializeCanonical(value: unknown): string {
  const serialized = JSON.stringify(value, sortObjectKeys);
  if (serialized === undefined)
    throw new Error("canonical serialization requires a JSON value");
  return serialized;
}

function sortObjectKeys(_key: string, value: unknown): unknown {
  if (!isRecord(value)) return value;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    Object.defineProperty(sorted, key, {
      configurable: true,
      enumerable: true,
      value: value[key],
      writable: true,
    });
  }
  return sorted;
}
