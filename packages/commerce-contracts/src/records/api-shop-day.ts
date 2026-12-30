import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  SafeInteger,
} from "@kiji-kinetics/contract-schema";
import { shopDateSchema } from "@kiji-kinetics/contract-schema/shop-hours";
import { wireMoneySchema } from "./api-common.ts";
import { orderChannelSchema } from "./order-channel.ts";
import {
  currencyCodeTextSchema,
  normalizedTextSchema,
  utcTimestampSchema,
} from "./fields.ts";
import {
  ImmutableArray,
  ReadonlyStrictObject,
  wireRecordParser,
} from "./wire-objects.ts";

const text = normalizedTextSchema;

const signedMoneySchema = ReadonlyStrictObject({
  amountMinor: SafeInteger,
  currency: currencyCodeTextSchema,
});

const shopDayRatePercentSchema = Type.Union([
  Type.Literal(0),
  Type.Literal(8),
  Type.Literal(10),
]);
export type CommerceShopDayRatePercent = Static<
  typeof shopDayRatePercentSchema
>;

export function shopDayRatePercent(
  basisPoints: number,
): CommerceShopDayRatePercent | null {
  return basisPoints === 0
    ? 0
    : basisPoints === 800
      ? 8
      : basisPoints === 1_000
        ? 10
        : null;
}

const shopDayTenderSchema = Type.Union([
  Type.Literal("cash"),
  Type.Literal("bank_transfer"),
  Type.Literal("stored_value"),
  Type.Literal("provider"),
]);
export type CommerceShopDayTender = Static<typeof shopDayTenderSchema>;

const tenderFields = {
  tender: shopDayTenderSchema,
  provider: Type.Union([text, Type.Null()]),
  method: Type.Union([text, Type.Null()]),
};

const exportField = Type.Boolean();

const shopDaySalesV1Schema = ReadonlyStrictObject({
  channel: orderChannelSchema,
  ratePercent: shopDayRatePercentSchema,
  export: exportField,
  amount: wireMoneySchema,
  tax: wireMoneySchema,
});
export type CommerceShopDaySalesV1 = Static<typeof shopDaySalesV1Schema>;

const shopDayChargeV1Schema = ReadonlyStrictObject({
  kind: Type.Union([
    Type.Literal("shipping"),
    Type.Literal("duty"),
    Type.Literal("foreign_tax"),
    Type.Literal("service_fee"),
    Type.Literal("tip"),
    Type.Literal("rounding"),
  ]),
  channel: orderChannelSchema,
  export: exportField,
  amount: wireMoneySchema,
  tax: wireMoneySchema,
});
export type CommerceShopDayChargeV1 = Static<typeof shopDayChargeV1Schema>;

const shopDayTenderTotalV1Schema = ReadonlyStrictObject({
  ...tenderFields,
  amount: wireMoneySchema,
});
export type CommerceShopDayTenderTotalV1 = Static<
  typeof shopDayTenderTotalV1Schema
>;

const shopDayRefundV1Schema = ReadonlyStrictObject({
  ...tenderFields,
  channel: orderChannelSchema,
  ratePercent: Type.Union([shopDayRatePercentSchema, Type.Null()]),
  amount: wireMoneySchema,
  tax: wireMoneySchema,
});
export type CommerceShopDayRefundV1 = Static<typeof shopDayRefundV1Schema>;

const shopDayExceptionCodeSchema = Type.Union([
  Type.Literal("capture_time_unknown"),
  Type.Literal("payment_kind_unknown"),
  Type.Literal("order_paid_across_days"),
  Type.Literal("order_totals_unmatched"),
  Type.Literal("rate_unknown"),
  Type.Literal("refund_rate_unknown"),
  Type.Literal("currency_mismatch"),
]);
export type CommerceShopDayExceptionCode = Static<
  typeof shopDayExceptionCodeSchema
>;

const shopDayExceptionV1Schema = ReadonlyStrictObject({
  code: shopDayExceptionCodeSchema,
  orderId: text,
  amount: wireMoneySchema,
});
export type CommerceShopDayExceptionV1 = Static<
  typeof shopDayExceptionV1Schema
>;

const shopDayDisputeV1Schema = ReadonlyStrictObject({
  disputeId: text,
  orderId: text,
  change: Type.Union([
    Type.Literal("opened"),
    Type.Literal("won"),
    Type.Literal("lost"),
  ]),
  provider: Type.Union([text, Type.Null()]),
  method: Type.Union([text, Type.Null()]),
  amount: wireMoneySchema,
});
export type CommerceShopDayDisputeV1 = Static<typeof shopDayDisputeV1Schema>;

