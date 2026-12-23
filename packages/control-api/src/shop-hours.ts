import {
  isShopDate,
  parseShopHours,
  shopDateSchema,
  shopHoursSchema,
} from "@kiji-kinetics/contract-schema/shop-hours";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

import { strict } from "./device-shapes.ts";

/**
 * The opening hours of the shop (Plan 102). The shapes and the clock are in
 * `@kiji-kinetics/contract-schema/shop-hours`, because the commerce engine
 * reads the same hours for the QR order page. This file adds what the Portal
 * and the Platform exchange: the view of the Hours page and its save.
 */
export {
  addShopDays,
  isShopDate,
  parseShopHours,
  shopHoursOn,
  shopLocalTime,
  shopMinuteText,
  shopOpenState,
  shopWeekday,
  shopWeekStart,
  type ShopDay,
  type ShopHours,
  type ShopSpecialDay,
  type ShopWeekdayHours,
} from "@kiji-kinetics/contract-schema/shop-hours";

/**
 * What a save of the hours did to the QR order page: the engine took the
 * hours, it had them already, the Organisation has no shop, or the engine
 * did not answer. A failed update keeps the saved hours; a save again tries
 * again.
 */
const shopHoursOrderPageSchema = Type.Union([
  Type.Literal("updated"),
  Type.Literal("unchanged"),
  Type.Literal("no_shop"),
  Type.Literal("failed"),
]);
export type ShopHoursOrderPage = Static<typeof shopHoursOrderPageSchema>;

const shopHoursViewSchema = Type.Object(
  {
    ok: Type.Literal(true),
    /** Null until a person saves the hours. */
    hours: Type.Union([shopHoursSchema, Type.Null()]),
    /** A save replaces the special days from this date on. */
    specialDaysFrom: shopDateSchema,
    /** Only in the answer of a save. */
    orderPage: Type.Optional(shopHoursOrderPageSchema),
  },
  strict,
);
export type ShopHoursView = Static<typeof shopHoursViewSchema>;

export const shopHoursSaveSchema = Type.Object(
  { hours: shopHoursSchema, specialDaysFrom: shopDateSchema },
  strict,
);
export type ShopHoursSave = Static<typeof shopHoursSaveSchema>;

export function parseShopHoursView(raw: unknown): ShopHoursView | null {
  if (!Value.Check(shopHoursViewSchema, raw)) return null;
  return raw.hours === null || parseShopHours(raw.hours) !== null ? raw : null;
}

export function parseShopHoursSave(raw: unknown): ShopHoursSave | null {
  if (!Value.Check(shopHoursSaveSchema, raw)) return null;
  if (!isShopDate(raw.specialDaysFrom) || parseShopHours(raw.hours) === null)
    return null;
  return raw.hours.specialDays.every((day) => day.date >= raw.specialDaysFrom)
    ? raw
    : null;
}
