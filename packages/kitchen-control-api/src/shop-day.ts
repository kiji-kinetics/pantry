import { Type, type Static } from "typebox";
import { recordParser } from "@kiji-kinetics/contract-schema";
import {
  commerceShopDayCloseV1Schema,
  commerceShopDaySummaryV1Schema,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-day";

/**
 * Plan 110 phase 2: the day of the shop on the Close the day sheet (KIT-05).
 *
 * - `open`: the day that is open now, with the cash that the drawer should
 *   hold before the cash paid from it. `firstClose` is true when the shop
 *   never closed a day, so the sheet asks for the float that the drawer
 *   started with.
 * - `closed`: the shop closed today already; the close.
 * - `shop_hours_not_set`: the shop has no time zone; the sheet sends the
 *   person to Hours.
 * - `not_connected`: the shop has no commerce engine.
 *
 * The Bakes page, the Register and the platform share these shapes.
 */
const shopDayViewSchema = Type.Union([
  Type.Object(
    {
      state: Type.Literal("open"),
      summary: commerceShopDaySummaryV1Schema,
      /** The float, plus the cash sales, less the cash refunds; can be below zero. */
      expectedBeforePaidOutMinor: Type.Integer(),
      firstClose: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    { state: Type.Literal("closed"), close: commerceShopDayCloseV1Schema },
    { additionalProperties: false },
  ),
  Type.Object(
    { state: Type.Literal("shop_hours_not_set") },
    { additionalProperties: false },
  ),
  Type.Object(
    { state: Type.Literal("not_connected") },
    { additionalProperties: false },
  ),
]);
export type ShopDayView = Static<typeof shopDayViewSchema>;

const decodeView = recordParser(shopDayViewSchema);

export function parseShopDayView(value: unknown): ShopDayView {
  const result = decodeView(value);
  if (!result.ok) throw new Error("The shop day answer is not valid.");
  return result.value;
}

const minor = Type.Integer({ minimum: 0, maximum: 1_000_000_000_000 });

/**
 * The cash step of the sheet. Each amount is in the minor unit of the day's
 * currency. `expectedBeforePaidOutMinor` is the expected cash that the
 * person saw: a sale or a refund since then refuses the close
 * (`shop_day_changed`), so the person counts again with the new figure.
 */
const shopDayCloseInputSchema = Type.Object(
  {
    countedCashMinor: minor,
    cashPaidOutMinor: minor,
    nextFloatMinor: minor,
    /** The float that the drawer started with; only on the first close. */
    openingFloatMinor: Type.Optional(minor),
    expectedBeforePaidOutMinor: Type.Integer({
      minimum: -1_000_000_000_000,
      maximum: 1_000_000_000_000,
    }),
  },
  { additionalProperties: false },
);
export type ShopDayCloseInput = Static<typeof shopDayCloseInputSchema>;

const decodeCloseInput = recordParser(shopDayCloseInputSchema);

/** The input of a close, or null when it is not one. */
export function parseShopDayCloseInput(
  value: unknown,
): ShopDayCloseInput | null {
  const result = decodeCloseInput(value);
  return result.ok ? result.value : null;
}

/**
 * The cash that the drawer should hold at the count, as the engine computes
 * it: the expected cash before the cash paid out, plus the opening float of
 * a first close, less the cash paid from the drawer.
 */
export function expectedCountMinor(
  input: Pick<
    ShopDayCloseInput,
    "expectedBeforePaidOutMinor" | "openingFloatMinor" | "cashPaidOutMinor"
  >,
): number {
  return (
    input.expectedBeforePaidOutMinor +
    (input.openingFloatMinor ?? 0) -
    input.cashPaidOutMinor
  );
}
