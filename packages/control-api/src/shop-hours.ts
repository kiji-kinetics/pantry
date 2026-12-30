import {
  isShopDate,
  parseShopHours,
  shopDateSchema,
  shopHoursSchema,
} from "@kiji-kinetics/contract-schema/shop-hours";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

import { strict } from "./device-shapes.ts";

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
    hours: Type.Union([shopHoursSchema, Type.Null()]),
    specialDaysFrom: shopDateSchema,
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
