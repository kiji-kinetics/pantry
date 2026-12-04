// Sell-outs and the demand after them (Plan 106): for each local day and
// product of one location, the pieces sold, when the product was off sale,
// how many customers still asked for it, and the pieces that left as waste.
// It also gives the shop's orders for each local half hour of each weekday,
// so that a reader can tell what share of a day's customers came after a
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

const orderCurveV1Schema = ReadonlyStrictObject({
  /** 0 is Sunday, as `Date.getDay`. */
  weekday: Type.Integer({ minimum: 0, maximum: 6 }),
  /** The days of this weekday in the curve window that had an order. */
  days: NonNegativeInteger,
  /** 48 counts: the orders of each local half hour, from 00:00. */
  halfHourOrders: ImmutableArray(NonNegativeInteger),
});
export type CommerceOrderCurveV1 = Static<typeof orderCurveV1Schema>;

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
  /** The orders that are not Register sales and that no location claims. */
  ordersWithoutLocation: NonNegativeInteger,
  orderCurves: ImmutableArray(orderCurveV1Schema),
  days: ImmutableArray(sellOutDayV1Schema),
});
export type CommerceSellOutReportV1 = Static<
  typeof commerceSellOutReportV1Schema
>;

export const parseCommerceSellOutReportV1 = wireRecordParser(
  commerceSellOutReportV1Schema,
);
