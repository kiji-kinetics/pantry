import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import {
  COVERED_WINDOW,
  READ_WINDOW,
} from "@kiji-kinetics/operations/read-window";
import { Type } from "typebox";
import { openShopWindow } from "./shop-window";

const MINUTE_MS = 60_000;
/** The most orders of one answer: the slowest ones come first. */
const ORDERS = 40;

/** How long the orders of a window took, as Orders › Times shows it to staff. */
export const orderTimesRead = defineRead({
  id: "order_times.read",
  title: { en: "Order times", ja: "注文の所要時間" },
  description:
    "Read how long the orders of a time window took: from the order to the time that it was ready, and if it was later than promised. summary counts all orders of the window; orders lists the slowest first. It names no customer.",
  words: {
    en: "how long do orders take, waiting time, slow orders, late orders, preparation time, average minutes, were we late today, which drink takes the longest to make",
    ja: "注文にかかった時間、待ち時間、提供時間、遅れた注文、遅い注文、平均何分、今日は遅れましたか、作るのに一番時間がかかる",
  },
  role: "operator",
  readers: "page_roles",
  input: Type.Object(READ_WINDOW, { additionalProperties: false }),
  subject: () => ({ type: "order_times", id: null }),
  view: Type.Object({
    window: COVERED_WINDOW,
    summary: Type.Object({
      orders: Type.Integer(),
      /** Ready or finished, so its time is known. */
      completed: Type.Integer(),
      cancelled: Type.Integer(),
      late: Type.Integer(),
      averageMinutes: orNull(Type.Integer()),
    }),
    ...boundedList(
      "orders",
      Type.Object({
        orderId: RECORD_ID,
        code: writtenText("pantry", 40),
        channel: oneOf(["counter", "online", "marketplace", "agent"]),
        placedAt: ISO_TIME,
        promisedAt: orNull(ISO_TIME),
        stage: oneOf(["preparing", "ready", "finished", "cancelled"]),
        /** Until it was ready, or until now for one that still waits. */
        minutes: Type.Integer(),
        late: Type.Boolean(),
        ...boundedList(
          "lines",
          Type.Object({
            title: orNull(writtenText("member", 120)),
            quantity: Type.Integer(),
          }),
          10,
        ),
      }),
      ORDERS,
    ),
  }),
  run: async (context: ReadContext<Env>, input) => {
    const shop = await openShopWindow(context, input);
    if (shop.kind !== "open") return shop;
    const times = await shop.client.readOrderTimes(
      shop.merchantId,
      shop.window,
    );
    if (!times.ok) return { kind: "unavailable" };
    const orders = times.value.orders
      .map((order) => {
        const placed = Date.parse(order.placedAt);
        const settled =
          order.stageAt === null ? context.now : Date.parse(order.stageAt);
        return {
          orderId: order.orderId,
          code: order.code,
          channel: order.channel,
          placedAt: isoTime(placed),
          promisedAt:
            order.expectedBy === null
              ? null
              : isoTime(Date.parse(order.expectedBy)),
          stage: order.stage,
          minutes: Math.round((settled - placed) / MINUTE_MS),
          late:
            order.stage !== "cancelled" &&
            order.expectedBy !== null &&
            settled > Date.parse(order.expectedBy),
          lines: order.lines.map(({ title, quantity }) => ({
            title,
            quantity,
          })),
          more: false,
        };
      })
      .sort((left, right) => right.minutes - left.minutes);
    const completed = orders.filter(
      ({ stage }) => stage === "ready" || stage === "finished",
    );
    return {
      kind: "found",
      view: {
        window: shop.window,
        summary: {
          orders: orders.length,
          completed: completed.length,
          cancelled: orders.filter(({ stage }) => stage === "cancelled").length,
          late: orders.filter(({ late }) => late).length,
          averageMinutes:
            completed.length === 0
              ? null
              : Math.round(
                  completed.reduce((sum, { minutes }) => sum + minutes, 0) /
                    completed.length,
                ),
        },
        orders,
        more: times.value.truncated,
      },
    };
  },
});
