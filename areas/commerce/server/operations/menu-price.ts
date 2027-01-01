import {
  cardShop,
  hasMerchant,
  operationShop,
  type OperationShop,
} from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { commerceCommandInput } from "@kiji-kinetics/commerce-client";
import type { Env } from "@kiji-kinetics/kernel/env";
import { moneyText } from "@kiji-kinetics/operations/card-text";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { CODE_WORD, RECORD_ID, orNull } from "@kiji-kinetics/operations/read";
import { NOT_HEARD, oneNamed } from "@kiji-kinetics/operations/spoken";
import { heardMoney } from "@kiji-kinetics/control-api/speech/slots";
import { Type, type Static } from "typebox";
import { findMenuPriceItem, menuItemNames } from "../menu-price-action";
import { signalCafeMenuScreens } from "../menu-screen-signal";
import { productPagesChanged } from "./products";

const priceInput = Type.Object(
  {
    itemId: RECORD_ID,
    priceMinor: Type.Integer({ minimum: 1, maximum: 100_000_000 }),
    deal: Type.Boolean(),
    expectedPriceMinor: orNull(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

const priceOutcome = Type.Object(
  {
    itemId: RECORD_ID,
    offerId: RECORD_ID,
    priceMinor: Type.Integer({ minimum: 1 }),
    wasPriceMinor: orNull(Type.Integer({ minimum: 1 })),
    currency: CODE_WORD,
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

type PriceInput = Static<typeof priceInput>;
type PriceOutcome = Static<typeof priceOutcome>;

type PriceRefusal =
  | "menu_item_not_on_menu"
  | "menu_item_not_listed"
  | "menu_deal_not_lower"
  | "price_changed"
  | "price_refused";

const LABELS = {
  item: { en: "Menu item", ja: "メニューの商品" },
  price: { en: "Price", ja: "価格" },
  was: { en: "Earlier price on the boards", ja: "ボードに表示する元の価格" },
} as const satisfies Readonly<Record<string, Words>>;

const NONE: Words = { en: "none", ja: "なし" };

export const menuItemPriceChange = defineOperation({
  id: "menu_item_price.change",
  title: {
    en: "Change the price of a menu item",
    ja: "メニューの商品の価格を変更",
  },
  description:
    "Set a new price for one item of the café menu, or a deal. Each board, each screen and the order page show the price after the change. " +
    "Give itemId from menu_board_read and priceMinor, the new price in the minor unit of the currency (yen for JPY). expectedPriceMinor is null. " +
    "deal true keeps the price of now on the boards as the earlier price, struck through beside the new one; the new price must be lower. deal false sets a plain price, and it also ends a deal. " +
    "An owner or an admin decides the change on its card, which shows the price before and after. A person with a lower role can ask and cannot answer the card. Never say that the price changed before the card is allowed.",
  input: priceInput,
  outcome: priceOutcome,
  refusals: {
    menu_item_not_on_menu: {
      status: 404,
      words: {
        en: "That item is not on the published menu. Nothing changed.",
        ja: "その商品は公開中のメニューにありません。変更していません。",
      },
      agent:
        "Read the boards again with menu_board_read and use an itemId from its items.",
    },
    menu_item_not_listed: {
      status: 409,
      words: {
        en: "That item has no listed price now, so its price cannot change here. Nothing changed.",
        ja: "その商品には現在、販売価格がないため、ここでは変更できません。変更していません。",
      },
    },
    menu_deal_not_lower: {
      status: 422,
      words: {
        en: "A deal price must be lower than the price that the boards show as the earlier price. Nothing changed.",
        ja: "セール価格は、ボードに表示する元の価格より低くしてください。変更していません。",
      },
      agent: "The detail has the earlier price. Tell the person.",
    },
    price_changed: {
      status: 409,
      words: {
        en: "The price of this item changed. Read the page again.",
        ja: "この商品の価格が変更されました。ページを読み込み直してください。",
      },
      agent:
        "Read the item again, tell the person the price of today, and call this tool again if they still want the change.",
    },
    price_refused: {
      status: 422,
      words: {
        en: "The shop refused that price. Nothing changed.",
        ja: "この価格は登録できません。変更していません。",
      },
      agent: "Tell the person the reason of the detail.",
    },
  },
  subject: (_, outcome) => ({ type: "offer", id: outcome?.offerId ?? null }),
  authority: {
    capability: CAPABILITY_KEYS.commerceProductPriceChange,
    role: "operator",
    decideRole: "admin",
    readRole: "viewer",
    spokenYes: "on_personal_device",
  },
  content: {
    scope: "shop:products",
    reaches: "organisation",
    readers: "asker",
  },
  level: 3,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "menu_board_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<PriceRefusal>> => {
    const planned = planPrice(await cardShop(context), input);
    if (planned.kind === "refused") return planned;
    const { item, after } = planned;
    const { currency } = item.before.price;
    const facts: OperationFact[] = [
      {
        label: LABELS.item,
        before: item.productTitle ?? item.menuEntryId,
        after: item.productTitle ?? item.menuEntryId,
        written: true,
      },
      {
        label: LABELS.price,
        before: moneyText(item.before.price.amountMinor, currency),
        after: moneyText(after.priceMinor, currency),
      },
    ];
    const was = item.before.compareAtPrice?.amountMinor ?? null;
    if (was !== after.wasPriceMinor)
      facts.push({
        label: LABELS.was,
        before: was === null ? NONE : moneyText(was, currency),
        after:
          after.wasPriceMinor === null
            ? NONE
            : moneyText(after.wasPriceMinor, currency),
      });
    return { kind: "card", facts };
  },
  say: {
    en: ({ changed, priceMinor, wasPriceMinor, currency }) =>
      !changed
        ? `The item already had the price ${moneyText(priceMinor, currency)}.`
        : wasPriceMinor === null
          ? `The price is ${moneyText(priceMinor, currency)} now.`
          : `The price is ${moneyText(priceMinor, currency)} now, with ${moneyText(wasPriceMinor, currency)} as the earlier price on the boards.`,
    ja: ({ changed, priceMinor, wasPriceMinor, currency }) =>
      !changed
        ? `この商品の価格はすでに${moneyText(priceMinor, currency)}です。`
        : wasPriceMinor === null
          ? `価格を${moneyText(priceMinor, currency)}に変更しました。`
          : `価格を${moneyText(priceMinor, currency)}に変更しました。ボードには元の価格${moneyText(wasPriceMinor, currency)}も表示します。`,
  },
  spoken: {
    forms: {
      en: [
        "(change|set|lower|raise|reduce|drop|put) the price of [the |our ]{item} to {price}",
        "(change|set|lower|raise|reduce|drop|put) [the |our ]{item} to {price}",
      ],
      ja: [
        "{item}の(価格|値段)を{price}に[変更|変更します]",
        "{item}を{price}に[変更|変更します|値下げ|値上げ]",
      ],
    },
    read: async (context, { item, price = "" }) => {
      if (!(await hasMerchant(context))) return NOT_HEARD;
      const { snapshot } = await cardShop(context);
      const priced = menuItemNames(snapshot).flatMap((each) => {
        const priceMinor = heardMoney(price, each.currency);
        return priceMinor === null ? [] : [{ ...each, priceMinor }];
      });
      return (
        oneNamed(
          priced,
          ({ names }) => names,
          item,
          ({ itemId, priceMinor }) => ({
            itemId,
            priceMinor,
            deal: false,
            expectedPriceMinor: null,
          }),
        ) ?? NOT_HEARD
      );
    },
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<PriceOutcome, PriceRefusal>> => {
    const shop = await operationShop(context);
    if (shop === null) return { kind: "unavailable" };
    const planned = planPrice(shop, input);
    if (planned.kind === "refused") return planned;
    const { item, after, same } = planned;
    const { currency } = item.before.price;
    const outcome = {
      itemId: item.menuEntryId,
      offerId: item.offerId,
      priceMinor: after.priceMinor,
      wasPriceMinor: after.wasPriceMinor,
      currency,
    };
    if (same) return { kind: "done", outcome: { ...outcome, changed: false } };
    const { merchant } = shop;
    const updated = await merchant.client.updateOffer(
      commerceCommandInput({
        merchantId: merchant.merchantId,
        idempotencyKey: context.key,
        offerId: item.offerId,
        expectedOfferRevision: item.offerRevision,
        changes: {
          price: { amountMinor: after.priceMinor, currency },
          compareAtPrice:
            after.wasPriceMinor === null
              ? null
              : { amountMinor: after.wasPriceMinor, currency },
        },
      }),
    );
    if (!updated.ok) throw new Error("Commerce did not confirm a menu price");
    if (updated.value.outcome === "rejected") {
      const { code } = updated.value.error;
      return code === "stale_resource_revision" ||
        code === "stale_merchant_revision" ||
        code === "resource_not_found"
        ? refused("price_changed")
        : refused("price_refused", { reason: code });
    }
    await Promise.all([
      signalCafeMenuScreens(context.env, context.scope.organisationId),
      productPagesChanged(context, shop),
    ]);
    return { kind: "done", outcome: { ...outcome, changed: true } };
  },
});

type PlannedPrice =
  | Readonly<{
      kind: "planned";
      item: Exclude<ReturnType<typeof findMenuPriceItem>, string>;
      after: Readonly<{ priceMinor: number; wasPriceMinor: number | null }>;
      same: boolean;
    }>
  | OperationRefused<PriceRefusal>;

function planPrice(
  { snapshot }: OperationShop,
  { itemId, priceMinor, deal, expectedPriceMinor }: PriceInput,
): PlannedPrice {
  const item = findMenuPriceItem(snapshot, itemId);
  if (item === "not_on_menu") return refused("menu_item_not_on_menu");
  if (item === "not_listed") return refused("menu_item_not_listed");
  const { price, compareAtPrice } = item.before;
  const priceNow = Number(price.amountMinor);
  if (expectedPriceMinor !== null && expectedPriceMinor !== priceNow)
    return refused("price_changed");
  const was = Number((compareAtPrice ?? price).amountMinor);
  if (deal && priceMinor >= was)
    return refused("menu_deal_not_lower", { earlierPriceMinor: was });
  const wasPriceMinor = deal ? was : null;
  return {
    kind: "planned",
    item,
    after: { priceMinor, wasPriceMinor },
    same:
      priceMinor === priceNow &&
      wasPriceMinor ===
        (compareAtPrice === null ? null : Number(compareAtPrice.amountMinor)),
  };
}
