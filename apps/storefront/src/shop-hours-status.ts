// The shop's opening hours on its order pages (Plan 102). The catalog
// carries the hours, and the commerce engine refuses a pickup outside them
// (`shop_closed`), so the page says when the shop opens again and sends no
// order while it is closed. A shop that set no hours shows what it showed
// before.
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

/** What the page says about the hours now; undefined with no hours. */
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

/**
 * The engine's refusal of a pickup while the shop is closed, in the words of
 * the page; undefined for every other error.
 */
export function shopClosedError(
  error: CommerceClientError,
  hours: ShopHours | undefined,
  now: number,
  language: Language,
): string | undefined {
  if (error.kind !== "rejected" || error.error.code !== "shop_closed")
    return undefined;
  // The catalog's hours name the shop's today; without them the day is named.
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

/** Today, tomorrow, a weekday in the next week, or a date after it. */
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
