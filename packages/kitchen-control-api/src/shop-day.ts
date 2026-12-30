import { Type, type Static } from "typebox";
import { recordParser } from "@kiji-kinetics/contract-schema";
import {
  commerceShopDayCloseV1Schema,
  commerceShopDaySummaryV1Schema,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-day";

const shopDayViewSchema = Type.Union([
  Type.Object(
    {
      state: Type.Literal("open"),
      summary: commerceShopDaySummaryV1Schema,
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

const shopDayCloseInputSchema = Type.Object(
  {
    countedCashMinor: minor,
    cashPaidOutMinor: minor,
    nextFloatMinor: minor,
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

export function parseShopDayCloseInput(
  value: unknown,
): ShopDayCloseInput | null {
  const result = decodeCloseInput(value);
  return result.ok ? result.value : null;
}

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
