import { queueCommerceFeed } from "@kiji-kinetics/area-commerce-contract/server/feed-read";
import {
  operationEntityPlane,
  operationShop,
} from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { orNull } from "@kiji-kinetics/operations/read";
import { sha256Hex } from "@kiji-kinetics/std";
import { Type } from "typebox";
import { recipeRevisionsSaved } from "../actors/recipe-sheet-rooms";
import {
  PLACE_LABELS,
  PLACE_REFUSALS,
  RECORD_ID,
  placeOf,
  written,
} from "./stock-parts";

/**
 * The set-up steps of the Stock pages, as operations (FND-12): production
 * requests on, purchasing on, the purchase list made again from the stock,
 * and a recipe for a product that the kitchen makes. The engine keeps each
 * list (COM-05); a step here publishes it or brings it up to date.
 */

const PRODUCTION_LIST = "production_requests";
const PURCHASE_LIST = "replenishment_queue";

const ON: Words = { en: "on", ja: "有効" };
const OFF: Words = { en: "off", ja: "無効" };

const LABELS = {
  ...PLACE_LABELS,
  productionRequests: { en: "Production requests", ja: "製造依頼" },
  purchasing: { en: "Purchasing", ja: "仕入れ" },
  purchaseList: { en: "Purchase list", ja: "発注リスト" },
  recipe: { en: "Recipe", ja: "レシピ" },
} as const satisfies Readonly<Record<string, Words>>;

/** The lists of the shop reach each member, and a step here holds no text. */
const CONTENT = {
  scope: "kitchen:stock",
  reaches: "organisation",
  readers: "asker",
} as const;

type Plane = NonNullable<Awaited<ReturnType<typeof operationEntityPlane>>>;

/** True: the shop published the list. Null: Commerce gave no answer. */
async function listIsOn(
  context: OperationCardContext<Env>,
  plane: Plane,
  listId: string,
): Promise<boolean | null> {
  const metadata = await plane.client.publishedResourceMetadata({
    kind: "enumerate",
    organisationId: String(context.scope.organisationId),
    merchantId: plane.merchantId,
  });
  if (!metadata.ok || metadata.value.kind !== "enumerated") return null;
  return metadata.value.lists.some((list) => list.listId === listId);
}

/** The card of a step that turns a list on: its state of now, then on. */
async function turnOnCard(
  context: OperationCardContext<Env>,
  listId: string,
  label: Words,
): Promise<OperationCard<never>> {
  const plane = await operationEntityPlane(context);
  const on = plane === null ? null : await listIsOn(context, plane, listId);
  if (on === null) throw new Error("Commerce gave no lists of the shop");
  return {
    kind: "card",
    facts: [{ label, before: on ? ON : OFF, after: ON }],
  };
}

/** What each request of a step to the engine names. */
function shopOf(context: OperationContext<Env>, plane: Plane) {
  return {
    organisationId: context.scope.organisationId,
    merchantId: plane.merchantId,
  };
}

/** An answer for another shop is a fault: the end is then not known. */
function sameShop(
  context: OperationContext<Env>,
  plane: Plane,
  answer: Readonly<{ organisationId: string; merchantId: string }>,
): void {
  if (
    answer.organisationId !== String(context.scope.organisationId) ||
    answer.merchantId !== plane.merchantId
  )
    throw new Error("Commerce answered for another shop");
}

/** The open pages and the projections follow at once. */
function follow(context: OperationContext<Env>, plane: Plane): Promise<void> {
  return queueCommerceFeed(context.env, {
    organisationId: context.scope.organisationId,
    integrationAccountId: plane.integrationAccountId,
  });
}

