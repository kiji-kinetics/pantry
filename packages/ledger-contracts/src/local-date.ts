// The date of the shop. The engine keeps each time as an instant in UTC; a
// date that a rule needs, such as today or the day a file arrived, is the
// date on the clock of the books' time zone (Asia/Tokyo for a Japanese shop).
// The books state gives the time zone, so an app reads today on the same
// clock as the engine.

/** The date of an instant on the clock of a time zone, as YYYY-MM-DD. */
export function ledgerLocalDate(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((each) => each.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** The date `days` days before a YYYY-MM-DD date, as YYYY-MM-DD. */
export function ledgerDateBefore(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - days);
  return day.toISOString().slice(0, 10);
}
