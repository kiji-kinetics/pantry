/** The page loads these checks, so they need no schema library. */
export type Fields = Readonly<Record<string, unknown>>;

/** An object with exactly these keys, or null. */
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

/**
 * An object with at least these keys, or null. The frame and the engine are
 * always the newest, and a page can be older: what it does not know, it leaves
 * out.
 */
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

/** The items of a list that this page knows, or null when it is no list. */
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

/** A page can put this link on itself, so it is an https address. */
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

/** A random name that nobody can guess. */
export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