const turnedOn = Type.Object(
  {
    /** False: the list was on already. */
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const productionSetUp = defineOperation({
  id: "production.set_up",
  title: { en: "Turn on production requests", ja: "製造依頼を有効にする" },
  description:
    "Turn on production requests for the shop, as an owner or admin does one time with Set up production requests on the Production requests page. It takes no input. " +
    "After it, staff and production_request_create can ask the kitchen to make a product. It makes no request, bakes nothing and changes no stock. A shop that has the list already does not change.",
  input: Type.Object({}, { additionalProperties: false }),
  outcome: turnedOn,
  refusals: {},
  subject: () => ({ type: "commerce_list", id: PRODUCTION_LIST }),
  authority: {
    capability: CAPABILITY_KEYS.commerceStockRequestChange,
    // The page shows this step to an owner or an admin only.
    role: "admin",
    readRole: "viewer",
  },
  content: CONTENT,
  // No step turns the list off again, and the Stock pages change with it.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "production_requests_read",
  card: (context: OperationCardContext<Env>) =>
    turnOnCard(context, PRODUCTION_LIST, LABELS.productionRequests),
  say: {
    en: ({ changed }) =>
      changed
        ? "Production requests are on."
        : "Production requests were on already.",
    ja: ({ changed }) =>
      changed ? "製造依頼を有効にしました。" : "製造依頼はすでに有効です。",
  },
  run: async (
    context: OperationContext<Env>,
  ): Promise<OperationRun<Readonly<{ changed: boolean }>, never>> => {
    const plane = await operationEntityPlane(context);
    if (plane === null) return { kind: "unavailable" };
    const on = await listIsOn(context, plane, PRODUCTION_LIST);
    if (on === null) return { kind: "unavailable" };
    if (on) return { kind: "done", outcome: { changed: false } };
    const published = await plane.client.publishProductionDemandPreset(
      shopOf(context, plane),
    );
    // The engine publishes the same list again with no change.
    if (!published.ok)
      throw new Error("Commerce did not confirm the production requests");
    sameShop(context, plane, published.value);
    await follow(context, plane);
    return { kind: "done", outcome: { changed: true } };
  },
});

const reconciled = {
  /** `inactive`: purchasing is not on, and nothing was made. */
  state: Type.Union([Type.Literal("reconciled"), Type.Literal("inactive")]),
  /** The purchase requests that the step opened, changed and closed. */
  opened: Type.Integer({ minimum: 0 }),
  updated: Type.Integer({ minimum: 0 }),
  received: Type.Integer({ minimum: 0 }),
};

type Reconciled = Readonly<{
  state: "reconciled" | "inactive";
  opened: number;
  updated: number;
  received: number;
}>;

/** Makes the purchase list again from the stock of now. */
async function reconcile(
  context: OperationContext<Env>,
  plane: Plane,
): Promise<Reconciled> {
  const answer = await plane.client.reconcilePurchasing(shopOf(context, plane));
  // A second run finds the list as the first one left it.
  if (!answer.ok) throw new Error("Commerce did not confirm the purchase list");
  sameShop(context, plane, answer.value);
  await follow(context, plane);
  return answer.value.kind === "reconciled"
    ? {
        state: "reconciled",
        opened: answer.value.opened,
        updated: answer.value.updated,
        received: answer.value.received,
      }
    : { state: "inactive", opened: 0, updated: 0, received: 0 };
}

function reconciledWords({ state, opened, updated, received }: Reconciled) {
  return {
    en:
      state === "inactive"
        ? "Purchasing is not on in this shop, so the purchase list did not change."
        : `The purchase list is up to date: ${String(opened)} new, ${String(updated)} changed, ${String(received)} arrived.`,
    ja:
      state === "inactive"
        ? "この店舗では仕入れが有効になっていないため、発注リストは変わっていません。"
        : `発注リストを更新しました。新規${String(opened)}件、変更${String(updated)}件、入荷済み${String(received)}件です。`,
  };
}

export const purchasingActivate = defineOperation({
  id: "purchasing.activate",
  title: { en: "Turn on purchasing", ja: "仕入れを有効にする" },
  description:
    "Turn on purchasing for the shop, as an admin does one time with Activate purchasing on the Suppliers page. It takes no input. " +
    "The shop then has a supplier directory and a purchase list, and the list gets one request for each item that is below its reorder point. It orders nothing and pays nothing. A shop where purchasing is on only gets its list made again.",
  input: Type.Object({}, { additionalProperties: false }),
  outcome: Type.Object(
    { changed: Type.Boolean(), ...reconciled },
    { additionalProperties: false },
  ),
  refusals: {},
  subject: () => ({ type: "commerce_list", id: PURCHASE_LIST }),
  authority: {
    capability: CAPABILITY_KEYS.commerceStockRequestChange,
    role: "admin",
    readRole: "viewer",
  },
  content: CONTENT,
  // No step turns purchasing off again.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "inventory_read",
  card: (context: OperationCardContext<Env>) =>
    turnOnCard(context, PURCHASE_LIST, LABELS.purchasing),
  say: {
    en: (outcome) =>
      outcome.changed
        ? `Purchasing is on. ${reconciledWords(outcome).en}`
        : `Purchasing was on already. ${reconciledWords(outcome).en}`,
    ja: (outcome) =>
      outcome.changed
        ? `仕入れを有効にしました。${reconciledWords(outcome).ja}`
        : `仕入れはすでに有効です。${reconciledWords(outcome).ja}`,
  },
  run: async (
    context: OperationContext<Env>,
  ): Promise<
    OperationRun<Reconciled & Readonly<{ changed: boolean }>, never>
  > => {
    const plane = await operationEntityPlane(context);
    if (plane === null) return { kind: "unavailable" };
    const on = await listIsOn(context, plane, PURCHASE_LIST);
    if (on === null) return { kind: "unavailable" };
    const published = await plane.client.publishPurchasingPreset(
      shopOf(context, plane),
    );
    if (!published.ok) {
      // A shop that had no list has none now, or has it: nobody knows.
      if (on) return { kind: "unavailable" };
      throw new Error("Commerce did not confirm the purchasing lists");
    }
    sameShop(context, plane, published.value);
    return {
      kind: "done",
      outcome: { changed: !on, ...(await reconcile(context, plane)) },
    };
  },
});

export const purchasingReconcile = defineOperation({
  id: "purchasing.reconcile",
  title: { en: "Bring the purchase list up to date", ja: "発注リストを更新" },
  description:
    "Make the purchase list again from the stock of now, as Check stock does on the Purchasing page. It takes no input. " +
    "An item below its reorder point gets a purchase request, a request whose stock changed gets the new numbers, and a request whose delivery arrived is marked as arrived. It orders nothing and pays nothing. Use it after stock changed and the person asks what to order.",
  input: Type.Object({}, { additionalProperties: false }),
  outcome: Type.Object(reconciled, { additionalProperties: false }),
  refusals: {},
  subject: () => ({ type: "commerce_list", id: PURCHASE_LIST }),
  authority: {
    capability: CAPABILITY_KEYS.commerceStockRequestChange,
    role: "operator",
    readRole: "viewer",
  },
  content: CONTENT,
  // It opens and closes purchase requests, and no step takes that back.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "inventory_read",
  card: () =>
    Promise.resolve({
      kind: "card",
      facts: [
        {
          label: LABELS.purchaseList,
          before: null,
          after: {
            en: "Made again from the stock of now",
            ja: "現在の在庫から作り直す",
          },
        },
      ],
    }),
  say: {
    en: (outcome) => reconciledWords(outcome).en,
    ja: (outcome) => reconciledWords(outcome).ja,
  },
  run: async (
    context: OperationContext<Env>,
  ): Promise<OperationRun<Reconciled, never>> => {
    const plane = await operationEntityPlane(context);
    if (plane === null) return { kind: "unavailable" };
    // A list that no request reaches before the change did not change.
    if ((await listIsOn(context, plane, PURCHASE_LIST)) === null)
      return { kind: "unavailable" };
    return { kind: "done", outcome: await reconcile(context, plane) };
  },
});

const LINK_REFUSALS = {
  ...PLACE_REFUSALS,
  production_item_not_made: {
    status: 422,
    words: {
      en: "The kitchen does not make this item. Only a finished good takes a recipe for production.",
      ja: "この品目はキッチンで作るものではありません。製造用のレシピを紐付けられるのは完成品だけです。",
    },
    agent:
      "inventory_read gives the category of each item. Tell the person. Do not call the tool again in this turn.",
  },
  production_recipe_not_usable: {
    status: 422,
    words: {
      en: "That recipe cannot make this item: it is not active, it makes no stock, or it counts in another unit.",
      ja: "そのレシピではこの品目を作れません。有効でないか、在庫を作らないか、単位が異なります。",
    },
    agent:
      "recipe_read shows each recipe with its yield. Give the recipeId of an active recipe whose yield has the unit of the item.",
  },
  production_recipe_linked: {
    status: 409,
    words: {
      en: "The item has that recipe already.",
      ja: "この品目にはすでにそのレシピがあります。",
    },
    agent: "Tell the person. Nothing changed.",
  },
  production_recipe_refused: {
    status: 422,
    words: {
      en: "The shop refused this recipe for the item. Nothing changed.",
      ja: "この品目へのレシピの紐付けは受け付けられませんでした。変更していません。",
    },
    agent:
      "The detail gives the code of the shop. Tell the person. Do not call the tool again in this turn.",
  },
} as const;

type LinkRefusal = keyof typeof LINK_REFUSALS;

type LinkInput = Readonly<{
  inventoryItemId: string;
  locationId: string | null;
  recipeId: string;
}>;

/** The item, the recipe to copy and the name of the copy, from the records of now. */
async function planLink(context: OperationCardContext<Env>, input: LinkInput) {
  const shop = await operationShop(context);
  if (shop === null) return null;
  const place = placeOf(shop.snapshot, input);
  if (place.kind === "refused") return place;
  const { item, location } = place;
  if (item.category !== "finished_good")
    return refused("production_item_not_made");
  const recipes = shop.snapshot.foodService.resources.recipeRevisions;
  const source = recipes
    .filter(
      (recipe) =>
        String(recipe.recipeId) === input.recipeId &&
        recipe.lifecycle.state === "active" &&
        recipe.output.kind === "stocked" &&
        recipe.output.yieldQuantity.unit === item.baseUnit,
    )
    .reduce<(typeof recipes)[number] | null>(
      (latest, each) =>
        latest === null || each.revision > latest.revision ? each : latest,
      null,
    );
  if (source === null || source.output.kind !== "stocked")
    return refused("production_recipe_not_usable", { unit: item.baseUnit });
  if (source.output.inventoryItemId === item.id)
    return refused("production_recipe_linked");
  return {
    kind: "planned",
    shop,
    item,
    location,
    source,
    yieldQuantity: source.output.yieldQuantity,
    name: `${source.name} · ${item.name}`,
  } as const;
}

export const productionRecipeLink = defineOperation({
  id: "production_recipe.link",
  title: {
    en: "Give a product a recipe for production",
    ja: "製造用のレシピを商品に紐付ける",
  },
  description:
    "Give a finished good a recipe that makes it, as Link recipe does in the Request production dialog of the Stock page. " +
    "Give inventoryItemId and locationId from inventory_read; locationId can be null when the shop keeps the item at one location. recipeId names an active recipe of recipe_read whose yield has the unit of the item. " +
    "The shop gets a new recipe with the same ingredients that makes this item; the recipe that you named does not change. After it, production_request_create works for the item. It bakes nothing and changes no stock.",
  input: Type.Object(
    {
      inventoryItemId: Type.String({ pattern: RECORD_ID }),
      locationId: orNull(Type.String({ pattern: RECORD_ID })),
      recipeId: Type.String({ pattern: RECORD_ID }),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      recipeId: Type.String({ pattern: RECORD_ID }),
      inventoryItemId: Type.String({ pattern: RECORD_ID }),
    },
    { additionalProperties: false },
  ),
  refusals: LINK_REFUSALS,
  subject: ({ inventoryItemId }) => ({
    type: "inventory_item",
    id: inventoryItemId,
  }),
  authority: {
    capability: CAPABILITY_KEYS.commerceRecipeSave,
    role: "operator",
    readRole: "viewer",
  },
  // Three ids: the name of the new recipe comes from the records of the shop.
  content: CONTENT,
  // A recipe has no delete.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "recipe_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<LinkRefusal>> => {
    const plan = await planLink(context, input);
    if (plan === null) throw new Error("Commerce gave no records of the shop");
    if (plan.kind === "refused") return plan;
    return {
      kind: "card",
      facts: [
        written(LABELS.item, plan.item.name),
        written(LABELS.location, plan.location.name),
        written(LABELS.recipe, plan.name),
      ],
    };
  },
  say: {
    en: () => "The product has a recipe for production now.",
    ja: () => "商品に製造用のレシピを紐付けました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<
      Readonly<{ recipeId: string; inventoryItemId: string }>,
      LinkRefusal
    >
  > => {
    const plan = await planLink(context, input);
    if (plan === null) return { kind: "unavailable" };
    if (plan.kind === "refused") return plan;
    const { shop, item, source } = plan;
    const nonce = (await sha256Hex(context.key)).slice(0, 32);
    const recipeId = `recipe_link_${nonce}`;
    const saved = await shop.merchant.client.createRecipeRevision({
      merchantId: shop.merchant.merchantId,
      expectedMerchantRevision: shop.snapshot.commerce.merchantRevision,
      idempotencyKey: `recipe_link:${nonce}`,
      recipeRevision: {
        recipeId,
        name: plan.name,
        inputs: source.inputs,
        output: {
          kind: "stocked",
          inventoryItemId: item.id,
          yieldQuantity: plan.yieldQuantity,
        },
      },
    });
    // The same call again finds the recipe of the first run by its key.
    if (!saved.ok) throw new Error("Commerce did not confirm the recipe");
    if (saved.value.outcome === "rejected")
      return saved.value.error.code === "stale_merchant_revision"
        ? refused("stock_changed")
        : refused("production_recipe_refused", {
            code: saved.value.error.code,
          });
    await Promise.all([
      queueCommerceFeed(context.env, {
        organisationId: context.scope.organisationId,
        integrationAccountId: shop.merchant.integrationAccountId,
      }),
      recipeRevisionsSaved(
        context.env,
        context.scope,
        [recipeId],
        context.actor.member.userId,
      ),
    ]);
    return {
      kind: "done",
      outcome: { recipeId, inventoryItemId: String(item.id) },
    };
  },
});
