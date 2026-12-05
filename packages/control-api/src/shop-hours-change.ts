import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

import { strict } from "./device-shapes.ts";
import {
  isShopDate,
  type ShopHours,
  type ShopSpecialDay,
} from "./shop-hours.ts";

/**
 * One change of the shop hours (Plan 102): the hours of one date (a special
 * day), the end of a special day, or the hours of each week on one weekday.
 * The Hours & roster page and the agent's card make the same change.
 */

const dayHoursSchema = Type.Object(
  {
    closed: Type.Boolean(),
    opensAtMinute: Type.Integer({ minimum: 0, maximum: 1439 }),
    closesAtMinute: Type.Integer({ minimum: 1, maximum: 1440 }),
  },
  strict,
);
export type ShopDayHours = Static<typeof dayHoursSchema>;

const dateSchema = Type.String({ pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" });

const shopHoursChangeSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("date"),
      date: dateSchema,
      day: dayHoursSchema,
      reason: textLimit(Type.String({ maxLength: 80 })),
    },
    strict,
  ),
  Type.Object({ kind: Type.Literal("date_cleared"), date: dateSchema }, strict),
  Type.Object(
    {
      kind: Type.Literal("weekday"),
      /** 0 is Monday. */
      weekday: Type.Integer({ minimum: 0, maximum: 6 }),
      day: dayHoursSchema,
    },
    strict,
  ),
]);
export type ShopHoursChange = Static<typeof shopHoursChangeSchema>;

export function parseShopHoursChange(raw: unknown): ShopHoursChange | null {
  if (!Value.Check(shopHoursChangeSchema, raw)) return null;
  if (
    raw.kind !== "date_cleared" &&
    raw.day.opensAtMinute >= raw.day.closesAtMinute
  )
    return null;
  return raw.kind === "weekday" || isShopDate(raw.date) ? raw : null;
}

export function applyShopHoursChange(
  hours: ShopHours,
  change: ShopHoursChange,
): ShopHours {
  switch (change.kind) {
    case "weekday":
      return {
        ...hours,
        week: hours.week.map((day, index) =>
          index === change.weekday ? change.day : day,
        ),
      };
    case "date_cleared":
      return {
        ...hours,
        specialDays: hours.specialDays.filter(
          (day) => day.date !== change.date,
        ),
      };
    case "date": {
      const special: ShopSpecialDay = {
        date: change.date,
        ...change.day,
        reason: change.reason,
      };
      return {
        ...hours,
        specialDays: [
          ...hours.specialDays.filter((day) => day.date !== change.date),
          special,
        ].sort((left, right) => left.date.localeCompare(right.date)),
      };
    }
  }
}
