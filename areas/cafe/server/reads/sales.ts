import { ordersByChannel, type SalesBucket } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  orNull,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import {
  COVERED_WINDOW,
  READ_WINDOW,
} from "@kiji-kinetics/operations/read-window";
import { Type } from "typebox";
import { readShopSalesTimeline } from "../shop-sales-timeline";
import { openShopWindow } from "./shop-window";

/** Each half hour of 32 days, when a shop sells in each one. */
const HALF_HOURS = 32 * 48;

/** The sales of a window, as the Sales today and Busy hours cards show them. */
export const salesRead = defineRead({
  id: "sales.read",
  title: { en: "Sales", ja: "売上" },
  description:
    "Read the shop's sales of a time window, as staff see them on the Sales today and Busy hours cards of the Today page: how many orders the shop took and what they took, in total and for each half hour. ordersByChannel counts the orders at the counter, online, from a marketplace and placed by an agent, by the channel rule of the day close. An order counts at the time the buyer placed it, and a cancelled order is no sale. buckets lists each half hour with a sale by its start as a UTC instant, one line for each currency. " +
    "Give start and end as ISO 8601 timestamps with an offset, such as the start of the shop's day and now. The shop's day starts at midnight in timeZone, the time zone of the shop hours; the day close and the books count the same day. To compare a day with the same weekday of the week before, or to find the busy hours of the last weeks, one call can read the whole window. " +
    "The window is at most 32 days: truncated says when the window held more orders than the read counts. It names no buyer and no product.",
  sousChefNote: "payments_read lists the card payments.",
  words: {
    en: "sales today, how much did we sell, takings, turnover, revenue, busy hours, busiest time of the day, how many orders today, compare with last week, online or counter orders",
    ja: "今日の売上、売上はいくらですか、売上高、売り上げ、忙しい時間帯、混む時間、注文は何件、先週と比べて、曜日ごとの売上、店頭とオンラインの注文数",
  },
  role: "operator",
  readers: "every_member",
  outsideApps: "may_read",
  input: Type.Object(READ_WINDOW, { additionalProperties: false }),
  subject: () => ({ type: "sales", id: null }),
  view: Type.Object({
    window: COVERED_WINDOW,
    /** Null until a person saves the shop hours. */
    timeZone: orNull(writtenText("pantry", 64)),
    truncated: Type.Boolean(),
    summary: Type.Object({
      orders: Type.Integer(),
      ordersByChannel: Type.Object({
        counter: Type.Integer(),
        online: Type.Integer(),
        marketplace: Type.Integer(),
        agent: Type.Integer(),
      }),
      /** What the orders took, one total for each currency. */
      ...boundedList(
        "sales",
        Type.Object({ currency: CODE_WORD, amountMinor: Type.Integer() }),
        10,
      ),
    }),
    bucketMinutes: Type.Integer(),
    ...boundedList(
      "buckets",
      Type.Object({
        start: ISO_TIME,
        currency: CODE_WORD,
        orders: Type.Integer(),
        amountMinor: Type.Integer(),
      }),
      HALF_HOURS,
    ),
  }),
  run: async (context: ReadContext<Env>, input) => {
    const shop = await openShopWindow(context, input);
    if (shop.kind !== "open") return shop;
    const { window } = shop;
    const timeline = await readShopSalesTimeline({
      client: shop.client,
      merchantId: shop.merchantId,
      db: context.scope.database,
      organisationId: context.scope.organisationId,
      window,
    });
    if (!timeline.ok) return { kind: "unavailable" };
    const { timeZone, truncated, bucketMinutes, buckets } = timeline.value;
    return {
      kind: "found",
      view: {
        window,
        timeZone,
        truncated,
        summary: {
          orders: buckets.reduce((sum, { orders }) => sum + orders, 0),
          ordersByChannel: ordersByChannel(buckets),
          sales: totals(buckets),
          more: false,
        },
        bucketMinutes,
        buckets: buckets.map(({ start, currency, orders, amountMinor }) => ({
          start: isoTime(Date.parse(start)),
          currency,
          orders,
          amountMinor,
        })),
        more: false,
      },
    };
  },
});

function totals(buckets: readonly SalesBucket[]) {
  const byCurrency = new Map<string, number>();
  for (const { currency, amountMinor } of buckets)
    byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + amountMinor);
  return [...byCurrency].map(([currency, amountMinor]) => ({
    currency,
    amountMinor,
  }));
}
