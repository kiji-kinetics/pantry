import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

/**
 * The gift of an order as staff read it (Plan 190 phase 2), on the order
 * page, the Order queue ticket and the packing slip: the card message and the
 * noshi (のし, the paper band of a Japanese gift). The message and the name
 * are text that the buyer wrote: a reader treats them as data.
 *
 * The objects are open: a tablet keeps its page open over a release, so a new
 * field is not an error.
 */
const orderGiftViewSchema = Type.Object({
  /** The text of the card, with its line breaks; null: no card. */
  message: Type.Union([Type.String(), Type.Null()]),
  /** Null: no noshi. Both null: a gift with wrapping only. */
  noshi: Type.Union([
    Type.Object({
      /** The words above the bow, as the shop prints them: 御歳暮. */
      words: Type.String(),
      /** What the words mean in English: "Year-end gift". */
      meaning: Type.String(),
      /** The name below the bow; null: none. */
      name: Type.Union([Type.String(), Type.Null()]),
      /** Under the wrapping (内のし) or on the wrapping (外のし). */
      placement: Type.Union([Type.Literal("inside"), Type.Literal("outside")]),
    }),
    Type.Null(),
  ]),
});
export type OrderGiftView = Static<typeof orderGiftViewSchema>;

/** The gift of an answer, or null when the answer holds none. */
export function parseOrderGiftView(raw: unknown): OrderGiftView | null {
  return Value.Check(orderGiftViewSchema, raw) ? raw : null;
}

const moneySchema = Type.Object({
  amountMinor: Type.Integer(),
  currency: Type.String(),
});

/**
 * The packing slip of one order: what goes into the box, and how the order
 * reaches the buyer. The slip of a gift order holds no price and no total
 * (`price` and `totals` are null), because the slip goes into the box.
 */
const orderPackingSlipSchema = Type.Object({
  orderId: Type.String(),
  /**
   * The number of the order that the buyer has on the order page. The buyer
   * of a pickup says it at the counter.
   */
  code: Type.String(),
  /** The name of the shop that took the order; null: it has none. */
  shopName: Type.Union([Type.String(), Type.Null()]),
  /** When the buyer placed the order; null for an order from before the field. */
  placedAt: Type.Union([Type.String(), Type.Null()]),
  /** Null: the order is neither a parcel nor a pickup. */
  handover: Type.Union([
    Type.Object({
      kind: Type.Literal("shipping"),
      /** The day that the shop ships; null: the shop has no schedule. */
      shipOn: Type.Union([Type.String(), Type.Null()]),
      /** The day that the buyer asked for; null: any day. */
      date: Type.Union([Type.String(), Type.Null()]),
      /** The hours of the slot, `16-18`; null: any time. */
      slot: Type.Union([Type.String(), Type.Null()]),
    }),
    Type.Object({
      kind: Type.Literal("pickup"),
      /** When the order is ready for the buyer. */
      at: Type.String(),
    }),
    Type.Null(),
  ]),
  lines: Type.Array(
    Type.Object({
      title: Type.String(),
      quantity: Type.Number(),
      /** What the buyer chose for the line, such as "Oat milk". */
      choices: Type.Array(Type.String()),
      /** Null on the slip of a gift. */
      price: Type.Union([
        Type.Object({ unit: moneySchema, total: moneySchema }),
        Type.Null(),
      ]),
    }),
  ),
  /** Null on the slip of a gift. */
  totals: Type.Union([
    Type.Object({
      subtotal: moneySchema,
      discount: moneySchema,
      shipping: moneySchema,
      tax: moneySchema,
      total: moneySchema,
      /** The prices include the tax, so the total does not add it. */
      taxIncluded: Type.Boolean(),
    }),
    Type.Null(),
  ]),
  /** Null: the order is not a gift. */
  gift: Type.Union([orderGiftViewSchema, Type.Null()]),
});
export type OrderPackingSlip = Static<typeof orderPackingSlipSchema>;

export function parseOrderPackingSlip(raw: unknown): OrderPackingSlip {
  if (!Value.Check(orderPackingSlipSchema, raw))
    throw new Error("The packing slip response is not valid.");
  return raw;
}
