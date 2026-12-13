// The summary of one shop day (Plan 110 phase 2): the sales of each channel
// and tax rate, the charges, the tenders, the refunds, the cash, the
// disputes and the captures with no order of the window, and the records
// that the day cannot post by itself. A sale belongs to the day of its
// capture. An order counts when every captured payment of it falls in the
// window; any other order is an exception and adds nothing. An order that
// ships out of Japan is an export sale (輸出免税). Every sum is an integer in
// minor units. The read writes nothing.
import {
  orderChannelOf,
  type CommerceOrderChannel,
} from "@kiji-kinetics/commerce-contracts/records/order-channel";
import {
  shopDayRatePercent,
  type CommerceShopDayChargeV1,
  type CommerceShopDayDisputeV1,
  type CommerceShopDayExceptionCode,
  type CommerceShopDayExceptionV1,
  type CommerceShopDayRatePercent,
  type CommerceShopDayRefundV1,
  type CommerceShopDaySalesV1,
  type CommerceShopDaySummaryV1,
  type CommerceShopDayTender,
  type CommerceShopDayTenderTotalV1,
  type CommerceShopDayUnplacedCaptureV1,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-day";
import { lineTaxRateBasisPoints } from "@kiji-kinetics/commerce-contracts/percentage-tax";
import {
  orderOriginCheckoutId,
  type CommerceOrderV1,
  type CommercePaymentV1,
} from "@kiji-kinetics/commerce-client";
import type {
  CheckoutPaymentAttempt,
  RefundAttempt,
} from "@kiji-kinetics/commerce-contracts";

import type { CommerceDatabase } from "../../database.ts";
import {
  listPaymentsCapturedIn,
  listRefundedPaymentsWithoutCaptureTime,
  readHistoryRecords,
} from "../../commerce-persistence.ts";
import {
  listCapturedPaymentAttemptsForCheckout,
  readCheckout,
  readCheckoutPaymentAttempt,
} from "../../checkout-persistence.ts";
import {
  isManualCashRefund,
  listManualCashRefundsIn,
  readManualTender,
} from "../../payments/manual-tender.ts";
import {
  listPaymentDisputesChangedIn,
  listRefundAttemptsSucceededIn,
  readRefundAttempt,
} from "../../payments/payment-records.ts";
import { listUnplacedCapturesChangedIn } from "../../payments/unplaced-captures.ts";
import { refundAttemptMoney, safeMoneySum } from "../../payments/position.ts";
import { holdsTimestamp, type InstantWindow } from "../../instant-window.ts";
import { storedValueRedemption } from "../stored-value/index.ts";
import { localDate } from "./menu-schedule.ts";

export type ShopDaySummaryInput = Readonly<{
  merchantId: string;
  timeZone: string;
  window: InstantWindow;
  currency: string;
  openingFloatMinor: number;
}>;

type TenderKey = Readonly<{
  tender: CommerceShopDayTender;
  provider: string | null;
  method: string | null;
}>;

type SalesKey = Readonly<{
  channel: CommerceOrderChannel;
  ratePercent: CommerceShopDayRatePercent;
  export: boolean;
}>;

type ChargeKey = Readonly<{
  kind: CommerceShopDayChargeV1["kind"];
  channel: CommerceOrderChannel;
  export: boolean;
}>;

type RefundKey = TenderKey &
  Readonly<{
    channel: CommerceOrderChannel;
    ratePercent: CommerceShopDayRatePercent | null;
  }>;

/** Sums of money under a key, kept in the order of the first key. */
class Totals<Key extends object> {
  readonly #rows = new Map<string, { key: Key; amount: number; tax: number }>();

  add(key: Key, amount: number, tax = 0): void {
    const id = JSON.stringify(key);
    const row = this.#rows.get(id) ?? { key, amount: 0, tax: 0 };
    row.amount = safeMoneySum(row.amount, amount);
    row.tax = safeMoneySum(row.tax, tax);
    this.#rows.set(id, row);
  }

  /** The rows sorted by their key, so that the same day gives the same summary. */
  rows(): readonly Readonly<{ key: Key; amount: number; tax: number }>[] {
    return [...this.#rows.entries()]
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([, row]) => row);
  }
}

/** The order's part of the day, or the exception that keeps it out. */
type OrderDay =
  | Readonly<{
      kind: "counted";
      sales: readonly Readonly<{
        key: SalesKey;
        amount: number;
        tax: number;
      }>[];
      charges: readonly Readonly<{
        key: ChargeKey;
        amount: number;
        tax: number;
      }>[];
      tenders: readonly Readonly<{ key: TenderKey; amount: number }>[];
    }>
  | Readonly<{ kind: "exception"; code: CommerceShopDayExceptionCode }>;

export function shopDaySummary(
  database: CommerceDatabase,
  input: ShopDaySummaryInput,
): CommerceShopDaySummaryV1 {
  const { merchantId, window, currency } = input;
  const sales = new Totals<SalesKey>();
  const charges = new Totals<ChargeKey>();
  const tenders = new Totals<TenderKey>();
  const refunds = new Totals<RefundKey>();
  const exceptions: CommerceShopDayExceptionV1[] = [];
  const money = (amountMinor: number) => ({ amountMinor, currency });
  const except = (
    code: CommerceShopDayExceptionCode,
    orderId: string,
    amountMinor: number,
  ) => exceptions.push({ code, orderId, amount: money(amountMinor) });

  let orderCount = 0;
  for (const [orderId, inWindow] of paymentsOfTheDay(
    database,
    merchantId,
    window,
  )) {
    const order = readOrder(database, merchantId, orderId);
    const inWindowMinor = inWindow.reduce(
      (sum, payment) => safeMoneySum(sum, payment.amount.amountMinor),
      0,
    );
    const day = orderDay(database, merchantId, order, window, currency);
    if (day.kind === "exception") {
      except(day.code, orderId, inWindowMinor);
      continue;
    }
    orderCount += 1;
    for (const row of day.sales) sales.add(row.key, row.amount, row.tax);
    for (const row of day.charges) charges.add(row.key, row.amount, row.tax);
    for (const row of day.tenders) tenders.add(row.key, row.amount);
  }

  const undatedPayments = new Set<string>();
  for (const refund of refundsOfTheDay(database, merchantId, window)) {
    const order = readOrder(database, merchantId, refund.orderId);
    const payment = readPayment(database, merchantId, refund.paymentId);
    if (
      refund.currency !== currency ||
      order.totals.total.currency !== currency
    ) {
      except("currency_mismatch", refund.orderId, refund.amountMinor);
      continue;
    }
    // A payment refunded before the refund kept its capture time, with no
    // cash tender to date it, shows up on the day of its refund.
    if (
      captureTime(database, merchantId, payment) === undefined &&
      !undatedPayments.has(payment.id)
    ) {
      undatedPayments.add(payment.id);
      except("capture_time_unknown", order.id, payment.amount.amountMinor);
    }
    const tender = refund.cash
      ? CASH
      : paymentTender(database, merchantId, order, payment);
    if (tender === undefined) {
      except("payment_kind_unknown", refund.orderId, refund.amountMinor);
      continue;
    }
    const ratePercent = orderRatePercent(order);
    if (ratePercent === null)
      except("refund_rate_unknown", refund.orderId, refund.amountMinor);
    refunds.add(
      {
        ...tender,
        channel: orderChannelOf(order.origin.kind),
        ratePercent,
      },
      refund.amountMinor,
      refundTax(order, refund, ratePercent),
    );
  }

  const tenderRows: CommerceShopDayTenderTotalV1[] = tenders
    .rows()
    .map((row) => ({ ...row.key, amount: money(row.amount) }));
  const refundRows: CommerceShopDayRefundV1[] = refunds.rows().map((row) => ({
    ...row.key,
    amount: money(row.amount),
    tax: money(row.tax),
  }));
  const cashOf = (
    rows: readonly { tender: string; amount: { amountMinor: number } }[],
  ) =>
    rows
      .filter((row) => row.tender === "cash")
      .reduce((sum, row) => safeMoneySum(sum, row.amount.amountMinor), 0);
  return {
    schemaVersion: "commerce.shop-day-summary.v1",
    businessDate: localDate(window.end, input.timeZone),
    timeZone: input.timeZone,
    window: {
      start: new Date(window.start).toISOString(),
      end: new Date(window.end).toISOString(),
    },
    currency,
    orderCount,
    sales: sales.rows().map((row): CommerceShopDaySalesV1 => ({
      ...row.key,
      amount: money(row.amount),
      tax: money(row.tax),
    })),
    charges: charges.rows().map((row): CommerceShopDayChargeV1 => ({
      ...row.key,
      amount: money(row.amount),
      tax: money(row.tax),
    })),
    tenders: tenderRows,
    refunds: refundRows,
    exceptions: exceptions.sort(compareExceptions),
    disputes: disputesOfTheDay(database, merchantId, window),
    unplacedCaptures: unplacedCapturesOfTheDay(database, merchantId, window),
    cash: {
      openingFloat: money(input.openingFloatMinor),
      sales: money(cashOf(tenderRows)),
      refunds: money(cashOf(refundRows)),
    },
  };
}

/**
 * The orders with a payment captured in the window, each with those
 * payments. A payment refunded before Plan 110 phase 2 has no capture time;
 * the time that staff recorded its cash or bank transfer stands in.
 */
function paymentsOfTheDay(
  database: CommerceDatabase,
  merchantId: string,
  window: InstantWindow,
): ReadonlyMap<string, readonly CommercePaymentV1[]> {
  const byOrder = new Map<string, CommercePaymentV1[]>();
  const add = (payment: CommercePaymentV1) => {
    const payments = byOrder.get(payment.orderId) ?? [];
    payments.push(payment);
    byOrder.set(payment.orderId, payments);
  };
  for (const payment of listPaymentsCapturedIn(database, merchantId, window))
    add(payment);
  for (const payment of listRefundedPaymentsWithoutCaptureTime(
    database,
    merchantId,
  )) {
    const recordedAt = readManualTender(
      database,
      merchantId,
      payment.id,
    )?.recordedAt;
    if (recordedAt !== undefined && holdsTimestamp(window, recordedAt))
      add(payment);
  }
  return new Map(
    [...byOrder].sort(([left], [right]) => compareText(left, right)),
  );
}

function orderDay(
  database: CommerceDatabase,
  merchantId: string,
  order: CommerceOrderV1,
  window: InstantWindow,
  currency: string,
): OrderDay {
  const captured = readHistoryRecords(database, merchantId, "payments", {
    column: "order_id",
    value: order.id,
  }).filter(isCaptured);
  const times = captured.map((payment) =>
    captureTime(database, merchantId, payment),
  );
  if (times.some((time) => time === undefined))
    return { kind: "exception", code: "capture_time_unknown" };
  if (times.some((time) => !holdsTimestamp(window, time!)))
    return { kind: "exception", code: "order_paid_across_days" };
  if (
    order.totals.total.currency !== currency ||
    captured.some((payment) => payment.amount.currency !== currency)
  )
    return { kind: "exception", code: "currency_mismatch" };
  const tenders: { key: TenderKey; amount: number }[] = [];
  for (const payment of captured) {
    const key = paymentTender(database, merchantId, order, payment);
    if (key === undefined)
      return { kind: "exception", code: "payment_kind_unknown" };
    tenders.push({ key, amount: payment.amount.amountMinor });
  }
  const channel = orderChannelOf(order.origin.kind);
  const taxIncluded = order.totals.taxIncluded === true;
  // An export line has no consumption tax: its tax is the foreign tax, which
  // the order gives back apart as `foreign_tax`.
  const exported = shipsAbroad(database, merchantId, order);
  const sales: { key: SalesKey; amount: number; tax: number }[] = [];
  let total = 0;
  let lineTax = 0;
  for (const line of order.lineItems) {
    const tax = line.tax.amountMinor;
    const lineTotal = line.lineTotal.amountMinor;
    const ratePercent = exported ? 0 : lineRatePercent(line, taxIncluded);
    if (ratePercent === null)
      return { kind: "exception", code: "rate_unknown" };
    const amount = exported
      ? taxIncluded
        ? lineTotal - tax
        : lineTotal
      : taxIncluded
        ? lineTotal
        : safeMoneySum(lineTotal, tax);
    sales.push({
      key: { channel, ratePercent, export: exported },
      amount,
      tax: exported ? 0 : tax,
    });
    total = safeMoneySum(total, amount);
    lineTax = safeMoneySum(lineTax, tax);
  }
  const charges: { key: ChargeKey; amount: number; tax: number }[] = [];
  const { totals } = order;
  // The totals give no tax of each charge. Only shipping is taxed, so the
  // order's tax beyond its lines is the tax of its shipping.
  const shipping = totals.shipping.amountMinor;
  const shippingTax =
    shipping > 0 ? Math.max(0, totals.tax.amountMinor - lineTax) : 0;
  const shippingCharge = exported
    ? [taxIncluded ? shipping - shippingTax : shipping, 0]
    : [
        taxIncluded ? shipping : safeMoneySum(shipping, shippingTax),
        shippingTax,
      ];
  for (const [kind, amountMinor, tax] of [
    ["shipping", ...shippingCharge],
    ["foreign_tax", exported ? totals.tax.amountMinor : 0, 0],
    ["duty", totals.duty.amountMinor, 0],
    ["service_fee", totals.serviceFee.amountMinor, 0],
    ["tip", totals.tip.amountMinor, 0],
    ["rounding", totals.rounding.amountMinor, 0],
  ] as const) {
    if (amountMinor === 0) continue;
    charges.push({
      key: { kind, channel, export: exported },
      amount: amountMinor,
      tax,
    });
    total = safeMoneySum(total, amountMinor);
  }
  if (total !== totals.total.amountMinor)
    return { kind: "exception", code: "order_totals_unmatched" };
  return { kind: "counted", sales, charges, tenders };
}

/**
 * Whether the order ships out of Japan: the shipping quote of its checkout
 * (the `japan_export` plugin) has a destination that is not `JP`.
 */
function shipsAbroad(
  database: CommerceDatabase,
  merchantId: string,
  order: CommerceOrderV1,
): boolean {
  const checkoutId = orderOriginCheckoutId(order.origin);
  if (checkoutId === undefined) return false;
  const lifecycle = readCheckout(database, merchantId, checkoutId)?.lifecycle;
  if (lifecycle === undefined || !("quote" in lifecycle)) return false;
  const { fulfillment } = lifecycle.quote;
  return (
    fulfillment.kind === "shipping" &&
    fulfillment.quote.address.destinationCountry !== "JP"
  );
}

function lineRatePercent(
  line: CommerceOrderV1["lineItems"][number],
  taxIncluded: boolean,
): CommerceShopDayRatePercent | null {
  return shopDayRatePercent(
    lineTaxRateBasisPoints(
      {
        lineTotalMinor: line.lineTotal.amountMinor,
        taxMinor: line.tax.amountMinor,
      },
      taxIncluded,
      null,
    ),
  );
}

/** The one rate of an order's lines; null when they have several or one is unknown. */
function orderRatePercent(
  order: CommerceOrderV1,
): CommerceShopDayRatePercent | null {
  const taxIncluded = order.totals.taxIncluded === true;
  const rates = new Set(
    order.lineItems.map((line) => lineRatePercent(line, taxIncluded)),
  );
  const [only] = rates;
  return rates.size === 1 && only !== undefined ? only : null;
}

const CASH: TenderKey = { tender: "cash", provider: null, method: null };

/**
 * How a payment came in: the cash or bank transfer that staff recorded, a
 * gift card or store credit, or the provider of the captured payment
 * attempt of the order's checkout. A Square Point of Sale handoff is the
 * provider `square_pos`. Undefined when none of them holds.
 */
function paymentTender(
  database: CommerceDatabase,
  merchantId: string,
  order: CommerceOrderV1,
  payment: CommercePaymentV1,
): TenderKey | undefined {
  const manual = readManualTender(database, merchantId, payment.id);
  if (manual !== undefined)
    return { tender: manual.method, provider: null, method: null };
  if (storedValueRedemption(database, merchantId, payment.id) !== undefined)
    return { tender: "stored_value", provider: null, method: null };
  if (order.origin.kind !== "online" && order.origin.kind !== "point_of_sale")
    return undefined;
  const attempts = listCapturedPaymentAttemptsForCheckout(
    database,
    merchantId,
    order.origin.checkoutId,
  );
  const attempt =
    attempts.find(
      (candidate) =>
        candidate.binding.amount.amountMinor === payment.amount.amountMinor,
    ) ?? attempts[0];
  if (attempt === undefined || attempt.lifecycle.state !== "captured")
    return undefined;
  return {
    tender: "provider",
    provider: attemptProvider(attempt),
    method:
      attempt.lifecycle.paymentMethod ??
      attempt.binding.method ??
      payment.method ??
      null,
  };
}

/** The provider of an attempt's binding: `square_pos` for a Square Point of Sale handoff. */
function attemptProvider(attempt: CheckoutPaymentAttempt): string {
  const binding = attempt.binding.paymentBinding;
  return "transport" in binding && binding.transport === "client_app_handoff"
    ? "square_pos"
    : binding.provider;
}

/**
 * A row for each dispute that opened in the window and one for each that
 * was won or lost in it, with the tender of the disputed payment.
 */
function disputesOfTheDay(
  database: CommerceDatabase,
  merchantId: string,
  window: InstantWindow,
): readonly CommerceShopDayDisputeV1[] {
  const rows: CommerceShopDayDisputeV1[] = [];
  for (const { dispute, openedAt, resolvedAt } of listPaymentDisputesChangedIn(
    database,
    merchantId,
    window,
  )) {
    const order = readOrder(database, merchantId, dispute.orderId);
    const payment = readPayment(database, merchantId, dispute.paymentId);
    const tender = paymentTender(database, merchantId, order, payment);
    const row = (change: CommerceShopDayDisputeV1["change"]) => ({
      disputeId: dispute.disputeId,
      orderId: dispute.orderId,
      change,
      provider: tender?.provider ?? null,
      method: tender?.method ?? null,
      amount: dispute.amount,
    });
    if (holdsTimestamp(window, openedAt)) rows.push(row("opened"));
    const { state } = dispute.lifecycle;
    if (
      (state === "won" || state === "lost") &&
      resolvedAt !== null &&
      holdsTimestamp(window, resolvedAt)
    )
      rows.push(row(state));
  }
  return rows;
}

/**
 * A row for each capture with no order that opened in the window and one
 * for each that staff resolved in it, with the provider of its attempt.
 */
function unplacedCapturesOfTheDay(
  database: CommerceDatabase,
  merchantId: string,
  window: InstantWindow,
): readonly CommerceShopDayUnplacedCaptureV1[] {
  const rows: CommerceShopDayUnplacedCaptureV1[] = [];
  for (const capture of listUnplacedCapturesChangedIn(
    database,
    merchantId,
    window,
  )) {
    const attempt = readCheckoutPaymentAttempt(
      database,
      merchantId,
      capture.paymentAttemptId,
    );
    const row = (change: CommerceShopDayUnplacedCaptureV1["change"]) => ({
      paymentAttemptId: capture.paymentAttemptId,
      change,
      provider: attempt === undefined ? null : attemptProvider(attempt),
      amount: capture.amount,
    });
    if (holdsTimestamp(window, capture.openedAt)) rows.push(row("opened"));
    const { lifecycle } = capture;
    if (
      lifecycle.state === "resolved" &&
      holdsTimestamp(window, lifecycle.resolvedAt)
    )
      rows.push(row(lifecycle.resolution));
  }
  return rows;
}

function isCaptured(payment: CommercePaymentV1): boolean {
  return (
    payment.lifecycle.state === "captured" ||
    payment.lifecycle.state === "partially_refunded" ||
    payment.lifecycle.state === "refunded"
  );
}

/**
 * When the money of a payment arrived: its capture, which a refunded payment
 * keeps since Plan 110 phase 2, or else the time that staff recorded its
 * cash or bank transfer.
 */
function captureTime(
  database: CommerceDatabase,
  merchantId: string,
  payment: CommercePaymentV1,
): string | undefined {
  const { lifecycle } = payment;
  if (
    (lifecycle.state === "captured" ||
      lifecycle.state === "partially_refunded" ||
      lifecycle.state === "refunded") &&
    lifecycle.capturedAt !== undefined
  )
    return lifecycle.capturedAt;
  return readManualTender(database, merchantId, payment.id)?.recordedAt;
}

type DayRefund = Readonly<{
  orderId: string;
  paymentId: string;
  amountMinor: number;
  currency: string;
  /** Staff handed cash back, whatever the payment was. */
  cash: boolean;
  /** The lines and the tax that went back; null for a cash refund alone. */
  allocation: RefundAttempt["allocation"] | null;
}>;

/**
 * The tax that a refund gives back, so that it takes back the tax of its
 * receipt (積上げ): the tax of each line that goes back whole, the part of the
 * tax of a line that goes back in part (rounded down), and the tax that the
 * refund names apart, for a price with the tax added. A refund with no
 * allocation takes the tax in its amount at the rate of its order, rounded
 * down; one with no rate takes none.
 */
function refundTax(
  order: CommerceOrderV1,
  refund: DayRefund,
  ratePercent: CommerceShopDayRatePercent | null,
): number {
  if (refund.allocation === null)
    return ratePercent === null
      ? 0
      : Math.floor((refund.amountMinor * ratePercent) / (100 + ratePercent));
  const taxIncluded = order.totals.taxIncluded === true;
  let tax = 0;
  for (const part of refund.allocation.lineAllocations) {
    const line = order.lineItems.find((each) => each.id === part.orderLineId);
    if (!taxIncluded || line === undefined) continue;
    const total = line.lineTotal.amountMinor;
    const back = part.amount.amountMinor;
    tax = safeMoneySum(
      tax,
      back >= total
        ? line.tax.amountMinor
        : Math.floor((line.tax.amountMinor * back) / total),
    );
  }
  for (const part of refund.allocation.taxAllocations)
    tax = safeMoneySum(tax, part.amount.amountMinor);
  return tax;
}

/**
 * The money that went back in the window: each succeeded refund attempt,
 * and each manual cash refund that has no succeeded attempt. A manual cash
 * refund is also a refund attempt, so it counts one time, as cash.
 */
function refundsOfTheDay(
  database: CommerceDatabase,
  merchantId: string,
  window: InstantWindow,
): readonly DayRefund[] {
  const refunds: DayRefund[] = [];
  const counted = new Set<string>();
  for (const attempt of listRefundAttemptsSucceededIn(
    database,
    merchantId,
    window,
  )) {
    counted.add(attempt.refundAttemptId);
    refunds.push(refundOfAttempt(database, merchantId, attempt));
  }
  for (const cash of listManualCashRefundsIn(database, merchantId, window)) {
    if (counted.has(cash.refundAttemptId)) continue;
    if (
      readRefundAttempt(database, merchantId, cash.refundAttemptId)?.attempt
        .lifecycle.state === "succeeded"
    )
      continue;
    refunds.push({
      orderId: cash.orderId,
      paymentId: cash.paymentId,
      amountMinor: cash.amountMinor,
      currency: cash.currency,
      cash: true,
      allocation: null,
    });
  }
  return refunds;
}

function refundOfAttempt(
  database: CommerceDatabase,
  merchantId: string,
  attempt: RefundAttempt,
): DayRefund {
  const money = refundAttemptMoney(attempt);
  return {
    orderId: attempt.orderId,
    paymentId: attempt.paymentId,
    amountMinor: money.amountMinor,
    currency: money.currency,
    cash: isManualCashRefund(database, merchantId, attempt.refundAttemptId),
    allocation: attempt.allocation,
  };
}

// A payment, a refund attempt and a cash refund each name a live order and
// payment: the foreign keys keep them, and the archive moves them together.
function readOrder(
  database: CommerceDatabase,
  merchantId: string,
  orderId: string,
): CommerceOrderV1 {
  const [order] = readHistoryRecords(database, merchantId, "orders", {
    column: "resource_id",
    value: orderId,
  });
  if (order === undefined) throw new Error(`Order ${orderId} is missing`);
  return order;
}

function readPayment(
  database: CommerceDatabase,
  merchantId: string,
  paymentId: string,
): CommercePaymentV1 {
  const [payment] = readHistoryRecords(database, merchantId, "payments", {
    column: "resource_id",
    value: paymentId,
  });
  if (payment === undefined) throw new Error(`Payment ${paymentId} is missing`);
  return payment;
}

function compareExceptions(
  left: CommerceShopDayExceptionV1,
  right: CommerceShopDayExceptionV1,
): number {
  return (
    compareText(left.orderId, right.orderId) ||
    compareText(left.code, right.code) ||
    left.amount.amountMinor - right.amount.amountMinor
  );
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
