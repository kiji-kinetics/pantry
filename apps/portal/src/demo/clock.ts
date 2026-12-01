/*
 * The clock of the demo. It starts at 14:20 of today and runs from there, so
 * that a presentation at any hour shows a shop in the middle of its day.
 */
const START_HOUR = 14;
const START_MINUTE = 20;

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Moves `Date` of this tab to the start time. `performance.now` stays. */
export function startDemoClock(): void {
  const RealDate = globalThis.Date;
  const start = new RealDate();
  start.setHours(START_HOUR, START_MINUTE, 0, 0);
  const shift = start.getTime() - RealDate.now();
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, parameters: unknown[], newTarget) =>
      Reflect.construct(
        target,
        parameters.length === 0 ? [RealDate.now() + shift] : parameters,
        newTarget,
      ) as object,
    apply: (target) => new target(RealDate.now() + shift).toString(),
    get: (target, key) =>
      key === "now"
        ? () => RealDate.now() + shift
        : (Reflect.get(target, key) as unknown),
  });
}

/** The start of the local day that holds `at`. */
export function startOfLocalDay(at: number): number {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** The local day of `at` as `YYYY-MM-DD`. */
export function localDay(at: number): string {
  return new Date(at).toLocaleDateString("en-CA");
}

export function iso(at: number): string {
  return new Date(at).toISOString();
}
