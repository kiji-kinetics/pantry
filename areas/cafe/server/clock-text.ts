import { shopMinuteText, type ShopDay } from "@kiji-kinetics/control-api";

/**
 * The weekdays and the hours of the shop as the reads and the operations of
 * the Hours & roster page write them (Plan 102): `HH:MM` on the shop's clock.
 */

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

/** `08:00–18:00`, or `closed`. */
export function hoursText(
  day: Pick<ShopDay, "closed" | "opensAtMinute" | "closesAtMinute">,
): string {
  return day.closed
    ? "closed"
    : `${shopMinuteText(day.opensAtMinute)}–${shopMinuteText(day.closesAtMinute)}`;
}
