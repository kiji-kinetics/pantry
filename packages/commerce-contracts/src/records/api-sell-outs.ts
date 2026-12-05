// Sell-outs and the demand after them (Plan 106): for each local day and
// product of one location, the pieces sold, when the product was off sale,
// how many customers still asked for it, and the pieces that left as waste.
// It also gives the shop's orders for each local half hour of each weekday,
// so that a reader can tell what share of a day's customers came after a
// sell-out, and each product's pieces for each half hour of its days with no
// sell-out. It holds no order, no line and no buyer.
import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
} from "@kiji-kinetics/contract-schema";
import { normalizedTextSchema, utcTimestampSchema } from "./fields.ts";
import {
  ImmutableArray,
  ReadonlyStrictObject,
  wireRecordParser,
} from "./wire-objects.ts";

const text = normalizedTextSchema;

/** A local date, `YYYY-MM-DD`, in the time zone of the read. */
const localDateSchema = Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" });

const sellOutPeriodV1Schema = ReadonlyStrictObject({
  /** When the product went off sale. */
  at: utcTimestampSchema,
  /** When it came back on the same day; null when it stayed off sale. */
  backAt: Type.Union([utcTimestampSchema, Type.Null()]),
  /** `mark`: staff marked it sold out. `stock`: a sale took its counted stock to zero. */
  source: Type.Union([Type.Literal("mark"), Type.Literal("stock")]),
});
export type CommerceSellOutPeriodV1 = Static<typeof sellOutPeriodV1Schema>;

const sellOutDayV1Schema = ReadonlyStrictObject({
  localDate: localDateSchema,
  variantId: text,
  productId: text,
  title: text,
  /** The counted stock item of the product; null when nobody counts it. */
  inventoryItemId: Type.Union([text, Type.Null()]),
  /** The pieces that orders at the location took on the day, cancelled orders left out. */
  soldPieces: NonNegativeInteger,
  /** The periods off sale, in the order of time. */
  soldOut: ImmutableArray(sellOutPeriodV1Schema),
  /** The pieces sold up to the first period off sale; the sold pieces when there is none. */
  soldBeforePieces: NonNegativeInteger,
  /** The customers who asked for the product while it was off sale. */
  asks: NonNegativeInteger,
  /** The pieces of the counted item that left as waste or damage on the day. */
  wastePieces: NonNegativeInteger,
});
export type CommerceSellOutDayV1 = Static<typeof sellOutDayV1Schema>;

/** 0 is Sunday, as `Date.getDay`. */
const weekdaySchema = Type.Integer({ minimum: 0, maximum: 6 });

/** 48 counts, one for each local half hour of a day, from 00:00. */
const halfHourCountsSchema = ImmutableArray(NonNegativeInteger, {
  minItems: 48,
  maxItems: 48,
});

const orderCurveV1Schema = ReadonlyStrictObject({
  weekday: weekdaySchema,
  /** The days of this weekday in the curve window that had an order. */
  days: NonNegativeInteger,
  /** The orders of each local half hour. */
  halfHourOrders: halfHourCountsSchema,
});
export type CommerceOrderCurveV1 = Static<typeof orderCurveV1Schema>;

/**
 * The demand of one product on one weekday (Plan 106 D6), from the days of
 * the curve window on which it sold and never went off sale: a sell-out cuts
 * the demand of its day short, so such a day gives no shape.
 */
const productCurveV1Schema = ReadonlyStrictObject({
  variantId: text,
  weekday: weekdaySchema,
  /** The days of this weekday in the curve window with a piece sold and no period off sale. */
  days: NonNegativeInteger,
  /** The pieces sold on those days. */
  soldPieces: NonNegativeInteger,
  /** The pieces sold in each local half hour of those days. */
  halfHourPieces: halfHourCountsSchema,
});
export type CommerceProductCurveV1 = Static<typeof productCurveV1Schema>;

const commerceSellOutReportV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.sell-out-report.v1"),
  merchantId: text,
  merchantRevision: NonNegativeInteger,
  locationId: text,
  timeZone: text,
  start: utcTimestampSchema,
  end: utcTimestampSchema,
  /** The curves come from the orders of these weeks, which end at `end`. */
  curveWeeks: PositiveInteger,
  /** True when the window held more records than this read looked at. */
  truncated: Type.Boolean(),
  /** The orders that name no location and have no fulfillment. */
  ordersWithoutLocation: NonNegativeInteger,
  orderCurves: ImmutableArray(orderCurveV1Schema),
  /**
   * One curve for each variant and weekday with a day that counts. Only a
   * read with `productCurves=1` gives the key, and an engine before Plan 106
   * D6 never gives it.
   */
  productCurves: Type.Optional(ImmutableArray(productCurveV1Schema)),
  days: ImmutableArray(sellOutDayV1Schema),
});
export type CommerceSellOutReportV1 = Static<
  typeof commerceSellOutReportV1Schema
>;

export const parseCommerceSellOutReportV1 = wireRecordParser(
  commerceSellOutReportV1Schema,
);