const shopDayUnplacedCaptureV1Schema = ReadonlyStrictObject({
  paymentAttemptId: text,
  change: Type.Union([
    Type.Literal("opened"),
    Type.Literal("refunded"),
    Type.Literal("placed_by_hand"),
  ]),
  provider: Type.Union([text, Type.Null()]),
  amount: wireMoneySchema,
});
export type CommerceShopDayUnplacedCaptureV1 = Static<
  typeof shopDayUnplacedCaptureV1Schema
>;

const shopDayWindowSchema = ReadonlyStrictObject({
  start: utcTimestampSchema,
  end: utcTimestampSchema,
});

export const commerceShopDaySummaryV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.shop-day-summary.v1"),
  businessDate: shopDateSchema,
  timeZone: text,
  window: shopDayWindowSchema,
  currency: currencyCodeTextSchema,
  orderCount: NonNegativeInteger,
  sales: ImmutableArray(shopDaySalesV1Schema),
  charges: ImmutableArray(shopDayChargeV1Schema),
  tenders: ImmutableArray(shopDayTenderTotalV1Schema),
  refunds: ImmutableArray(shopDayRefundV1Schema),
  exceptions: ImmutableArray(shopDayExceptionV1Schema),
  disputes: ImmutableArray(shopDayDisputeV1Schema),
  unplacedCaptures: ImmutableArray(shopDayUnplacedCaptureV1Schema),
  cash: ReadonlyStrictObject({
    openingFloat: wireMoneySchema,
    sales: wireMoneySchema,
    refunds: wireMoneySchema,
  }),
});
export type CommerceShopDaySummaryV1 = Static<
  typeof commerceShopDaySummaryV1Schema
>;

const commerceShopDayV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.shop-day.v1"),
  merchantId: text,
  summary: commerceShopDaySummaryV1Schema,
  expectedCashBeforePaidOut: signedMoneySchema,
  newestCloseId: Type.Union([text, Type.Null()]),
});
export type CommerceShopDayV1 = Static<typeof commerceShopDayV1Schema>;

export const commerceShopDayCloseV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.shop-day-close.v1"),
  merchantId: text,
  closeId: text,
  businessDate: shopDateSchema,
  timeZone: text,
  window: shopDayWindowSchema,
  openingFloat: wireMoneySchema,
  cashSales: wireMoneySchema,
  cashRefunds: wireMoneySchema,
  cashPaidOut: wireMoneySchema,
  expectedCash: signedMoneySchema,
  countedCash: wireMoneySchema,
  difference: signedMoneySchema,
  nextFloat: wireMoneySchema,
  summary: commerceShopDaySummaryV1Schema,
  closedAt: utcTimestampSchema,
});
export type CommerceShopDayCloseV1 = Static<
  typeof commerceShopDayCloseV1Schema
>;

export const SHOP_DAY_CLOSE_LIST_LIMIT = 100;

const commerceShopDayClosesV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.shop-day-closes.v1"),
  merchantId: text,
  from: shopDateSchema,
  to: shopDateSchema,
  closes: ImmutableArray(commerceShopDayCloseV1Schema, {
    maxItems: SHOP_DAY_CLOSE_LIST_LIMIT,
  }),
});
export type CommerceShopDayClosesV1 = Static<
  typeof commerceShopDayClosesV1Schema
>;

const closeShopDayCommandSchema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.close-shop-day.v1"),
  merchantId: text,
  idempotencyKey: text,
  requestedAt: utcTimestampSchema,
  countedCash: wireMoneySchema,
  cashPaidOut: wireMoneySchema,
  nextFloat: wireMoneySchema,
  openingFloat: Type.Optional(wireMoneySchema),
});
export type CloseShopDayCommand = Static<typeof closeShopDayCommandSchema>;

export const parseCommerceShopDaySummaryV1 = wireRecordParser(
  commerceShopDaySummaryV1Schema,
);
export const parseCommerceShopDayV1 = wireRecordParser(commerceShopDayV1Schema);
export const parseCommerceShopDayCloseV1 = wireRecordParser(
  commerceShopDayCloseV1Schema,
);
export const parseCommerceShopDayClosesV1 = wireRecordParser(
  commerceShopDayClosesV1Schema,
);
export const parseCloseShopDayCommand = wireRecordParser(
  closeShopDayCommandSchema,
);
