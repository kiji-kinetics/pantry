import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

const orderGiftViewSchema = Type.Object({
  message: Type.Union([Type.String(), Type.Null()]),
  noshi: Type.Union([
    Type.Object({
      words: Type.String(),
      meaning: Type.String(),
      name: Type.Union([Type.String(), Type.Null()]),
      placement: Type.Union([Type.Literal("inside"), Type.Literal("outside")]),
    }),
    Type.Null(),
  ]),
});
export type OrderGiftView = Static<typeof orderGiftViewSchema>;

export function parseOrderGiftView(raw: unknown): OrderGiftView | null {
  return Value.Check(orderGiftViewSchema, raw) ? raw : null;
}

const moneySchema = Type.Object({
  amountMinor: Type.Integer(),
  currency: Type.String(),
});

const orderPackingSlipSchema = Type.Object({
  orderId: Type.String(),
  code: Type.String(),
  shopName: Type.Union([Type.String(), Type.Null()]),
  placedAt: Type.Union([Type.String(), Type.Null()]),
  handover: Type.Union([
    Type.Object({
      kind: Type.Literal("shipping"),
      shipOn: Type.Union([Type.String(), Type.Null()]),
      date: Type.Union([Type.String(), Type.Null()]),
      slot: Type.Union([Type.String(), Type.Null()]),
    }),
    Type.Object({
      kind: Type.Literal("pickup"),
      at: Type.String(),
    }),
    Type.Null(),
  ]),
  lines: Type.Array(
    Type.Object({
      title: Type.String(),
      quantity: Type.Number(),
      choices: Type.Array(Type.String()),
      price: Type.Union([
        Type.Object({ unit: moneySchema, total: moneySchema }),
        Type.Null(),
      ]),
    }),
  ),
  totals: Type.Union([
    Type.Object({
      subtotal: moneySchema,
      discount: moneySchema,
      shipping: moneySchema,
      tax: moneySchema,
      total: moneySchema,
      taxIncluded: Type.Boolean(),
    }),
    Type.Null(),
  ]),
  gift: Type.Union([orderGiftViewSchema, Type.Null()]),
});
export type OrderPackingSlip = Static<typeof orderPackingSlipSchema>;

export function parseOrderPackingSlip(raw: unknown): OrderPackingSlip {
  if (!Value.Check(orderPackingSlipSchema, raw))
    throw new Error("The packing slip response is not valid.");
  return raw;
}
