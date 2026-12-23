import {
  DISCOUNT_TITLE_LIMIT,
  parseShopDiscountDraft,
  type ShopDiscount,
  type ShopDiscountDraft,
} from "@kiji-kinetics/control-api";
import { operationMerchant } from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  type OperationContext,
  type OperationCard,
  type OperationCardContext,
  type OperationFact,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { Type } from "typebox";
import {
  createShopDiscount,
  readShopDiscounts,
  turnOffShopDiscount,
  type ShopDiscountChange,
} from "../shop-discounts";

/** The discounts of the shop (Plan 190 phase 3), as operations (FND-12). */

const DISCOUNT_ID = "^discount_[A-Za-z0-9_-]{1,190}$";

const Nullable = <T>(schema: object) => Type.Unsafe<T | null>(schema);
const positiveOrNull = { type: ["integer", "null"], minimum: 1 };
const instantOrNull = textLimit({ type: ["string", "null"], maxLength: 30 });

const discountOutcome = Type.Object(
  {
    discountId: Type.String({ pattern: DISCOUNT_ID }),
    state: Type.Union([
      Type.Literal("works"),
      Type.Literal("scheduled"),
      Type.Literal("off"),
    ]),
  },
  { additionalProperties: false },
);

const discountAuthority = {
  capability: CAPABILITY_KEYS.commerceDiscountManage,
  role: "admin",
  readRole: "operator",
} as const;

const REFUSALS = {
  discount_code_taken: {
    status: 409,
    words: {
      en: "Another discount has that code.",
      ja: "そのコードは別の割引で使われています。",
    },
    agent: "Tell the person, and ask for another code.",
  },
  discount_invalid: {
    status: 422,
    words: {
      en: "The shop refused that discount.",
      ja: "この割引は登録できません。",
    },
    agent:
      "Check that the end is after the start, that each product exists, and that the code has 3 to 40 letters, digits, - or _.",
  },
} as const;

