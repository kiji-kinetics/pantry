import {
  addShopDays,
  shopMinuteText,
  shopOpenState,
  type CommerceClientError,
  type ShopHours,
  type ShopMoment,
} from "@kiji-kinetics/commerce-client";
import type { Language } from "@kiji-kinetics/std/language";

import { CAFE_INTERFACE_COPY } from "./cafe-copy.ts";

export type ShopHoursNotice = Readonly<{ open: boolean; text: string }>;

export function shopHoursNotice(
  hours: ShopHours | undefined,
  now: number,
  language: Language,
): ShopHoursNotice | undefined {
  if (hours === undefined) return undefined;
  const state = shopOpenState(hours, now);
  if (!state.open)
    return {
      open: false,
      text: closedText(state.nextOpening, state.today.date, language),
    };
  return {
    open: true,
    text: CAFE_INTERFACE_COPY[language].openToday
      .replace("{opens}", shopMinuteText(state.today.opensAtMinute))
      .replace("{closes}", shopMinuteText(state.today.closesAtMinute)),
  };
}

export function shopClosedError(
  error: CommerceClientError,
  hours: ShopHours | undefined,
  now: number,
  language: Language,
): string | undefined {
  if (error.kind !== "rejected" || error.error.code !== "shop_closed")
    return undefined;
  const today =
    hours === undefined ? undefined : shopOpenState(hours, now).today.date;
  return closedText(error.error.nextOpening, today, language);
}

function closedText(
  nextOpening: ShopMoment | null,
  today: string | undefined,
  language: Language,
): string {
  const copy = CAFE_INTERFACE_COPY[language];
  return nextOpening === null
    ? copy.closedNow
    : copy.closedUntil
        .replace("{day}", openingDay(nextOpening.date, today, language))
        .replace("{time}", shopMinuteText(nextOpening.minute));
}

function openingDay(
  date: string,
  today: string | undefined,
  language: Language,
): string {
  const copy = CAFE_INTERFACE_COPY[language];
  if (date === today) return copy.openingToday;
  if (today !== undefined && date === addShopDays(today, 1))
    return copy.openingTomorrow;
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const withinWeek = today !== undefined && date < addShopDays(today, 7);
  return new Intl.DateTimeFormat(language, {
    weekday: "long",
    ...(withinWeek ? {} : { month: "long", day: "numeric" }),
    timeZone: "UTC",
  }).format(Date.UTC(year, month - 1, day));
}
