import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { Type } from "typebox";
import { readShopDiscounts } from "../shop-discounts";

const DISCOUNTS = 200;
const PRODUCTS = 100;

/** The shop's discounts, as Products › Discounts lists them. */
export const discountsRead = defineRead({
  id: "discounts.read",
  title: { en: "Discounts", ja: "割引" },
  description:
    "Read the shop's discounts, as staff see them on the Discounts page: the title, the code (null: it applies by itself), the offer (a percent, an amount in yen, or free shipping inside Japan), the products (null: the whole order), the minimum subtotal, the start and the end, the use limit, one use for each customer, the state (active, scheduled, ended or off) and how many orders used it. It names no buyer.",
  words: {
    en: "discount code, coupon, promotion, sale, percent off, free shipping offer, which codes work now, how many people used the code, campaign, voucher",
    ja: "割引、クーポン、割引コード、キャンペーン、セール、何パーセント引き、送料無料、今使えるコード、クーポンは何回使われましたか、値引き",
  },
  role: "operator",
  readers: "every_member",
  outsideApps: "may_read",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "discounts", id: null }),
  view: Type.Object(
    boundedList(
      "discounts",
      Type.Object({
        discountId: RECORD_ID,
        revision: Type.Integer(),
        title: writtenText("member", 200),
        code: orNull(writtenText("member", 64)),
        offer: Type.Union([
          Type.Object({
            kind: Type.Literal("percent"),
            percent: Type.Number(),
          }),
          Type.Object({
            kind: Type.Literal("amount"),
            amountMinor: Type.Integer(),
          }),
          Type.Object({ kind: Type.Literal("free_shipping") }),
        ]),
        productIds: orNull(Type.Array(RECORD_ID, { maxItems: PRODUCTS })),
        minimumSubtotalMinor: orNull(Type.Integer()),
        startsAt: ISO_TIME,
        endsAt: orNull(ISO_TIME),
        usageLimit: orNull(Type.Integer()),
        oncePerCustomer: Type.Boolean(),
        state: oneOf(["active", "scheduled", "ended", "off"]),
        redeemed: Type.Integer(),
      }),
      DISCOUNTS,
    ),
  ),
  run: async (context: ReadContext<Env>) => {
    const merchant = await openMemberMerchant(context.env, readerOf(context));
    if (!merchant.ok) return { kind: "unavailable" };
    const discounts = await readShopDiscounts(merchant.value, context.now);
    if (discounts === null) return { kind: "unavailable" };
    return {
      kind: "found",
      view: {
        discounts: discounts.map((discount) => ({
          ...discount,
          productIds:
            discount.productIds === null ? null : [...discount.productIds],
        })),
        more: false,
      },
    };
  },
});
