import { queueCommerceFeed } from "@kiji-kinetics/area-commerce-contract/server/feed-read";
import {
  cardShop,
  operationShop,
  type OperationShop,
} from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { costsPagesChanged } from "@kiji-kinetics/area-kitchen-contract/server/costs-pages";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import {
  defineOperation,
  type OperationCard,
  type OperationCardContext,
  refused,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import {
  CODE_WORD,
  oneOf,
  orNull,
  RECORD_ID,
} from "@kiji-kinetics/operations/read";
import { productDeleteBlock } from "@kiji-kinetics/commerce-client";
import { textLimit } from "@kiji-kinetics/contract-schema";
import { errorMessage, isNormalizedText } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import { Type, type Static } from "typebox";
import { moneyText } from "@kiji-kinetics/operations/card-text";
import {
  deleteProduct,
  editProduct,
  readShopProduct,
  setProductStatus,
  type ProductChange,
  type ShopProduct,
} from "../product-changes";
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
    const shop = await operationShop(context);
    if (shop === null) return { kind: "unavailable" };
    const { merchant } = shop;
    const read = saleOfToday(shop, input);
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
    if (change.changed) await productPagesChanged(context, shop);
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

/**
 * The open Products and Costs pages show the products. A notice that fails
 * loses nothing: the pages read again when a person opens them.
 */
async function productPagesChanged(
  { env, scope }: OperationContext<Env>,
  { merchant }: OperationShop,
): Promise<void> {
  await Promise.all([
    costsPagesChanged.use()(env, scope),
    queueCommerceFeed(env, {
      organisationId: scope.organisationId,
      integrationAccountId: merchant.integrationAccountId,
    }),
  ]).catch((error: unknown) => {
    traceWarn("product.change_notice_failed", {
      requestId: newRequestId(),
      error: errorMessage(error),
    });
  });
}

/** The product of the input in the records of now, or its refusal. */
function saleOfToday(
  { snapshot }: OperationShop,
  input: Static<typeof priceInput>,
):
  | Readonly<{ kind: "sale"; sale: ProductSale }>
  | Variant<OperationCard<PriceRefusal>, "refused"> {
  const read = readProductSale(snapshot, input);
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
  const read = saleOfToday(await cardShop(context), input);
  if (read.kind !== "sale") return read;
  const { sale } = read;
  const name =
    sale.variantTitle === sale.productTitle
      ? sale.productTitle
      : `${sale.productTitle} · ${sale.variantTitle}`;
  return {
    kind: "card",
    facts: [
      productFact(name),
      {
        label: { en: "Price", ja: "価格" },
        before: moneyText(sale.price.amountMinor, sale.price.currency),
        after: moneyText(input.amountMinor, sale.price.currency),
      },
    ],
  };
}

/** The products of the Products page: name, description, status and delete. */

const PRODUCT_NAME_MAX = 255;
const PRODUCT_DESCRIPTION_MAX = 10_000;
/** A card shows the start of a long description. */
const CARD_TEXT_MAX = 400;

type ProductRefusal =
  | "product_not_found"
  | "product_changed"
  | "product_name_taken"
  | "product_refused";

const PRODUCT_REFUSALS = {
  product_not_found: {
    status: 404,
    words: {
      en: "The shop has no such product.",
      ja: "その商品は見つかりません。",
    },
    agent:
      "Call inventory_read with show products, and use a productId from it.",
  },
  product_changed: {
    status: 409,
    words: {
      en: "Someone changed this product. Look at it again.",
      ja: "ほかの人がこの商品を変更しました。もう一度確認してください。",
    },
    agent: "Call inventory_read before you try again.",
  },
  product_name_taken: {
    status: 409,
    words: {
      en: "Another product already uses the address of this name.",
      ja: "この名前のアドレスは、ほかの商品がすでに使っています。",
    },
    agent: "Tell the person, and ask for another name.",
  },
  product_refused: {
    status: 409,
    words: {
      en: "The shop refused this change of the product.",
      ja: "この商品の変更は受け付けられませんでした。",
    },
    agent:
      "The detail names the reason. For a delete: sold (it has order history) and on_menu (it is on the published menu) mean that the product can only be archived with product_status_set.",
  },
} as const;

const PRODUCT_LABEL: Words = { en: "Product", ja: "商品" };
const ON_SALE: Words = { en: "on sale", ja: "販売中" };
const ARCHIVED: Words = { en: "archived", ja: "アーカイブ済み" };

/** Each product operation acts for an owner or an admin, as the page does. */
const PRODUCT_AUTHORITY = {
  capability: CAPABILITY_KEYS.commerceProductChange,
  role: "admin",
  readRole: "viewer",
} as const;

const editInput = Type.Object(
  {
    productId: RECORD_ID,
    title: orNull(
      textLimit(Type.String({ minLength: 1, maxLength: PRODUCT_NAME_MAX })),
    ),
    description: orNull(
      textLimit(Type.String({ maxLength: PRODUCT_DESCRIPTION_MAX })),
    ),
    // The revision that a page read. Null: the product of now.
    expectedProductRevision: orNull(Type.Integer({ minimum: 1 })),
  },
  { additionalProperties: false },
);

const productOutcome = Type.Object(
  {
    productId: RECORD_ID,
    // False: the product had these values already, and nothing was written.
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const productEdit = defineOperation({
  id: "product.edit",
  title: { en: "Edit a product", ja: "商品を編集" },
  description:
    "Change the name or the description of one product, as an owner or admin does on the Products page. Buyers read both in the shop. " +
    "Take productId from inventory_read with show products. Set title or description to null to keep it. description is the whole new text. expectedProductRevision is null. " +
    "For the price use product_price_change, and to take a product off sale use product_status_set.",
  input: editInput,
  outcome: productOutcome,
  check: ({ title, description }) =>
    (title === null && description === null) ||
    (title !== null && !isNormalizedText(title, PRODUCT_NAME_MAX))
      ? "product_edit_invalid"
      : null,
  refusals: {
    ...PRODUCT_REFUSALS,
    product_edit_invalid: {
      status: 422,
      words: {
        en: "Give a new name or a new description. A name has no space at its start or end.",
        ja: "新しい名前か説明を指定してください。名前の前後に空白は使えません。",
      },
      agent: "Correct the input and call the tool again.",
    },
  },
  subject: ({ productId }) => ({ type: "product", id: productId }),
  authority: PRODUCT_AUTHORITY,
  // The name and the description are text that each member and each buyer
  // reads.
  content: {
    scope: "shop:products",
    reaches: "organisation",
    readers: "every_member",
  },
  // Buyers read the new text at once. The text before cannot be in the
  // answer, so no undo gives it back.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "inventory_read",
  card: async (context: OperationCardContext<Env>, input) => {
    const read = productOfToday(await cardShop(context), input);
    if (read.kind !== "product") return read;
    const { product } = read.value;
    const facts: OperationFact[] = [];
    if (input.title !== null)
      facts.push({
        label: { en: "Name", ja: "名前" },
        before: product.title,
        after: input.title,
        written: true,
      });
    else facts.push(productFact(product.title));
    if (input.description !== null)
      facts.push({
        label: { en: "Description", ja: "説明" },
        before: cardText(product.description),
        after: cardText(input.description),
        written: true,
      });
    return { kind: "card", facts };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The product is saved."
        : "The product had this name and description already.",
    ja: ({ changed }) =>
      changed ? "商品を保存しました。" : "商品はすでにこの内容です。",
  },
  run: (context: OperationContext<Env>, input) =>
    changeProduct(context, input, (shop, product, key) =>
      editProduct(shop, product, input, key),
    ),
});

export const productStatusSet = defineOperation({
  id: "product.status_set",
  title: { en: "Archive or restore a product", ja: "商品をアーカイブ・復元" },
  description:
    "Take one product off sale (status archived), or put an archived product back on sale (status active), as an owner or admin does on the Products page. " +
    "An archived product leaves the shop and the menu; its orders and stock stay. Take productId from inventory_read with show products: archivedProducts lists the products that are off sale. expectedProductRevision is null.",
  input: Type.Object(
    {
      productId: RECORD_ID,
      status: oneOf(["active", "archived"]),
      expectedProductRevision: orNull(Type.Integer({ minimum: 1 })),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      productId: RECORD_ID,
      status: oneOf(["active", "archived"]),
      /** The status before the change. */
      replaced: oneOf(["active", "archived"]),
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: PRODUCT_REFUSALS,
  subject: ({ productId }) => ({ type: "product", id: productId }),
  authority: PRODUCT_AUTHORITY,
  // An id and a state: the input holds no text.
  content: {
    scope: "shop:products",
    reaches: "organisation",
    readers: "asker",
  },
  // Buyers can no longer buy the product, or can buy it again: an owner or
  // an admin confirms it.
  level: 3,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "product.status_set",
    input: ({ productId }, { replaced }) => ({
      productId,
      status: replaced,
      expectedProductRevision: null,
    }),
  },
  readBack: "inventory_read",
  card: async (context: OperationCardContext<Env>, input) => {
    const read = productOfToday(await cardShop(context), input);
    if (read.kind !== "product") return read;
    const { product } = read.value;
    if (product.status === "draft")
      return refused("product_refused", { reason: "draft" });
    return {
      kind: "card",
      facts: [
        productFact(product.title),
        {
          label: { en: "Status", ja: "状態" },
          before: product.status === "active" ? ON_SALE : ARCHIVED,
          after: input.status === "active" ? ON_SALE : ARCHIVED,
        },
      ],
    };
  },
  say: {
    en: ({ changed, status }) =>
      status === "archived"
        ? changed
          ? "The product is archived. It is off sale now."
          : "The product was archived already."
        : changed
          ? "The product is on sale again."
          : "The product was on sale already.",
    ja: ({ changed, status }) =>
      status === "archived"
        ? changed
          ? "商品をアーカイブしました。販売を停止しました。"
          : "商品はすでにアーカイブ済みです。"
        : changed
          ? "商品の販売を再開しました。"
          : "商品はすでに販売中です。",
  },
  run: async (context: OperationContext<Env>, input) => {
    let replaced = input.status;
    const end = await changeProduct(context, input, (shop, current, key) => {
      const { status } = current.product;
      // The Products page has no draft, so no undo could give one back.
      if (status === "draft")
        return Promise.resolve({
          ok: false,
          code: "product_refused",
          reason: "draft",
        });
      replaced = status;
      return setProductStatus(shop, current, input.status, key);
    });
    return end.kind === "done"
      ? {
          kind: "done" as const,
          outcome: { ...end.outcome, status: input.status, replaced },
        }
      : end;
  },
});

export const productDelete = defineOperation({
  id: "product.delete",
  title: { en: "Delete a product", ja: "商品を削除" },
  description:
    "Delete one product and its prices for good, as an owner or admin does on the Products page. Its stock leaves the stock list, and nothing gives it back. " +
    "The shop refuses a product that has order history or that is on the published menu: archive it with product_status_set. Use it only when the person asked to delete. Take productId from inventory_read with show products. expectedProductRevision is null.",
  input: Type.Object(
    {
      productId: RECORD_ID,
      expectedProductRevision: orNull(Type.Integer({ minimum: 1 })),
    },
    { additionalProperties: false },
  ),
  outcome: productOutcome,
  refusals: PRODUCT_REFUSALS,
  subject: ({ productId }) => ({ type: "product", id: productId }),
  authority: PRODUCT_AUTHORITY,
  content: {
    scope: "shop:products",
    reaches: "organisation",
    readers: "asker",
  },
  // Nothing gives the product back: an owner or an admin confirms it.
  level: 3,
  // Commerce knows the key of the delete: a second run deletes nothing more.
  repeat: "key",
  undo: { kind: "final" },
  readBack: "inventory_read",
  card: async (context: OperationCardContext<Env>, input) => {
    const shop = await cardShop(context);
    const read = productOfToday(shop, input);
    if (read.kind !== "product") return read;
    const { product } = read.value;
    const block = productDeleteBlock(
      product.id,
      shop.snapshot.commerce.resources,
      shop.snapshot.foodService.resources.menus,
    );
    if (block !== null) return refused("product_refused", { reason: block });
    return {
      kind: "card",
      facts: [
        productFact(product.title),
        {
          label: { en: "After the delete", ja: "削除後" },
          before: product.status === "active" ? ON_SALE : ARCHIVED,
          after: {
            en: "deleted with its prices, for good",
            ja: "価格とともに完全に削除",
          },
        },
      ],
    };
  },
  say: {
    en: () => "The product is deleted.",
    ja: () => "商品を削除しました。",
  },
  run: (context: OperationContext<Env>, input) =>
    changeProduct(context, input, deleteProduct),
});

/** The product of the input in the records of now, or its refusal. */
function productOfToday(
  { snapshot }: OperationShop,
  input: Readonly<{
    productId: string;
    expectedProductRevision: number | null;
  }>,
):
  | Readonly<{ kind: "product"; value: ShopProduct }>
  | OperationRefused<ProductRefusal> {
  const read = readShopProduct(
    snapshot,
    input.productId,
    input.expectedProductRevision,
  );
  if (read.ok) return { kind: "product", value: read.value };
  return read.code === "product_changed"
    ? refused(read.code, { productRevision: read.revision })
    : refused(read.code);
}

/** One change of one product, and the notice to the pages that show it. */
async function changeProduct(
  context: OperationContext<Env>,
  input: Readonly<{
    productId: string;
    expectedProductRevision: number | null;
  }>,
  change: (
    shop: OperationShop["merchant"],
    product: ShopProduct,
    key: string,
  ) => Promise<ProductChange>,
): Promise<
  OperationRun<
    Readonly<{ productId: string; changed: boolean }>,
    ProductRefusal
  >
> {
  const shop = await operationShop(context);
  if (shop === null) return { kind: "unavailable" };
  const read = productOfToday(shop, input);
  if (read.kind !== "product") return read;
  const changed = await change(shop.merchant, read.value, context.key);
  if (!changed.ok) {
    if (changed.code === "commerce_unconfirmed")
      throw new Error("Commerce did not confirm a change of a product");
    return refused(
      changed.code,
      changed.reason === null ? undefined : { reason: changed.reason },
    );
  }
  if (changed.changed) await productPagesChanged(context, shop);
  return {
    kind: "done",
    outcome: { productId: input.productId, changed: changed.changed },
  };
}

/** The product of a card, by its name: text that a person wrote. */
function productFact(title: string): OperationFact {
  return { label: PRODUCT_LABEL, before: title, after: title, written: true };
}

function cardText(text: string): string {
  const characters = [...text];
  return characters.length <= CARD_TEXT_MAX
    ? text
    : `${characters.slice(0, CARD_TEXT_MAX).join("")}…`;
}
