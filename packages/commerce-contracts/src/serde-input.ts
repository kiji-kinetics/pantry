import { hasLoneSurrogate, isRecord } from "@kiji-kinetics/std";

export class SerdeRejection extends Error {
  readonly path: string;

  constructor(path: string) {
    super(`serde rejected ${path}`);
    this.path = path;
    this.name = "SerdeRejection";
  }
}

function reject(path: string): never {
  throw new SerdeRejection(path);
}

export function struct(
  value: unknown,
  path: string,
  fields?: readonly string[],
): Record<string, unknown> {
  if (!isRecord(value) || Array.isArray(value)) reject(path);
  for (const key of Object.keys(value)) {
    if (hasLoneSurrogate(key)) reject(path);
    if (fields !== undefined && !fields.includes(key)) reject(`${path}.${key}`);
  }
  return value;
}

export function required(
  object: Record<string, unknown>,
  key: string,
): unknown {
  if (!Object.hasOwn(object, key)) reject(key);
  return object[key];
}

export function text(value: unknown, path: string): string {
  if (typeof value !== "string" || hasLoneSurrogate(value)) reject(path);
  return value;
}

function integer(value: unknown, path: string): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    Math.abs(value) >= 1e21
  )
    reject(path);
  return value === 0 ? 0 : value;
}

export function u64(value: unknown, path: string): number {
  const number = integer(value, path);
  if (number < 0 || number >= 18446744073709551616) reject(path);
  return number;
}

export function i64(value: unknown, path: string): number {
  const number = integer(value, path);
  if (number < -9223372036854775808 || number >= 9223372036854775808)
    reject(path);
  return number;
}

type SerdeSource = "direct" | "buffered";
let source: SerdeSource = "direct";

export function fromSource<T>(next: SerdeSource, read: () => T): T {
  const previous = source;
  source = next;
  try {
    return read();
  } finally {
    source = previous;
  }
}

export function buffered<T>(read: () => T): T {
  return fromSource("buffered", read);
}

function name<T extends string>(
  value: unknown,
  path: string,
  names: readonly T[],
): T {
  if (typeof value !== "string" || !names.includes(value as T)) reject(path);
  return value as T;
}

export function tag<T extends string>(
  object: Record<string, unknown>,
  key: string,
  names: readonly T[],
): T {
  const value = required(object, key);
  if (typeof value === "number" && source === "buffered") {
    const index = u64(value, key);
    if (index >= names.length) reject(key);
    return names[index]!;
  }
  return name(value, key, names);
}
