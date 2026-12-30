export function isKnownTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function isTimeZoneName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 64 &&
    isKnownTimeZone(value)
  );
}

type LocalClock = Readonly<{ date: string; asUtc: number }>;

export function localClock(instant: number, timeZone: string): LocalClock {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((candidate) => candidate.type === type)?.value ?? "00";
  const date = `${part("year")}-${part("month")}-${part("day")}`;
  return {
    date,
    asUtc: Date.parse(
      `${date}T${part("hour")}:${part("minute")}:${part("second")}.000Z`,
    ),
  };
}

export function localDate(instant: number, timeZone: string): string {
  return localClock(instant, timeZone).date;
}

export function nextLocalMidnight(now: number, timeZone: string): string {
  const second = Math.floor(now / 1000) * 1000;
  const clock = localClock(second, timeZone);
  const midnightAsUtc = Date.parse(`${clock.date}T00:00:00.000Z`) + 86_400_000;
  const first = midnightAsUtc - (clock.asUtc - second);
  const there = localClock(first, timeZone);
  return new Date(midnightAsUtc - (there.asUtc - first)).toISOString();
}

export function localMidnight(date: string, timeZone: string): number {
  const asUtc = Date.parse(`${date}T00:00:00.000Z`);
  const first = asUtc - (localClock(asUtc, timeZone).asUtc - asUtc);
  return asUtc - (localClock(first, timeZone).asUtc - first);
}

export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}
