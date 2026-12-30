const START_HOUR = 14;
const START_MINUTE = 20;

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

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

export function startOfLocalDay(at: number): number {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function localDay(at: number): string {
  return new Date(at).toLocaleDateString("en-CA");
}

export function iso(at: number): string {
  return new Date(at).toISOString();
}
