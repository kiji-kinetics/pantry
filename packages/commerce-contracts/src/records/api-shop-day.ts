// The shop day (Plan 110 phase 2): what one business day of the shop sold,
// took and gave back, and the close that freezes it with the cash count.
// The day runs from the close of the day before (or the shop's midnight when
// that day had no close) to the close. A sale belongs to the day of its
// capture, so an order that a buyer pays later counts on the day that the
// money arrives. Books reads a close and posts its entries; the summary is
// what it posts from. Every amount is an integer in minor units.
import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  SafeInteger,
} from "@kiji-kinetics/contract-schema";
import { shopDateSchema } from "@kiji-kinetics/contract-schema/shop-hours";
import { wireMoneySchema } from "./api-common.ts";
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

/** An amount that can be below zero: a cash difference or an expected cash. */
const signedMoneySchema = ReadonlyStrictObject({
  amountMinor: SafeInteger,
  currency: currencyCodeTextSchema,
});

/** Where an order was sold, from the kind of its origin. */
const shopDayChannelSchema = Type.Union([
  Type.Literal("counter"),
  Type.Literal("online"),
  Type.Literal("marketplace"),
  Type.Literal("agent"),
]);
export type CommerceShopDayChannel = Static<typeof shopDayChannelSchema>;

/** The one channel grouping of an order origin (Plan 110 phase 2). */
export function shopDayChannelOf(
  originKind: "point_of_sale" | "online" | "marketplace" | "agent",
): CommerceShopDayChannel {
  return originKind === "point_of_sale" ? "counter" : originKind;
}

/** The consumption tax rates that the day posts; any other rate is an exception. */
const shopDayRatePercentSchema = Type.Union([
  Type.Literal(0),
  Type.Literal(8),
  Type.Literal(10),
]);
export type CommerceShopDayRatePercent = Static<
  typeof shopDayRatePercentSchema
>;

/** The percent of a rate in basis points, or null when the day does not post it. */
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

/**
 * How the money came in or went back: cash or a bank transfer that staff
 * took, a gift card or store credit, or a payment provider.
 */
const shopDayTenderSchema = Type.Union([
  Type.Literal("cash"),
  Type.Literal("bank_transfer"),
  Type.Literal("stored_value"),
  Type.Literal("provider"),
]);
export type CommerceShopDayTender = Static<typeof shopDayTenderSchema>;

/**
 * A tender and, for a provider, its `payment_provider` value (`square_pos`
 * for a Square Point of Sale handoff) and the method when it is known:
 * `card`, `konbini`, … online, `card`, `felica` or `qr_code` at a reader.
 */
const tenderFields = {
  tender: shopDayTenderSchema,
  provider: Type.Union([text, Type.Null()]),
  method: Type.Union([text, Type.Null()]),
};

/**
 * An export sale (輸出免税): an order whose checkout ships it out of Japan
 * (`destinationCountry` of its shipping quote is not `JP`). Its lines count
 * at 0% with no consumption tax, and the foreign tax of the order is a
 * charge of its own (`foreign_tax`).
 */
const exportField = Type.Boolean();

const shopDaySalesV1Schema = ReadonlyStrictObject({
  channel: shopDayChannelSchema,
  ratePercent: shopDayRatePercentSchema,
  export: exportField,
  /**
   * The lines after their discounts, tax included. An export line has no
   * consumption tax, and its amount leaves out the foreign tax.
   */
  amount: wireMoneySchema,
  /** The tax in `amount`: the sum of the tax of each line; 0 for an export. */
  tax: wireMoneySchema,
});
export type CommerceShopDaySalesV1 = Static<typeof shopDaySalesV1Schema>;

const shopDayChargeV1Schema = ReadonlyStrictObject({
  kind: Type.Union([
    Type.Literal("shipping"),
    Type.Literal("duty"),
    /** The tax of another country on an export order (Singapore GST, …). */
    Type.Literal("foreign_tax"),
    Type.Literal("service_fee"),
    Type.Literal("tip"),
    Type.Literal("rounding"),
  ]),
  channel: shopDayChannelSchema,
  export: exportField,
  /**
   * Tax included; only the shipping of a domestic order carries tax. The
   * shipping of an export order leaves out the foreign tax.
   */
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
  channel: shopDayChannelSchema,
  /** The rate of the order; null when the order has lines at several rates. */
  ratePercent: Type.Union([shopDayRatePercentSchema, Type.Null()]),
  amount: wireMoneySchema,
  /**
   * The tax that went back: the tax of each line that went back whole, the
   * part of a line's tax rounded down, and the tax that the refund names
   * apart. So a refund takes back the tax of its receipt (積上げ).
   */
  tax: wireMoneySchema,
});
export type CommerceShopDayRefundV1 = Static<typeof shopDayRefundV1Schema>;

/**
 * A record that the day cannot post by itself. An order with an exception
 * adds no sales and no tenders; a refund with an exception adds no refund,
 * except `refund_rate_unknown`, which keeps the refund with no rate.
 */
