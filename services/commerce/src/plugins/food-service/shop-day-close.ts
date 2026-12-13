// The close of a shop day (Plan 110 phase 2). A day runs from the close of
// the day before, or from the shop's midnight when that day had no close, to
// now. So a day with no close runs from midnight to midnight, a sale after a
// close goes into the next day, and no sale counts in two days. The close
// freezes the summary with the counted cash, the cash paid from the drawer
// and the float for the next day, in one row of `shop_day_close`.
import type {
  CloseShopDayCommand,
  CommerceMutationErrorV1,
  CommerceShopDayCloseV1,
  CommerceShopDayV1,
} from "@kiji-kinetics/commerce-client";
import {
  SHOP_DAY_CLOSE_LIST_LIMIT,
  parseCommerceShopDaySummaryV1,
  type CommerceShopDaySummaryV1,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-day";
import { parseJson } from "@kiji-kinetics/std";

import { sha256 } from "../../commerce-authority/checkout-shared.ts";
import type { CommerceDatabase } from "../../database.ts";
import { localDayStart } from "./menu-schedule.ts";
import { shopDaySummary } from "./shop-day.ts";
import { shopHoursOf } from "./shop-hours.ts";

type CloseRow = Readonly<{
  closeId: string;
  businessDate: string;
  windowStart: string;
  windowEnd: string;
  timeZone: string;
  openingFloatMinor: number;
  cashSalesMinor: number;
  cashRefundsMinor: number;
  cashPaidOutMinor: number;
  expectedCashMinor: number;
  countedCashMinor: number;
  differenceMinor: number;
  nextFloatMinor: number;
  currency: string;
  summaryJson: string;
  closedAt: string;
}>;

const COLUMNS = `close_id AS closeId, business_date AS businessDate,
  window_start AS windowStart, window_end AS windowEnd, time_zone AS timeZone,
  opening_float_minor AS openingFloatMinor, cash_sales_minor AS cashSalesMinor,
  cash_refunds_minor AS cashRefundsMinor,
  cash_paid_out_minor AS cashPaidOutMinor,
  expected_cash_minor AS expectedCashMinor,
  counted_cash_minor AS countedCashMinor, difference_minor AS differenceMinor,
  next_float_minor AS nextFloatMinor, currency, summary_json AS summaryJson,
  closed_at AS closedAt`;

/** The open day at an instant: its summary and the close before it. */
type OpenShopDay =
  | Readonly<{ kind: "shop_hours_not_set" }>
  | Readonly<{ kind: "currency_unknown" }>
  | Readonly<{
      kind: "open";
      summary: CommerceShopDaySummaryV1;
      newestClose: CommerceShopDayCloseV1 | undefined;
    }>;

/**
 * The day that is open at `now`. The time zone is the one of the shop hours.
 * The currency is the one of the close before, else of the shop's offers,
 * else `fallbackCurrency` (the money of a close command). The float is the
 * `nextFloat` of the close before, else `firstFloatMinor` (the float of the
 * first close command), else 0.
 */
function openShopDay(
  database: CommerceDatabase,
  merchantId: string,
  now: string,
  first: Readonly<{ currency?: string; floatMinor?: number }> = {},
): OpenShopDay {
  const timeZone = shopHoursOf(database, merchantId, now)?.timeZone;
  if (timeZone === undefined) return { kind: "shop_hours_not_set" };
  const newestClose = readNewestShopDayClose(database, merchantId);
  const currency =
    newestClose?.summary.currency ??
    offerCurrency(database, merchantId) ??
    first.currency;
  if (currency === undefined) return { kind: "currency_unknown" };
  const end = Date.parse(now);
  const midnight = localDayStart(end, timeZone);
  // The close of the day before (or of this day) starts the day; an older
  // close does not, so a day with no close starts at midnight.
  const closedAt =
    newestClose === undefined ? undefined : Date.parse(newestClose.closedAt);
  const start =
    closedAt !== undefined &&
    closedAt >= localDayStart(midnight - 1, timeZone) &&
    closedAt <= end
      ? closedAt
      : midnight;
  return {
    kind: "open",
    newestClose,
    summary: shopDaySummary(database, {
      merchantId,
      timeZone,
      window: { start, end },
      currency,
      openingFloatMinor:
        newestClose?.nextFloat.amountMinor ?? first.floatMinor ?? 0,
    }),
  };
}

/** `GET …/food-service/shop-days/open`. */
export function readShopDay(
  database: CommerceDatabase,
  merchantId: string,
  now: string,
): CommerceShopDayV1 | Exclude<OpenShopDay, { kind: "open" }> {
  const day = openShopDay(database, merchantId, now);
  if (day.kind !== "open") return day;
  const { summary } = day;
  return {
    schemaVersion: "commerce.shop-day.v1",
    merchantId,
    summary,
    expectedCashBeforePaidOut: {
      amountMinor:
        summary.cash.openingFloat.amountMinor +
        summary.cash.sales.amountMinor -
        summary.cash.refunds.amountMinor,
      currency: summary.currency,
    },
    newestCloseId: day.newestClose?.closeId ?? null,
  };
}

/**
 * Plans the close of the day that is open at the command's time. A repeat
 * of the idempotency key never reaches here: the ledger answers it.
 */
export function planShopDayClose(
  database: CommerceDatabase,
  command: CloseShopDayCommand,
):
  | Readonly<{ kind: "rejected"; error: CommerceMutationErrorV1 }>
  | Readonly<{ kind: "planned"; close: CommerceShopDayCloseV1 }> {
  const {
    merchantId,
    requestedAt,
    countedCash,
    cashPaidOut,
    nextFloat,
    openingFloat,
  } = command;
  const day = openShopDay(database, merchantId, requestedAt, {
    currency: countedCash.currency,
    floatMinor: openingFloat?.amountMinor,
  });
  if (day.kind === "shop_hours_not_set")
    return { kind: "rejected", error: { code: "shop_hours_not_set" } };
  if (day.kind === "currency_unknown")
    throw new Error("A close command always gives a currency");
  const { summary } = day;
  for (const [field, money] of [
    ["countedCash", countedCash],
    ["cashPaidOut", cashPaidOut],
    ["nextFloat", nextFloat],
    ...(openingFloat === undefined
      ? []
      : [["openingFloat", openingFloat] as const]),
  ] as const)
    if (money.currency !== summary.currency)
      return {
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: `${field}.currency`,
        },
      };
  const closed = readShopDayCloseIdOn(
    database,
    merchantId,
    summary.businessDate,
  );
  if (closed !== undefined)
    return {
      kind: "rejected",
      error: {
        code: "day_already_closed",
        businessDate: summary.businessDate,
        closeId: closed,
      },
    };
  // Only the first close gives the float; a later day opens with the float
  // that the close before left.
  if (openingFloat !== undefined && day.newestClose !== undefined)
    return {
      kind: "rejected",
      error: { code: "resource_relationship_invalid", field: "openingFloat" },
    };
  const money = (amountMinor: number) => ({
    amountMinor,
    currency: summary.currency,
  });
  const expectedCash =
    summary.cash.openingFloat.amountMinor +
    summary.cash.sales.amountMinor -
    summary.cash.refunds.amountMinor -
    cashPaidOut.amountMinor;
  return {
    kind: "planned",
    close: {
      schemaVersion: "commerce.shop-day-close.v1",
      merchantId,
      closeId: `shop_day_close_${sha256(`${merchantId}:${command.idempotencyKey}`).slice(0, 24)}`,
      businessDate: summary.businessDate,
      timeZone: summary.timeZone,
      window: summary.window,
      openingFloat: summary.cash.openingFloat,
      cashSales: summary.cash.sales,
      cashRefunds: summary.cash.refunds,
      cashPaidOut: money(cashPaidOut.amountMinor),
      expectedCash: money(expectedCash),
      countedCash: money(countedCash.amountMinor),
      difference: money(countedCash.amountMinor - expectedCash),
      nextFloat: money(nextFloat.amountMinor),
      summary,
      closedAt: summary.window.end,
    },
  };
}

