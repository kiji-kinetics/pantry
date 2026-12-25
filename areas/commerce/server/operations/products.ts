import { queueCommerceFeed } from "@kiji-kinetics/area-commerce-contract/server/feed-read";
import { operationMerchant } from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { costsPagesChanged } from "@kiji-kinetics/area-kitchen-contract/server/costs-pages";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import {
  defineOperation,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import { CODE_WORD, orNull, RECORD_ID } from "@kiji-kinetics/operations/read";
import { errorMessage } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import { Type, type Static } from "typebox";
import { moneyText } from "../money-text";
import {
  changeProductPrice,
  readProductSale,
  type ProductSale,
} from "../product-price";

/** The products of the shop (Products page), as operations (FND-12). */

const priceInput = Type.Object(
  {
    productId: RECORD_ID,
    variantId: orNull(RECORD_ID),
    amountMinor: Type.Integer({ minimum: 0, maximum: 1_000_000_000 }),
    expectedOfferRevision: orNull(Type.Integer({ minimum: 1 })),
  },
  { additionalProperties: false },
);

const priceOutcome = Type.Object(
  {
    productId: RECORD_ID,
    variantId: RECORD_ID,
    offerId: RECORD_ID,
    amountMinor: Type.Integer({ minimum: 0 }),
    currency: CODE_WORD,
    // False: the product had this price already, and nothing was written.
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

type PriceRefusal =
  | "product_not_found"
  | "product_variant_needed"
  | "price_changed"
  | "price_refused";

export const productPriceChange = defineOperation({
  id: "product_price.change",
  title: { en: "Change the price of a product", ja: "商品の価格を変更" },
  description:
    "Change the price that buyers pay for one product, as an owner or admin does on the Products page. Use it when the person names a product and its new price. " +
    "Take productId from inventory_read with show products: it also gives the price of today, so one read is enough. " +
    "amountMinor is the new price in the minor unit of the shop's currency: 800 for ¥800. variantId is null for a product with one variant; if the product has several, the refusal lists them. expectedOfferRevision is null. " +
    "New orders pay the new price, and an order that exists keeps its price. It changes no cost, no discount and no price on a menu board.",
  input: priceInput,
  outcome: priceOutcome,
  refusals: {
    product_not_found: {
      status: 404,
      words: {
        en: "The shop has no such product on sale.",
        ja: "その商品は販売中の商品に見つかりません。",
      },
      agent:
        "Call inventory_read with show products, and use a productId from it. An archived product has no price to change.",
    },
    product_variant_needed: {
      status: 422,
      words: {
        en: "This product has more than one variant. Name the variant.",
        ja: "この商品には複数のバリエーションがあります。バリエーションを指定してください。",
      },
      agent:
        "Give a variantId from the detail. If the person did not say which variant, ask.",
    },
    price_changed: {
      status: 409,
      words: {
        en: "The price changed after you read it.",
        ja: "読み込み後に価格が変更されました。",
      },
      agent:
        "Call inventory_read, tell the person the price of today, and call this tool again if they still want the change.",
    },
    price_refused: {
      status: 422,
      words: {
        en: "The shop refused that price.",
        ja: "この価格は登録できません。",
      },
      agent: "Tell the person the reason of the detail.",
    },
  },
  // The engine signs its receipt for the offer, so the line names the offer
  // too: the activity then tells the change one time.
  subject: (_, outcome) => ({ type: "offer", id: outcome?.offerId ?? null }),
  authority: {
    capability: CAPABILITY_KEYS.commerceProductPriceChange,
    // The page lets an owner or an admin change what buyers see.
    role: "admin",
    readRole: "viewer",
  },
  // The input is ids and one number: it holds no text of its own.
  content: {
    scope: "shop:products",
    reaches: "organisation",
    readers: "asker",
  },
  // Money changes hands at this price, so an owner or an admin confirms it.
  level: 3,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "inventory_read",
  card: priceCard,
  say: {
    en: ({ changed, amountMinor, currency }) =>
      changed
        ? `The price is ${moneyText(amountMinor, currency)} now.`
        : `The product already had the price ${moneyText(amountMinor, currency)}.`,
    ja: ({ changed, amountMinor, currency }) =>
      changed
        ? `価格を${moneyText(amountMinor, currency)}に変更しました。`
        : `この商品の価格はすでに${moneyText(amountMinor, currency)}です。`,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof priceOutcome>, PriceRefusal>> => {
    const { env, scope } = context;
    const merchant = await operationMerchant(context);
    if (merchant === null) return { kind: "unavailable" };
    const read = await saleOfToday(merchant, input);
    if (read === null) return { kind: "unavailable" };
    if (read.kind !== "sale") return read;
    const { sale } = read;
    const change = await changeProductPrice(
      merchant,
      sale,
      input.amountMinor,
      context.key,
    );
    if (!change.ok) {
      if (change.code === "commerce_unconfirmed")
        throw new Error("Commerce did not confirm a price change");
      return {
        kind: "refused",
        code: change.code,
        ...(change.reason === null
          ? {}
          : { detail: { reason: change.reason } }),
      };
    }
    if (change.changed)
      // The open Products and Costs pages show the price.
      await Promise.all([
        costsPagesChanged.use()(env, scope),
        queueCommerceFeed(env, {
          organisationId: scope.organisationId,
          integrationAccountId: merchant.integrationAccountId,
        }),
      ]).catch((error: unknown) => {
        traceWarn("product_price.change_notice_failed", {
          requestId: newRequestId(),
          error: errorMessage(error),
        });
      });
    return {
      kind: "done",
      outcome: {
        productId: sale.productId,
        variantId: sale.variantId,
        offerId: sale.offerId,
        amountMinor: input.amountMinor,
        currency: sale.price.currency,
        changed: change.changed,
      },
    };
  },
});

type Merchant = NonNullable<Awaited<ReturnType<typeof operationMerchant>>>;

/**
 * The product of the input in the records of now, or its refusal. Null:
 * Commerce gave no answer, and nothing changed.
 */
async function saleOfToday(
  merchant: Merchant,
  input: Static<typeof priceInput>,
): Promise<
  | Readonly<{ kind: "sale"; sale: ProductSale }>
  | Variant<OperationCard<PriceRefusal>, "refused">
  | null
> {
  const snapshot = await merchant.client.readStockSnapshot(merchant.merchantId);
  if (
    !snapshot.ok ||
    snapshot.value.commerce.merchantId !== merchant.merchantId
  )
    return null;
  const read = readProductSale(snapshot.value, input);
  if (read.ok) return { kind: "sale", sale: read.value };
  switch (read.code) {
    case "product_variant_needed":
      return {
        kind: "refused",
        code: read.code,
        detail: { variants: read.variants },
      };
    case "price_changed":
      return {
        kind: "refused",
        code: read.code,
        detail: { offerRevision: read.offerRevision },
      };
    default:
      return { kind: "refused", code: read.code };
  }
}

/** The price of today and the new price. */
async function priceCard(
  context: OperationCardContext<Env>,
  input: Static<typeof priceInput>,
): Promise<OperationCard<PriceRefusal>> {
  const merchant = await operationMerchant(context);
  const read = merchant === null ? null : await saleOfToday(merchant, input);
  if (read === null) throw new Error("Commerce gave no products");
  if (read.kind !== "sale") return read;
  const { sale } = read;
  const name =
    sale.variantTitle === sale.productTitle
      ? sale.productTitle
      : `${sale.productTitle} · ${sale.variantTitle}`;
  return {
    kind: "card",
    facts: [
      {
        label: { en: "Product", ja: "商品" },
        before: name,
        after: name,
        written: true,
      },
      {
        label: { en: "Price", ja: "価格" },
        before: moneyText(sale.price.amountMinor, sale.price.currency),
        after: moneyText(input.amountMinor, sale.price.currency),
      },
    ],
  };
}
