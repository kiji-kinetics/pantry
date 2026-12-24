import { Type, type Static } from "typebox";
import { ISO_TIME, isoTime } from "./read";

const DAY_MS = 24 * 60 * 60 * 1000;

const instant = (description: string) =>
  Type.String({
    description,
    pattern: String.raw`^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$`,
  });

/** A calendar day in the input of a read. */
export const dayInput = (description: string) =>
  Type.String({ description, pattern: String.raw`^\d{4}-\d\d-\d\d$` });

/** The time window of a read, as a person's day or week. */
export const READ_WINDOW = {
  start: instant(
    "ISO 8601 time with an offset. The window starts here, for example at the start of the shop's day.",
  ),
  end: instant("ISO 8601 time with an offset. The window ends before it."),
};
type ReadWindow = Readonly<{
  [Edge in keyof typeof READ_WINDOW]: Static<(typeof READ_WINDOW)[Edge]>;
}>;

/** The window that ends now, for a page that shows the last days. */
export function lastDays(now: number, days: number): ReadWindow {
  return {
    start: new Date(now - days * DAY_MS).toISOString(),
    // The window ends before `end`, and the page shows what is there now.
    end: new Date(now + 1).toISOString(),
  };
}

/** The window that an answer covers. */
export const COVERED_WINDOW = Type.Object({ start: ISO_TIME, end: ISO_TIME });

/** The window of the input in order and inside `maxDays`, or what is wrong. */
export function readWindow(
  { start, end }: ReadWindow,
  maxDays: number,
):
  | Readonly<{
      kind: "window";
      start: number;
      end: number;
      /** The window as the answer states it. */
      covered: Static<typeof COVERED_WINDOW>;
    }>
  | Readonly<{ kind: "invalid"; detail: string }> {
  const window = { start: Date.parse(start), end: Date.parse(end) };
  if (!(window.start < window.end))
    return { kind: "invalid", detail: "end must be after start" };
  if (window.end - window.start > maxDays * DAY_MS)
    return {
      kind: "invalid",
      detail: `The window must be at most ${maxDays} days`,
    };
  return {
    kind: "window",
    ...window,
    covered: { start: isoTime(window.start), end: isoTime(window.end) },
  };
}

/** Calendar days around now, for a read that asks for days (UTC). */
export function daysAround(
  now: number,
  before: number,
  after: number,
): Readonly<{ start: string; end: string }> {
  const day = (days: number) =>
    new Date(now + days * DAY_MS).toISOString().slice(0, 10);
  return { start: day(-before), end: day(after) };
}
