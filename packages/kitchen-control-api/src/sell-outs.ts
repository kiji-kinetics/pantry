import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";

/**
 * Plan 106: the sell-outs of the last days on the Bakes page. For each
 * product that sold out, that customers asked for, or that left as waste:
 * the periods off sale, the asks, the pieces lost after the sell-outs, the
 * waste, and, with Costs & margins, the lost profit and the cost of the waste.
 * The Bakes page and the platform share these shapes.
 */

const text = textLimit(Type.String({ minLength: 1, maxLength: 255 }));
const instant = textLimit(Type.String({ minLength: 1, maxLength: 40 }));
const minor = Type.Integer({ minimum: 0 });

const sellOutSchema = Type.Object(
  {
    localDate: Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
    /** Null on a day when customers asked and no sell-out was recorded. */
    at: Type.Union([instant, Type.Null()]),
    backAt: Type.Union([instant, Type.Null()]),
    source: Type.Union([
      Type.Literal("mark"),
      Type.Literal("stock"),
      Type.Literal("asks"),
    ]),
  },
  { additionalProperties: false },
);

const productMoneySchema = Type.Object(
  {
    /** One piece, ex tax. */
    priceMinor: minor,
    costMinor: minor,
    /** `shop_average`: the product has no recipe cost yet. */
    costSource: Type.Union([
      Type.Literal("recipe"),
      Type.Literal("shop_average"),
    ]),
    lostProfitMinor: minor,
    wasteMinor: minor,
  },
  { additionalProperties: false },
);

const productSchema = Type.Object(
  {
    variantId: text,
    productId: text,
    title: text,
    /** The counted stock item, as the levels name it; null when nobody counts it. */
    inventoryItemId: Type.Union([text, Type.Null()]),
    soldPieces: NonNegativeInteger,
    sellOuts: Type.Array(sellOutSchema),
    asks: NonNegativeInteger,
    lostPieces: NonNegativeInteger,
    wastePieces: NonNegativeInteger,
    money: Type.Union([productMoneySchema, Type.Null()]),
  },
  { additionalProperties: false },
);

const boardSchema = Type.Object(
  {
    ok: Type.Literal(true),
    timeZone: text,
    start: instant,
    end: instant,
    /** The window held more records than the read looked at. */
    truncated: Type.Boolean(),
    /** Null when Costs & margins has no price and cost yet. */
    currency: Type.Union([text, Type.Null()]),
    totals: Type.Object(
      {
        sellOuts: NonNegativeInteger,
        asks: NonNegativeInteger,
        lostPieces: NonNegativeInteger,
        wastePieces: NonNegativeInteger,
        lostProfitMinor: Type.Union([minor, Type.Null()]),
        wasteMinor: Type.Union([minor, Type.Null()]),
      },
      { additionalProperties: false },
    ),
    products: Type.Array(productSchema),
  },
  { additionalProperties: false },
);

export type SellOutBoard = Static<typeof boardSchema>;
export type SellOutBoardProduct = Static<typeof productSchema>;

const decodeBoard = recordParser(boardSchema);

export function parseSellOutBoard(value: unknown): SellOutBoard {
  const result = decodeBoard(value);
  if (!result.ok) throw new Error("The sell-outs answer is not valid.");
  return result.value;
}

/** The days that the Bakes page and the agent may read. */
export const SELL_OUT_WINDOW_DAYS = [7, 14, 28, 56] as const;
export type SellOutWindowDays = (typeof SELL_OUT_WINDOW_DAYS)[number];

export function isSellOutWindowDays(
  value: unknown,
): value is SellOutWindowDays {
  return SELL_OUT_WINDOW_DAYS.some((days) => days === value);
}
