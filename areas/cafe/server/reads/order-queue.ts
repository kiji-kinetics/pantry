import { presentOrderQueueEntry } from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { orderGiftMark } from "@kiji-kinetics/area-commerce-contract/server/order-gift";
import { textLimit } from "@kiji-kinetics/contract-schema";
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
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { heardKey } from "@kiji-kinetics/operations/spoken";
import { Type } from "typebox";

/** The most orders of one answer: the queue of a shop is short. */
const ORDERS = 60;

/** The open pickup orders, as the order queue page shows them to staff. */
export const orderQueueRead = defineRead({
  id: "order_queue.read",
  title: { en: "Order queue", ja: "注文キュー" },
  description:
    "Read the shop's open pickup orders, as staff see them on the order queue page: each order's pickup code, stage (preparing or ready), preparation state, lines, when the buyer placed it (placedAt) and when the shop said that it is ready (expectedBy). pickupChosen is true when the buyer chose that time. " +
    "Give code to find one order by its pickup code, or null for each open order. fulfillmentId is what order_queue_advance takes. An order that was handed over or cancelled is not here. " +
    "gift is null, or for a gift order the fixed words of the noshi band (null: no noshi), and whether the buyer wrote a card message and a name for the noshi. The text of the buyer is not here. It names no buyer.",
  words: {
    en: "order queue, open orders, pickup orders, which orders wait, orders to prepare, orders to make now, how many orders, orders ready for pickup, pickup code, what is in the queue, orders to hand over",
    ja: "注文キュー、受け取り待ちの注文、準備中の注文、準備する注文、受け取り番号、いま何件の注文がありますか、お渡し待ち",
  },
  role: "operator",
  readers: "page_roles",
  input: Type.Object(
    { code: orNull(Type.String(textLimit({ minLength: 1, maxLength: 40 }))) },
    { additionalProperties: false },
  ),
  subject: () => ({ type: "order_queue", id: null }),
  view: Type.Object({
    ...boundedList(
      "orders",
      Type.Object({
        fulfillmentId: RECORD_ID,
        orderId: RECORD_ID,
        code: writtenText("pantry", 40),
        channel: oneOf(["counter", "online", "marketplace", "agent"]),
        stage: oneOf(["preparing", "ready"]),
        preparation: oneOf([
          "not_needed",
          "not_started",
          "queued",
          "preparing",
          "completed",
        ]),
        /** When the order entered its stage. */
        since: ISO_TIME,
        placedAt: ISO_TIME,
        expectedBy: orNull(ISO_TIME),
        pickupChosen: Type.Boolean(),
        ...boundedList(
          "lines",
          Type.Object({
            title: writtenText("member", 160),
            quantity: Type.Integer(),
            /** The options that the buyer chose, in one text. */
            options: orNull(writtenText("member", 400)),
          }),
          20,
        ),
        gift: orNull(
          Type.Object({
            noshi: orNull(writtenText("pantry", 120)),
            card: Type.Boolean(),
            noshiName: Type.Boolean(),
          }),
        ),
      }),
      ORDERS,
    ),
  }),
  run: async (context: ReadContext<Env>, { code }) => {
    const merchant = await openMemberMerchant(context.env, readerOf(context));
    if (!merchant.ok) return { kind: "unavailable" };
    const { client, merchantId } = merchant.value;
    const queue = await client.readPickupQueue(merchantId);
    if (!queue.ok) return { kind: "unavailable" };
    const orders = queue.value.entries
      .filter(
        (entry) => code === null || heardKey(entry.code) === heardKey(code),
      )
      .map((entry) => {
        const { lines, gift, since, placedAt, expectedBy, ...order } =
          presentOrderQueueEntry(entry);
        return {
          ...order,
          since: isoTime(Date.parse(since)),
          placedAt: isoTime(Date.parse(placedAt)),
          expectedBy:
            expectedBy === null ? null : isoTime(Date.parse(expectedBy)),
          lines: lines.map(({ title, quantity, modifiers }) => ({
            title,
            quantity,
            options: modifiers.length === 0 ? null : modifiers.join(", "),
          })),
          more: false,
          gift: gift === null ? null : orderGiftMark(gift),
        };
      });
    return { kind: "found", view: { orders, more: false } };
  },
});
