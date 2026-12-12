// A half-open window of instants, and the text keys that find the stored
// timestamps in it. A stored UTC timestamp can have no fraction of a second
// (`…:00Z`) or one (`…:00.500Z`), and the two sort apart in text inside one
// second. So a text range one second wider on each side finds every
// candidate with an index, and the instant decides.

/** From `start` up to but not at `end`, in milliseconds. */
export type InstantWindow = Readonly<{ start: number; end: number }>;

const SECOND = 1_000;

/** The text range that holds every stored timestamp of the window. */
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
