import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { orderLineSummary } from "@kiji-kinetics/area-commerce-contract/server/order-lines";
import {
  commercePickupCode,
  normalizeCommercePickupCode,
  type CommerceOrderRecordV1,
} from "@kiji-kinetics/commerce-client";
import { orderChannelOf } from "@kiji-kinetics/commerce-contracts/records/order-channel";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { PagePlace } from "@kiji-kinetics/operations/page-content";
import {
  boundedList,
  CODE_WORD,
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
import { Type } from "typebox";
import { paymentRefundableMinor } from "../order-refund-action";
import {
  findOrders,
  orderLineRefundableMinor,
  orderRefundableMinor,
} from "../order-search";

/** The orders of one answer: a code gives one order, and seldom two. */
const ORDERS = 10;
const LINES = 50;
const PARTS = 5;

const ORDER = Type.Object({
  orderId: RECORD_ID,
  code: writtenText("pantry", 40),
  /** A proposal of a refund or a cancellation names it. */
  revision: Type.Integer(),
  state: oneOf([
    "pending_confirmation",
    "confirmed",
    "fulfillment_pending",
    "partially_fulfilled",
    "fulfilled",
    "cancelled",
  ]),
  placedAt: orNull(ISO_TIME),
  channel: oneOf(["counter", "online", "marketplace", "agent"]),
  /** How the order reaches the buyer, and how far each part is. */
  handover: Type.Object(
    boundedList(
      "parts",
      Type.Object({
        kind: oneOf([
          "shipping",
          "pickup",
          "local_delivery",
          "immediate_handoff",
          "on_premise",
        ]),
        state: CODE_WORD,
      }),
      PARTS,
    ),
  ),
  totals: Type.Object({
    subtotalMinor: Type.Integer(),
    discountMinor: Type.Integer(),
    shippingMinor: Type.Integer(),
    taxMinor: Type.Integer(),
    totalMinor: Type.Integer(),
    currency: CODE_WORD,
    taxIncluded: Type.Boolean(),
  }),
  payment: Type.Object({
    /** What a refund can still give back, in the minor unit. */
    refundableMinor: Type.Integer(),
    ...boundedList(
      "payments",
      Type.Object({
        method: orNull(CODE_WORD),
        state: oneOf([
          "pending",
          "authorized",
          "captured",
          "failed",
          "partially_refunded",
          "refunded",
        ]),
        amountMinor: Type.Integer(),
        refundedMinor: Type.Integer(),
      }),
      PARTS,
    ),
  }),
  ...boundedList(
    "lines",
    Type.Object({
      orderLineId: RECORD_ID,
      title: writtenText("member", 200),
      quantity: Type.Number(),
      choices: Type.Array(writtenText("member", 120), { maxItems: 20 }),
      /** The most that a refund of this line gives back, tax included. */
      refundableMinor: Type.Integer(),
    }),
    LINES,
  ),
});

/** The orders of the Orders page, found by what staff say. */
export const ordersRead = defineRead({
  id: "orders.read",
  title: { en: "Orders", ja: "注文" },
  description:
    "Find a customer's order from what staff say, and read what a refund or a cancellation of it needs. search takes the code of an order as people say it, such as E-857 or e857, or an orderId, or null for the newest orders. It finds an order in each state: open, collected, shipped or cancelled. Each order has its orderId and revision (a proposal names both), its state, the channel, when the buyer placed it, how it reaches the buyer (handover), its totals, its payments with what a refund can still give back (payment.refundableMinor), and its lines with orderLineId and the most that each line can give back, tax included. Amounts are in the minor unit: 300 is ¥300. Two orders can have one code: the answer then holds both, the newest first, so ask the person which one it is by its time and its lines. The answer names no customer.",
  sousChefNote:
    "A proposal of a refund or a cancellation still needs the order read with commerce_entity_context in the same Case: give it the orderId from this read.",
  words: {
    en: "find an order, order code, order number, pickup code, ticket, number on the receipt, look up order E-857, which order is that, a customer came back, what did they buy, what was in the order, order lines, one item was broken, give money back, refund an order, cancel an order, was the order paid, was it collected already, has it shipped, recent orders, newest orders",
    ja: "注文を探す、注文番号、注文コード、受け取り番号、レシートの番号、E-857の注文、どの注文ですか、お客様が戻ってきました、何を買われましたか、注文の内容、注文の明細、割れていた、返金したい、注文のキャンセル、支払い済みですか、もう受け取られましたか、発送済みですか、最近の注文、最新の注文",
  },
  role: "operator",
  readers: "asker",
  input: Type.Object(
    {
      search: orNull(
        textLimit(
          Type.String({
            minLength: 1,
            maxLength: 400,
            description:
              "The code of an order as staff say it (E-857), or an orderId, or null for the newest orders",
          }),
        ),
      ),
    },
    { additionalProperties: false },
  ),
  subject: () => ({ type: "orders", id: null }),
  view: Type.Object({
    /** The code that the search named, as Pantry writes it. */
    searchedCode: orNull(writtenText("pantry", 40)),
    ...boundedList("orders", ORDER, ORDERS),
  }),
  run: async (context: ReadContext<Env>, { search }) => {
    const merchant = await openMemberMerchant(context.env, readerOf(context));
    if (!merchant.ok) return { kind: "unavailable" };
    const found = await findOrders(
      merchant.value.client,
      merchant.value.merchantId,
      search === null ? null : search.trim(),
      ORDERS,
    );
    if (!found.ok)
      return {
        kind:
          found.error.code === "commerce_order_not_found"
            ? "missing"
            : "unavailable",
      };
    // A search that names an order and finds none has no answer to show.
    if (search !== null && found.value.records.length === 0)
      return { kind: "missing" };
    return {
      kind: "found",
      view: {
        searchedCode: found.value.code,
        orders: found.value.records.map(orderView),
        more: found.value.more,
      },
    };
  },
});

/**
 * The input of the read at a place of the Orders page: the open order, the
 * orders of the code in the search field, or the newest orders. Null for
 * other words in the field: they search what this read does not hold.
 */
export function ordersPageInput({
  record,
  filter,
}: Pick<PagePlace, "record" | "filter">): { search: string | null } | null {
  if (record !== null) return { search: record };
  if (filter === null) return { search: null };
  const code = normalizeCommercePickupCode(filter);
  return code === null ? null : { search: code };
}

function orderView(record: CommerceOrderRecordV1) {
  const { order } = record;
  const { totals } = order;
  return {
    orderId: order.id,
    code: commercePickupCode(order.id),
    revision: order.revision,
    state: order.lifecycle.state,
    placedAt:
      order.placedAt === undefined ? null : isoTime(Date.parse(order.placedAt)),
    channel: orderChannelOf(order.origin.kind),
    handover: {
      parts: record.fulfillments.map(({ kind, lifecycle }) => ({
        kind,
        state: lifecycle.state,
      })),
      more: false,
    },
    totals: {
      subtotalMinor: totals.subtotal.amountMinor,
      discountMinor: totals.discount.amountMinor,
      shippingMinor: totals.shipping.amountMinor,
      taxMinor: totals.tax.amountMinor,
      totalMinor: totals.total.amountMinor,
      currency: totals.total.currency,
      taxIncluded: totals.taxIncluded === true,
    },
    payment: {
      refundableMinor: orderRefundableMinor(record),
      payments: record.payments.map((payment) => ({
        method: payment.method ?? null,
        state: payment.lifecycle.state,
        amountMinor: payment.amount.amountMinor,
        refundedMinor:
          payment.amount.amountMinor - paymentRefundableMinor(payment),
      })),
      more: false,
    },
    lines: order.lineItems.map((line) => ({
      orderLineId: line.id,
      ...orderLineSummary(line),
      refundableMinor: orderLineRefundableMinor(order, line),
    })),
    more: false,
  };
}
