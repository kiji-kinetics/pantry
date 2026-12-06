import { shopMinuteText, type ShopDay } from "@kiji-kinetics/control-api";

/**
 * The dates and times of the shop as the agent reads and writes them, for
 * the shop hours tools and the roster tools (Plan 102): `YYYY-MM-DD`, and
 * `HH:MM` on the shop's clock, where `24:00` is the end of the day.
 */

export const DATE_PATTERN = "^[0-9]{4}-[0-9]{2}-[0-9]{2}$";
export const TIME_PATTERN = "^([01][0-9]|2[0-3]):[0-5][0-9]$|^24:00$";

/** Index 0 is Monday, as in the shop week. */
export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

/** The minute of the day of an `HH:MM` text, or null for null. */
export function minuteOf(text: string | null): number | null {
  if (text === null) return null;
  const [hours = "", minutes = ""] = text.split(":");
  return Number(hours) * 60 + Number(minutes);
}

/** `08:00–18:00`, or `closed`. */
export function hoursText(
  day: Pick<ShopDay, "closed" | "opensAtMinute" | "closesAtMinute">,
): string {
  return day.closed
    ? "closed"
    : `${shopMinuteText(day.opensAtMinute)}–${shopMinuteText(day.closesAtMinute)}`;
}