export function writeShopDayClose(
  database: CommerceDatabase,
  close: CommerceShopDayCloseV1,
): void {
  database
    .prepare(
      `INSERT INTO shop_day_close (
         merchant_id, close_id, business_date, window_start, window_end,
         time_zone, opening_float_minor, cash_sales_minor, cash_refunds_minor,
         cash_paid_out_minor, expected_cash_minor, counted_cash_minor,
         difference_minor, next_float_minor, currency, summary_json, closed_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      close.merchantId,
      close.closeId,
      close.businessDate,
      close.window.start,
      close.window.end,
      close.timeZone,
      close.openingFloat.amountMinor,
      close.cashSales.amountMinor,
      close.cashRefunds.amountMinor,
      close.cashPaidOut.amountMinor,
      close.expectedCash.amountMinor,
      close.countedCash.amountMinor,
      close.difference.amountMinor,
      close.nextFloat.amountMinor,
      close.summary.currency,
      JSON.stringify(close.summary),
      close.closedAt,
    );
}

export function readShopDayClose(
  database: CommerceDatabase,
  merchantId: string,
  closeId: string,
): CommerceShopDayCloseV1 | undefined {
  const row = database
    .prepare(
      `SELECT ${COLUMNS} FROM shop_day_close
       WHERE merchant_id = ? AND close_id = ?`,
    )
    .get<CloseRow>(merchantId, closeId);
  return row === undefined ? undefined : closeOfRow(merchantId, row);
}

/** The closes of the local dates `from` to `to`, both included, newest first. */
export function listShopDayCloses(
  database: CommerceDatabase,
  merchantId: string,
  from: string,
  to: string,
): readonly CommerceShopDayCloseV1[] {
  return database
    .prepare(
      `SELECT ${COLUMNS} FROM shop_day_close
       WHERE merchant_id = ? AND business_date >= ? AND business_date <= ?
       ORDER BY business_date DESC LIMIT ?`,
    )
    .all<CloseRow>(merchantId, from, to, SHOP_DAY_CLOSE_LIST_LIMIT)
    .map((row) => closeOfRow(merchantId, row));
}

function readNewestShopDayClose(
  database: CommerceDatabase,
  merchantId: string,
): CommerceShopDayCloseV1 | undefined {
  const row = database
    .prepare(
      `SELECT ${COLUMNS} FROM shop_day_close
       WHERE merchant_id = ? ORDER BY closed_at DESC LIMIT 1`,
    )
    .get<CloseRow>(merchantId);
  return row === undefined ? undefined : closeOfRow(merchantId, row);
}

function readShopDayCloseIdOn(
  database: CommerceDatabase,
  merchantId: string,
  businessDate: string,
): string | undefined {
  return database
    .prepare(
      `SELECT close_id AS closeId FROM shop_day_close
       WHERE merchant_id = ? AND business_date = ?`,
    )
    .get<Readonly<{ closeId: string }>>(merchantId, businessDate)?.closeId;
}

/** The currency of the shop's prices: every offer of a merchant has one. */
function offerCurrency(
  database: CommerceDatabase,
  merchantId: string,
): string | undefined {
  return database
    .prepare(
      `SELECT currency FROM offer WHERE merchant_id = ?
       ORDER BY resource_id LIMIT 1`,
    )
    .get<Readonly<{ currency: string }>>(merchantId)?.currency;
}

function closeOfRow(merchantId: string, row: CloseRow): CommerceShopDayCloseV1 {
  const summary = parseCommerceShopDaySummaryV1(parseJson(row.summaryJson));
  // Only writeShopDayClose writes the row, from a summary of this shape.
  if (!summary.ok)
    throw new Error(`Shop day close ${row.closeId} is not valid`);
  const money = (amountMinor: number) => ({
    amountMinor,
    currency: row.currency,
  });
  return {
    schemaVersion: "commerce.shop-day-close.v1",
    merchantId,
    closeId: row.closeId,
    businessDate: row.businessDate,
    timeZone: row.timeZone,
    window: { start: row.windowStart, end: row.windowEnd },
    openingFloat: money(row.openingFloatMinor),
    cashSales: money(row.cashSalesMinor),
    cashRefunds: money(row.cashRefundsMinor),
    cashPaidOut: money(row.cashPaidOutMinor),
    expectedCash: money(row.expectedCashMinor),
    countedCash: money(row.countedCashMinor),
    difference: money(row.differenceMinor),
    nextFloat: money(row.nextFloatMinor),
    summary: summary.value,
    closedAt: row.closedAt,
  };
}
