export type InstantWindow = Readonly<{ start: number; end: number }>;

const SECOND = 1_000;

export function textKeyRange(
  window: InstantWindow,
): Readonly<{ low: string; high: string }> {
  return {
    low: new Date(window.start - SECOND).toISOString(),
    high: new Date(window.end + SECOND).toISOString(),
  };
}

export function holdsTimestamp(
  window: InstantWindow,
  timestamp: string,
): boolean {
  const instant = Date.parse(timestamp);
  return instant >= window.start && instant < window.end;
}
