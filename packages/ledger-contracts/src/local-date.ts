// The date of the shop. The engine keeps each time as an instant in UTC; a
// date that a rule needs, such as today or the day a file arrived, is the
// date on the clock of the books' time zone (Asia/Tokyo for a Japanese shop).
// The books state gives the time zone, so an app reads today on the same
// clock as the engine.

/** The date of an instant on the clock of a time zone, as YYYY-MM-DD. */
export function ledgerLocalDate(instant: string, timeZone: string): string {
  return ledgerLocalDateTime(instant, timeZone).slice(0, 10);
}

/** The time of an instant on the clock of a time zone, as YYYY-MM-DDTHH:MM:SS. */
export function ledgerLocalDateTime(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((each) => each.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}:${part("second")}`;
}

/** The date `days` days before a YYYY-MM-DD date, as YYYY-MM-DD. */
export function ledgerDateBefore(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - days);
  return day.toISOString().slice(0, 10);
}

/**
 * The instant of 00:00 on the first day of a month on the clock of a time
 * zone, as ISO 8601 in UTC: the start of the month of the books.
 */
export function ledgerMonthStart(month: string, timeZone: string): string {
  const asUtc = Date.parse(`${month}-01T00:00:00.000Z`);
  const offset = (instant: number) =>
    Date.parse(
      `${ledgerLocalDateTime(new Date(instant).toISOString(), timeZone)}.000Z`,
    ) - instant;
  // The offset at the guess, then at the first answer, for a month that
  // starts on a night when the clock changes.
  const first = asUtc - offset(asUtc);
  return new Date(asUtc - offset(first)).toISOString();
}

/** The month after a YYYY-MM month, as YYYY-MM. */
export function ledgerNextMonth(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  return monthNumber === 12
    ? `${year + 1}-01`
    : `${year}-${String(monthNumber + 1).padStart(2, "0")}`;
}

/** Whether a YYYY-MM-DD text is a day of the calendar: 2026-02-31 is not. */
export function ledgerIsDate(value: string): boolean {
  const instant = Date.parse(`${value}T00:00:00Z`);
  return (
    Number.isFinite(instant) &&
    new Date(instant).toISOString().slice(0, 10) === value
  );
}

/** The last day of a YYYY-MM month, as YYYY-MM-DD. */
export function ledgerLastDay(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  const day = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, "0")}`;
}

/** The month before a YYYY-MM month, as YYYY-MM. */
export function ledgerPreviousMonth(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  return monthNumber === 1
    ? `${year - 1}-12`
    : `${year}-${String(monthNumber - 1).padStart(2, "0")}`;
}