const shopDayExceptionCodeSchema = Type.Union([
  /** A captured payment of the order has no capture time. */
  Type.Literal("capture_time_unknown"),
  /** A payment is not cash, a bank transfer, stored value or a provider. */
  Type.Literal("payment_kind_unknown"),
  /** Some payments of the order were captured in another day. */
  Type.Literal("order_paid_across_days"),
  /** The sales and charges of the order do not add up to its total. */
  Type.Literal("order_totals_unmatched"),
  /** A line of the order is not at 0, 8 or 10 percent. */
  Type.Literal("rate_unknown"),
  /** A refund of an order with lines at several rates. */
  Type.Literal("refund_rate_unknown"),
  /** The order or the refund is not in the currency of the day. */
  Type.Literal("currency_mismatch"),
]);
export type CommerceShopDayExceptionCode = Static<
  typeof shopDayExceptionCodeSchema
>;

const shopDayExceptionV1Schema = ReadonlyStrictObject({
  code: shopDayExceptionCodeSchema,
  orderId: text,
  /** The money that the day leaves out: the order, the payment or the refund. */
  amount: wireMoneySchema,
});
export type CommerceShopDayExceptionV1 = Static<
  typeof shopDayExceptionV1Schema
>;

/**
 * A change of a payment dispute (chargeback) in the window: it opened (the
 * first time that the provider reported it), or the shop won or lost it.
 * One dispute can give two rows in one day.
 */
const shopDayDisputeV1Schema = ReadonlyStrictObject({
  disputeId: text,
  orderId: text,
  change: Type.Union([
    Type.Literal("opened"),
    Type.Literal("won"),
    Type.Literal("lost"),
  ]),
  /** The provider and the method of the disputed payment; null when unknown. */
  provider: Type.Union([text, Type.Null()]),
  method: Type.Union([text, Type.Null()]),
  /** The disputed amount, in the currency of the dispute. */
  amount: wireMoneySchema,
});
export type CommerceShopDayDisputeV1 = Static<typeof shopDayDisputeV1Schema>;

/**
 * A change of a capture with no order (`checkout_capture_unplaced`) in the
 * window: the provider took money that no order holds (`opened`), and staff
 * gave it back (`refunded`) or made its order by hand (`placed_by_hand`).
 */
const shopDayUnplacedCaptureV1Schema = ReadonlyStrictObject({
  paymentAttemptId: text,
  change: Type.Union([
    Type.Literal("opened"),
    Type.Literal("refunded"),
    Type.Literal("placed_by_hand"),
  ]),
  /**
   * The `payment_provider` of the attempt's binding (`square_pos` for a
   * Square Point of Sale handoff); null when the attempt is not known.
   */
  provider: Type.Union([text, Type.Null()]),
  amount: wireMoneySchema,
});
export type CommerceShopDayUnplacedCaptureV1 = Static<
  typeof shopDayUnplacedCaptureV1Schema
>;

/** The half-open window of the day: from `start`, up to but not at `end`. */
const shopDayWindowSchema = ReadonlyStrictObject({
  start: utcTimestampSchema,
  end: utcTimestampSchema,
});

export const commerceShopDaySummaryV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.shop-day-summary.v1"),
  /** The shop's local date at the end of the window. */
  businessDate: shopDateSchema,
  timeZone: text,
  window: shopDayWindowSchema,
  currency: currencyCodeTextSchema,
  /** The orders whose sales the day counts. */
  orderCount: NonNegativeInteger,
  sales: ImmutableArray(shopDaySalesV1Schema),
  charges: ImmutableArray(shopDayChargeV1Schema),
  tenders: ImmutableArray(shopDayTenderTotalV1Schema),
  refunds: ImmutableArray(shopDayRefundV1Schema),
  exceptions: ImmutableArray(shopDayExceptionV1Schema),
  disputes: ImmutableArray(shopDayDisputeV1Schema),
  unplacedCaptures: ImmutableArray(shopDayUnplacedCaptureV1Schema),
  cash: ReadonlyStrictObject({
    /**
     * The `nextFloat` of the close before. Before the first close: 0 on a
     * read, and the `openingFloat` of the first close command when it gives one.
     */
    openingFloat: wireMoneySchema,
    sales: wireMoneySchema,
    refunds: wireMoneySchema,
  }),
});
export type CommerceShopDaySummaryV1 = Static<
  typeof commerceShopDaySummaryV1Schema
>;

/** `GET …/food-service/shop-days/open`: the day that is open now. */
const commerceShopDayV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.shop-day.v1"),
  merchantId: text,
  summary: commerceShopDaySummaryV1Schema,
  /** The opening float, plus the cash sales, less the cash refunds. */
  expectedCashBeforePaidOut: signedMoneySchema,
  /** The newest close; null before the first close. */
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
  /** The opening float, plus the cash sales, less the cash refunds and the cash paid out. */
  expectedCash: signedMoneySchema,
  countedCash: wireMoneySchema,
  /** The counted cash less the expected cash: below zero when cash is short. */
  difference: signedMoneySchema,
  nextFloat: wireMoneySchema,
  /** The summary at the close, frozen. */
  summary: commerceShopDaySummaryV1Schema,
  closedAt: utcTimestampSchema,
});
export type CommerceShopDayCloseV1 = Static<
  typeof commerceShopDayCloseV1Schema
>;

/** The largest list of closes in one read. */
export const SHOP_DAY_CLOSE_LIST_LIMIT = 100;

/** `GET …/food-service/shop-days?from=&to=`: the closes of those dates, newest first. */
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

/**
 * Closes the day that is open at `requestedAt`. The engine computes the
 * window and the summary itself; the person gives the counted cash, the cash
 * paid from the drawer and the float for the next day. `openingFloat` is the
 * float that the drawer started with, only on the shop's first close: a later
 * day opens with the `nextFloat` of the close before.
 */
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
