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

const localDateSchema = Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" });

const sellOutPeriodV1Schema = ReadonlyStrictObject({
  at: utcTimestampSchema,
  backAt: Type.Union([utcTimestampSchema, Type.Null()]),
  source: Type.Union([Type.Literal("mark"), Type.Literal("stock")]),
});
export type CommerceSellOutPeriodV1 = Static<typeof sellOutPeriodV1Schema>;

const sellOutDayV1Schema = ReadonlyStrictObject({
  localDate: localDateSchema,
  variantId: text,
  productId: text,
  title: text,
  inventoryItemId: Type.Union([text, Type.Null()]),
  soldPieces: NonNegativeInteger,
  soldOut: ImmutableArray(sellOutPeriodV1Schema),
  soldBeforePieces: NonNegativeInteger,
  asks: NonNegativeInteger,
  wastePieces: NonNegativeInteger,
});
export type CommerceSellOutDayV1 = Static<typeof sellOutDayV1Schema>;

const weekdaySchema = Type.Integer({ minimum: 0, maximum: 6 });

const halfHourCountsSchema = ImmutableArray(NonNegativeInteger, {
  minItems: 48,
  maxItems: 48,
});

const orderCurveV1Schema = ReadonlyStrictObject({
  weekday: weekdaySchema,
  days: NonNegativeInteger,
  halfHourOrders: halfHourCountsSchema,
});
export type CommerceOrderCurveV1 = Static<typeof orderCurveV1Schema>;

const productCurveV1Schema = ReadonlyStrictObject({
  variantId: text,
  weekday: weekdaySchema,
  days: NonNegativeInteger,
  soldPieces: NonNegativeInteger,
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
  curveWeeks: PositiveInteger,
  truncated: Type.Boolean(),
  ordersWithoutLocation: NonNegativeInteger,
  orderCurves: ImmutableArray(orderCurveV1Schema),
  productCurves: Type.Optional(ImmutableArray(productCurveV1Schema)),
  days: ImmutableArray(sellOutDayV1Schema),
});
export type CommerceSellOutReportV1 = Static<
  typeof commerceSellOutReportV1Schema
>;

export const parseCommerceSellOutReportV1 = wireRecordParser(
  commerceSellOutReportV1Schema,
);
