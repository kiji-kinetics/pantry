export type Fields = Readonly<Record<string, unknown>>;

export function exactly(
  value: unknown,
  keys: readonly string[],
): Fields | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key))
    ? (value as Fields)
    : null;
}

export function atLeast(
  value: unknown,
  keys: readonly string[],
): Fields | null {
  return typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    keys.every((key) => key in value)
    ? (value as Fields)
    : null;
}

export function knownOf<T>(
  value: unknown,
  parse: (item: unknown) => T | null,
  max = 64,
): readonly T[] | null {
  return Array.isArray(value) && value.length <= max
    ? value.flatMap((item) => {
        const known = parse(item);
        return known === null ? [] : [known];
      })
    : null;
}

export function isText(value: unknown, max = 512): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

export function isTextOrNull(value: unknown): value is string | null {
  return value === null || isText(value, 2048);
}

export function isLink(value: unknown): value is string {
  return isText(value, 2048) && value.startsWith("https://");
}

export function listOf<T>(
  value: unknown,
  item: (value: unknown) => value is T,
  max = 64,
): value is readonly T[] {
  return Array.isArray(value) && value.length <= max && value.every(item);
}

export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
