import { shopMinuteText, type ShopDay } from "@kiji-kinetics/control-api";

export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export function hoursText(
  day: Pick<ShopDay, "closed" | "opensAtMinute" | "closesAtMinute">,
): string {
  return day.closed
    ? "closed"
    : `${shopMinuteText(day.opensAtMinute)}–${shopMinuteText(day.closesAtMinute)}`;
}