export const discountCreate = defineOperation({
  id: "discount.create",
  title: { en: "Create a discount", ja: "割引を作成" },
  description:
    "Make one discount for the shop. It works at once and nobody can edit it: to change it, turn it off and make another. " +
    "Say the offer, the code, the limits and the dates to the person before you call this, and use only what the person gave. " +
    "offer is one of kind percent with percent 1 to 100, kind amount with amountMinor in yen, or kind free_shipping (inside Japan only; the shop pays the carrier). " +
    "code: 3 to 40 letters, digits, - or _; null makes a discount that applies to each order by itself. productIds: null is the whole order; free shipping is always for the whole order. " +
    "startsAt and endsAt: UTC instants such as 2026-12-20T15:00:00.000Z; null is from now, and no end. usageLimit: the uses of all buyers together; null is no limit.",
  input: Type.Object(
    {
      title: Type.String(
        textLimit({ minLength: 1, maxLength: DISCOUNT_TITLE_LIMIT }),
      ),
      code: Nullable<string>(
        textLimit({ type: ["string", "null"], maxLength: 40 }),
      ),
      offer: Type.Union([
        Type.Object(
          {
            kind: Type.Literal("percent"),
            percent: Type.Integer({ minimum: 1, maximum: 100 }),
          },
          { additionalProperties: false },
        ),
        Type.Object(
          {
            kind: Type.Literal("amount"),
            amountMinor: Type.Integer({ minimum: 1 }),
          },
          { additionalProperties: false },
        ),
        Type.Object(
          { kind: Type.Literal("free_shipping") },
          { additionalProperties: false },
        ),
      ]),
      productIds: Nullable<string[]>({
        type: ["array", "null"],
        minItems: 1,
        items: textLimit({ type: "string", minLength: 1, maxLength: 200 }),
      }),
      minimumSubtotalMinor: Nullable<number>(positiveOrNull),
      startsAt: Nullable<string>(instantOrNull),
      endsAt: Nullable<string>(instantOrNull),
      usageLimit: Nullable<number>(positiveOrNull),
      oncePerCustomer: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  outcome: discountOutcome,
  check: (input) =>
    parseShopDiscountDraft(input) === null ? "discount_invalid" : null,
  refusals: REFUSALS,
  subject: (_, outcome) => ({
    type: "discount",
    id: outcome?.discountId ?? null,
  }),
  authority: discountAuthority,
  // The title and the code are text that each member reads.
  content: {
    scope: "shop:discounts",
    reaches: "organisation",
    readers: "every_member",
  },
  // It gives money away, and an order keeps the discount that it got.
  level: 2,
  repeat: "key",
  undo: {
    kind: "operation",
    id: "discount.turn_off",
    input: (_, { discountId }) => ({ discountId }),
  },
  readBack: "discounts_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<"discount_code_taken">> => {
    const { code } = input;
    const taken =
      code !== null &&
      (await discountsOfToday(context)).some(
        (each) => each.code?.toUpperCase() === code.trim().toUpperCase(),
      );
    return taken
      ? { kind: "refused", code: "discount_code_taken" }
      : { kind: "card", facts: draftFacts(parseShopDiscountDraft(input)) };
  },
  say: {
    en: ({ state }) =>
      state === "scheduled"
        ? "The discount is made. It starts at a later time."
        : "The discount works now.",
    ja: ({ state }) =>
      state === "scheduled"
        ? "割引を作成しました。指定した日時に始まります。"
        : "割引を開始しました。",
  },
  run: async (context: OperationContext<Env>, input) => {
    const merchant = await operationMerchant(context);
    if (merchant === null) return { kind: "unavailable" };
    const draft = parseShopDiscountDraft(input) as ShopDiscountDraft;
    return ended(
      await createShopDiscount(merchant, draft, context.key, context.now),
      draft.startsAt !== null && Date.parse(draft.startsAt) > context.now
        ? "scheduled"
        : "works",
    );
  },
});

export const discountTurnOff = defineOperation({
  id: "discount.turn_off",
  title: { en: "Stop a discount", ja: "割引を停止" },
  description:
    "Turn off one discount of the shop. Take discountId from discounts_read. New checkouts do not get it, and orders that have it keep it. A discount that is off does not come back: make a new one.",
  input: Type.Object(
    { discountId: Type.String(textLimit({ minLength: 1, maxLength: 200 })) },
    { additionalProperties: false },
  ),
  outcome: discountOutcome,
  refusals: {
    discount_not_found: {
      status: 404,
      words: {
        en: "The shop has no such discount.",
        ja: "その割引は見つかりません。",
      },
      agent: "Call discounts_read for the discounts of today.",
    },
    discount_changed: {
      status: 409,
      words: {
        en: "Another person changed this discount at the same time.",
        ja: "ほかの人が同時にこの割引を変更しました。",
      },
      agent: "Call discounts_read before you try again.",
    },
  },
  subject: ({ discountId }) => ({ type: "discount", id: discountId }),
  authority: discountAuthority,
  content: {
    scope: "shop:discounts",
    reaches: "organisation",
    readers: "asker",
  },
  // Buyers have the code, and nothing turns it on again.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "discounts_read",
  card: async (
    context: OperationCardContext<Env>,
    { discountId },
  ): Promise<OperationCard<"discount_not_found">> => {
    const discount = (await discountsOfToday(context)).find(
      (each) => each.discountId === discountId,
    );
    if (discount === undefined)
      return { kind: "refused", code: "discount_not_found" };
    const name = nameText(discount);
    return {
      kind: "card",
      facts: [
        {
          label: { en: "Discount", ja: "割引" },
          before: name,
          after: name,
          written: true,
        },
        {
          label: { en: "State", ja: "状態" },
          before: STATE_WORDS[discount.state],
          after: STATE_WORDS.off,
        },
      ],
    };
  },
  say: {
    en: () => "The discount is off.",
    ja: () => "割引を停止しました。",
  },
  spoken: {
    forms: {
      en: ["stop the discount {code}", "turn off the discount {code}"],
      ja: ["割引{code}を停止", "割引{code}を停止して", "割引{code}を止めて"],
    },
    read: async (context, { code = "" }) => {
      const named = (await discountsOfToday(context)).find(
        (each) => each.code !== null && codeKey(each.code) === codeKey(code),
      );
      return named === undefined
        ? { kind: "refused", code: "discount_not_found" }
        : { kind: "input", input: { discountId: named.discountId } };
    },
  },
  run: async (context: OperationContext<Env>, { discountId }) => {
    const merchant = await operationMerchant(context);
    if (merchant === null) return { kind: "unavailable" };
    return ended(
      await turnOffShopDiscount(merchant, discountId, context.key),
      "off",
    );
  },
});

/** A code as a person says it: "summer 10" is SUMMER10. */
function codeKey(code: string): string {
  return code.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

async function discountsOfToday(
  context: OperationCardContext<Env>,
): Promise<readonly ShopDiscount[]> {
  const merchant = await operationMerchant(context);
  const listed =
    merchant === null ? null : await readShopDiscounts(merchant, context.now);
  if (listed === null) throw new Error("Commerce gave no discounts");
  return listed;
}

const STATE_WORDS: Readonly<Record<ShopDiscount["state"], Words>> = {
  active: { en: "works", ja: "有効" },
  scheduled: { en: "scheduled", ja: "予約済み" },
  ended: { en: "ended", ja: "終了" },
  off: { en: "off", ja: "停止" },
};

function nameText({ title, code }: Pick<ShopDiscount, "title" | "code">) {
  return code === null ? title : `${title} (${code})`;
}

/** Each value of a new discount: nobody can edit it later. */
function draftFacts(draft: ShopDiscountDraft | null): readonly OperationFact[] {
  if (draft === null) return [];
  const { offer, productIds, minimumSubtotalMinor, usageLimit } = draft;
  const fact = (
    label: Words,
    after: OperationFact["after"],
  ): readonly OperationFact[] =>
    after === null ? [] : [{ label, before: null, after }];
  return [
    {
      label: { en: "Title and code", ja: "名前とコード" },
      before: null,
      after: nameText(draft),
      written: true,
    },
    ...fact({ en: "Offer", ja: "内容" }, offerText(offer)),
    ...fact(
      { en: "For", ja: "対象" },
      productIds === null
        ? { en: "the whole order", ja: "注文全体" }
        : {
            en: `${String(productIds.length)} products`,
            ja: `${String(productIds.length)}点の商品`,
          },
    ),
    ...fact(
      { en: "Minimum order", ja: "最低注文額" },
      minimumSubtotalMinor === null ? null : yenText(minimumSubtotalMinor),
    ),
    ...fact({ en: "Starts", ja: "開始" }, draft.startsAt),
    ...fact({ en: "Ends", ja: "終了" }, draft.endsAt),
    ...fact(
      { en: "Use limit", ja: "利用上限" },
      usageLimit === null ? null : String(usageLimit),
    ),
    ...fact(
      { en: "For each customer", ja: "お客様ごと" },
      draft.oncePerCustomer ? { en: "one use", ja: "1回まで" } : null,
    ),
  ];
}

function offerText(offer: ShopDiscountDraft["offer"]): OperationFact["after"] {
  switch (offer.kind) {
    case "percent":
      return {
        en: `${String(offer.percent)}% off`,
        ja: `${String(offer.percent)}%引き`,
      };
    case "amount":
      return {
        en: `${yenText(offer.amountMinor)} off`,
        ja: `${yenText(offer.amountMinor)}引き`,
      };
    case "free_shipping":
      return { en: "free shipping inside Japan", ja: "国内送料無料" };
  }
}

function yenText(amountMinor: number): string {
  return `¥${amountMinor.toLocaleString("en-US")}`;
}

/**
 * Commerce that gives no answer to a write possibly made the change, so the
 * end is not known. The same key again gives the first result.
 */
function ended<
  State extends "works" | "scheduled" | "off",
  Refusal extends string,
>(
  change: ShopDiscountChange<Refusal>,
  state: State,
): OperationRun<Readonly<{ discountId: string; state: State }>, Refusal> {
  if (change.ok)
    return {
      kind: "done",
      outcome: { discountId: change.discountId, state },
    };
  if (change.code === "commerce_unavailable") return { kind: "unavailable" };
  if (change.code === "commerce_unconfirmed")
    throw new Error("Commerce did not confirm a discount change");
  return { kind: "refused", code: change.code as Refusal };
}
