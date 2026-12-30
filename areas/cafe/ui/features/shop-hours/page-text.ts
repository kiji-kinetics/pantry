import {
  addShopDays,
  shopMinuteText,
  type ShopDay,
} from "@kiji-kinetics/control-api";

import { SHOP_HOURS_MESSAGES } from "./shop-hours-messages";

export type Messages = (typeof SHOP_HOURS_MESSAGES)["en"];
export type DayHours = Pick<
  ShopDay,
  "closed" | "opensAtMinute" | "closesAtMinute"
>;

function utcDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

function dateFormat(
  messages: Messages,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(messages.locale, {
    ...options,
    timeZone: "UTC",
  });
}

export function dateText(
  messages: Messages,
  date: string,
  options: Intl.DateTimeFormatOptions,
): string {
  return dateFormat(messages, options).format(utcDate(date));
}

export function weekRange(messages: Messages, weekStart: string): string {
  return dateFormat(messages, {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).formatRange(utcDate(weekStart), utcDate(addShopDays(weekStart, 6)));
}

export function specialDate(messages: Messages, date: string): string {
  return dateText(messages, date, {
    weekday: "short",
    day: "numeric",
    month: "long",
  });
}

export function longDay(messages: Messages, date: string): string {
  return dateText(messages, date, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

export function shortDay(messages: Messages, date: string): string {
  return dateText(messages, date, { weekday: "short", day: "numeric" });
}

export function spanText(
  span: Readonly<{ startsAtMinute: number; endsAtMinute: number }>,
): string {
  return `${shopMinuteText(span.startsAtMinute)}–${shopMinuteText(span.endsAtMinute)}`;
}

export function hoursText(messages: Messages, day: DayHours): string {
  return day.closed
    ? messages.closed
    : spanText({
        startsAtMinute: day.opensAtMinute,
        endsAtMinute: day.closesAtMinute,
      });
}

export function tagText(messages: Messages, day: ShopDay): string | null {
  if (!day.special) return null;
  return day.reason.length > 0 ? day.reason : messages.specialDay;
}

export function amountText(messages: Messages, minutes: number): string {
  return messages.amount(
    new Intl.NumberFormat(messages.locale, {
      maximumFractionDigits: 1,
    }).format(minutes / 60),
  );
}
