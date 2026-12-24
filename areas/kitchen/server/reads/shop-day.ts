import type { Env } from "@kiji-kinetics/kernel/env";
import {
  CODE_WORD,
  defineRead,
  ISO_DAY,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import type { ShopDayView } from "@kiji-kinetics/kitchen-control-api";
import { Type } from "typebox";
import { readShopDayView } from "../bakes/shop-day";

/** The most lines of one list of the day. */
const LINES = 200;

const MONEY = Type.Object({
  amountMinor: Type.Integer(),
  currency: CODE_WORD,
});
const CHANNEL = oneOf(["counter", "online", "marketplace", "agent"]);
const WINDOW = Type.Object({ start: ISO_TIME, end: ISO_TIME });
/** `card`, `konbini`, `felica`, and so on; null when it is not known. */
const METHOD = { provider: orNull(CODE_WORD), method: orNull(CODE_WORD) };
const TENDER = {
  tender: oneOf(["cash", "bank_transfer", "stored_value", "provider"]),
  ...METHOD,
};
const lines = <Line extends Parameters<typeof Type.Object>[0]>(line: Line) =>
  Type.Array(Type.Object(line), { maxItems: LINES });

const SUMMARY = Type.Object({
  businessDate: ISO_DAY,
  timeZone: writtenText("pantry", 64),
  window: WINDOW,
  currency: CODE_WORD,
  orderCount: Type.Integer(),
  sales: lines({
    channel: CHANNEL,
    ratePercent: Type.Integer(),
    export: Type.Boolean(),
    amount: MONEY,
    tax: MONEY,
  }),
  charges: lines({
    kind: CODE_WORD,
    channel: CHANNEL,
    export: Type.Boolean(),
    amount: MONEY,
    tax: MONEY,
  }),
  tenders: lines({ ...TENDER, amount: MONEY }),
  refunds: lines({
    ...TENDER,
    channel: CHANNEL,
    /** Null when the order has lines at several rates. */
    ratePercent: orNull(Type.Integer()),
    amount: MONEY,
    tax: MONEY,
  }),
  exceptions: lines({ code: CODE_WORD, orderId: RECORD_ID, amount: MONEY }),
  disputes: lines({
    disputeId: RECORD_ID,
    orderId: RECORD_ID,
    change: oneOf(["opened", "won", "lost"]),
    ...METHOD,
    amount: MONEY,
  }),
  unplacedCaptures: lines({
    paymentAttemptId: RECORD_ID,
    change: oneOf(["opened", "refunded", "placed_by_hand"]),
    provider: orNull(CODE_WORD),
    amount: MONEY,
  }),
  /** True when a list of the day has more than 200 lines. */
  more: Type.Boolean(),
  cash: Type.Object({ openingFloat: MONEY, sales: MONEY, refunds: MONEY }),
});

/** The day of the shop, as the Close the day sheet shows it (KIT-05). */
export const shopDayRead = defineRead({
  id: "shop_day.read",
  title: { en: "The shop's day", ja: "本日の営業" },
  description:
    "Read the shop's day, as the Close the day sheet shows it. state open: the day that is open now. summary has businessDate, the window, sales by channel and tax rate (amount and tax with tax included; export true is a sale shipped out of Japan, free of consumption tax), charges (shipping, duty, the foreign tax of an export, …), refunds, tenders (each way of payment), cash (openingFloat, sales and refunds in cash), exceptions (the orders that wait for a payment or a refund), disputes (chargebacks that opened, were won or were lost) and unplacedCaptures (payments with no order that opened, were refunded or became an order by hand). expectedBeforePaidOutMinor is the cash that the drawer should hold before the cash paid from it. firstClose true means the shop never closed a day: the person gives the float that the drawer started with. " +
    "state closed: the shop closed today already; close has the counted cash, the expected cash and the difference (below zero: short). state shop_hours_not_set: the shop needs its hours on the Hours & roster page first. state not_connected: the shop has no commerce connection. state nothing_sold_yet: the shop has no currency, because it sells nothing yet. " +
    "Each amount is in the minor unit of the currency.",
  sousChefNote: "To close the day, use shop_day_close_propose.",
  words: {
    en: "close the day, cash in the drawer, till count, cash up, end of day report, Z report, how much cash should there be, refunds today, tax on today's sales, did we close yesterday, float",
    ja: "レジ締め、日締め、現金はいくらあるはずですか、レジの現金、本日の売上報告、今日の返金、消費税ごとの売上、釣り銭、閉店作業、現金過不足",
  },
  role: "operator",
  readers: "every_member",
  outsideApps: "may_read",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "shop_day", id: null }),
  view: Type.Union([
    Type.Object({
      state: Type.Literal("open"),
      summary: SUMMARY,
      expectedBeforePaidOutMinor: Type.Integer(),
      firstClose: Type.Boolean(),
    }),
    Type.Object({
      state: Type.Literal("closed"),
      close: Type.Object({
        closeId: RECORD_ID,
        businessDate: ISO_DAY,
        openingFloat: MONEY,
        cashSales: MONEY,
        cashRefunds: MONEY,
        cashPaidOut: MONEY,
        expectedCash: MONEY,
        countedCash: MONEY,
        difference: MONEY,
        nextFloat: MONEY,
        closedAt: ISO_TIME,
        summary: SUMMARY,
      }),
    }),
    Type.Object({
      state: oneOf(["shop_hours_not_set", "not_connected", "nothing_sold_yet"]),
    }),
  ]),
  run: async ({ env, scope, member }: ReadContext<Env>) => {
    const read = await readShopDayView({ env, scope, actor: member.userId });
    if (!read.ok)
      return read.error.code === "shop_currency_unknown"
        ? { kind: "found", view: { state: "nothing_sold_yet" as const } }
        : { kind: "unavailable" };
    const day = read.value;
    switch (day.state) {
      case "open":
        return {
          kind: "found",
          view: {
            state: day.state,
            summary: summaryOf(day.summary),
            expectedBeforePaidOutMinor: day.expectedBeforePaidOutMinor,
            firstClose: day.firstClose,
          },
        };
      case "closed": {
        const { close } = day;
        return {
          kind: "found",
          view: {
            state: day.state,
            close: {
              closeId: close.closeId,
              businessDate: close.businessDate,
              openingFloat: close.openingFloat,
              cashSales: close.cashSales,
              cashRefunds: close.cashRefunds,
              cashPaidOut: close.cashPaidOut,
              expectedCash: close.expectedCash,
              countedCash: close.countedCash,
              difference: close.difference,
              nextFloat: close.nextFloat,
              closedAt: isoTime(Date.parse(close.closedAt)),
              summary: summaryOf(close.summary),
            },
          },
        };
      }
      default:
        return { kind: "found", view: { state: day.state } };
    }
  },
});

/** The day without the names of its wire record. */
function summaryOf({
  schemaVersion: _schemaVersion,
  window,
  ...summary
}: Extract<ShopDayView, { state: "open" }>["summary"]) {
  return {
    ...summary,
    window: {
      start: isoTime(Date.parse(window.start)),
      end: isoTime(Date.parse(window.end)),
    },
    sales: [...summary.sales],
    charges: [...summary.charges],
    tenders: [...summary.tenders],
    refunds: [...summary.refunds],
    exceptions: [...summary.exceptions],
    disputes: [...summary.disputes],
    unplacedCaptures: [...summary.unplacedCaptures],
    more: false,
  };
}
