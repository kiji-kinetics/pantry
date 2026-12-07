/** A contract parser that answers null for a value that it refuses. */
export function nullableParser<T>(
  parse: (value: unknown) => Readonly<{ ok: true; value: T } | { ok: false }>,
): (value: unknown) => T | null {
  return (value) => {
    const parsed = parse(value);
    return parsed.ok ? parsed.value : null;
  };
}
