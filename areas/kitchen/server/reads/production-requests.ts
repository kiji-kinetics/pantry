import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { parseProductionRequestFields } from "@kiji-kinetics/commerce-client";
import type {
  CommerceFilter,
  Quantity,
} from "@kiji-kinetics/commerce-contracts";
import { PRODUCTION_REQUEST_STATUSES as STATUSES } from "@kiji-kinetics/commerce-contracts/records/lifecycle-states";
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
import { Type } from "typebox";
import {
  parseInventoryQuantityText,
  PRODUCTION_PLAN_ACCEPT_LIMIT,
} from "@kiji-kinetics/kitchen-control-api";
import { plannedQuantities } from "../operations/production-plan";
import { planIngredients } from "../production/plan-ingredients";
import {
  atLocation,
  inStatus,
  PRODUCTION_LIST,
  requestPage,
  type RequestPlane,
} from "../production/request-pages";
import { quantityText } from "../quantity-text";
import { openShopLists } from "./shop-lists";

const REQUESTS = 60;
const SHORT_INGREDIENTS = 40;

const QUANTITY = Type.String({ pattern: "^[0-9]+([.][0-9]+)?$" });

async function productionRequests(
  context: ReadContext<Env>,
  filter: CommerceFilter,
  limit: number,
) {
  const lists = await openShopLists(context);
  if (!lists.ok) return null;
  const plane = { merchantId: lists.merchantId, plane: lists.plane };
  if (!lists.published(PRODUCTION_LIST))
    return { plane, production: false, requests: [], more: false };
  const page = await requestPage(plane, filter, limit);
  if (page === null) return null;
  const names = new Map(
    page.entities.map(({ reference, displayName }) => [
      String(reference.entityId),
      displayName,
    ]),
  );
  const requests = page.listEntries.map(
    ({ entryId, revision, entityRef, attributeValues }) => {
      const fields = parseProductionRequestFields(attributeValues);
      const inventoryItemId = String(entityRef.entityId);
      return {
        requestId: String(entryId),
        requestRevision: Number(revision),
        inventoryItemId,
        item: names.get(inventoryItemId) ?? null,
        locationId: fields.locationId,
        recipeId: fields.recipeId,
        status: fields.status,
        quantity: fields.quantity,
        neededBy: isoTime(Date.parse(fields.neededBy)),
      };
    },
  );
  return {
    plane,
    production: true,
    requests,
    more: page.nextCursor !== null,
  };
}

export const productionRequestsRead = defineRead({
  id: "production_requests.read",
  title: { en: "Production requests", ja: "製造依頼" },
  description:
    "Read the production requests of the shop: what the kitchen is asked to make, how much, by when, and how far each one is. status requested waits for the kitchen, accepted is taken by the kitchen, scheduled has its place in the day, completed is closed. The nearest neededBy comes first. requestId is what production_request_advance takes. quantity is in the unit of the item. production false means that an owner or admin has not turned production requests on. recipe_read gives the name of a recipeId.",
  words: {
    en: "production requests, what must the kitchen make, what is the kitchen asked to bake, open production, accepted requests, scheduled production, make more, production queue",
    ja: "製造依頼、キッチンへの依頼、何を作る必要がありますか、製造の予定、受付済みの依頼、製造キュー、追加で作る",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object(
    { status: oneOf(["all", ...STATUSES]) },
    { additionalProperties: false },
  ),
  subject: () => ({ type: "production_requests", id: null }),
  view: Type.Object({
    production: Type.Boolean(),
    ...boundedList(
      "requests",
      Type.Object({
        requestId: RECORD_ID,
        inventoryItemId: RECORD_ID,
        item: orNull(writtenText("member", 160)),
        locationId: RECORD_ID,
        recipeId: RECORD_ID,
        status: oneOf(STATUSES),
        quantity: Type.Number(),
        unit: writtenText("member", 40),
        neededBy: ISO_TIME,
      }),
      REQUESTS,
    ),
  }),
  run: async (context: ReadContext<Env>, input) => {
    const page = await productionRequests(
      context,
      input.status === "all" ? { kind: "all" } : inStatus(input.status),
      REQUESTS,
    );
    if (page === null) return { kind: "unavailable" };
    const requests = page.requests.map(
      ({
        requestId,
        inventoryItemId,
        item,
        locationId,
        recipeId,
        status,
        quantity,
        neededBy,
      }) => ({
        requestId,
        inventoryItemId,
        item,
        locationId,
        recipeId,
        status,
        neededBy,
        quantity: quantity.amount / 10 ** quantity.scale,
        unit: quantity.unit,
      }),
    );
    return {
      kind: "found",
      view: { production: page.production, requests, more: page.more },
    };
  },
});

function plannedOr(requested: Quantity, planned: string | undefined): Quantity {
  return planned === undefined
    ? requested
    : parseInventoryQuantityText(planned, requested.unit);
}

async function ingredientsOf(
  context: ReadContext<Env>,
  plane: RequestPlane,
  locationId: string,
  planned: Parameters<typeof planIngredients>[2],
  morePlanned: boolean,
) {
  const merchant = await openMemberMerchant(context.env, readerOf(context));
  if (!merchant.ok) return null;
  const snapshot = await merchant.value.client.readStockSnapshot(
    plane.merchantId,
  );
  if (!snapshot.ok) return null;
  const counted = await planIngredients(
    { ...plane, snapshot: snapshot.value },
    locationId,
    planned,
  );
  return counted === null
    ? null
    : {
        checked: counted.checked,
        countedAll: counted.countedAll && !morePlanned,
        short: counted.short.slice(0, SHORT_INGREDIENTS),
        more: counted.short.length > SHORT_INGREDIENTS,
      };
}

export const productionPlanRead = defineRead({
  id: "production_plan.read",
  title: { en: "Production plan", ja: "製造計画" },
  description:
    "Read the waiting requests and shared planned quantities at one location. Use the requestId and requestRevision of each line for production_plan_accept. If more is true, this is only part of the plan. " +
    "ingredients adds up what these requests in their planned quantities, and the accepted and scheduled requests of the location, take from its stock together, in whole batches: short names each ingredient that the stock does not cover (needed, inStock, null when the location has no stock record of it, and missing), and checked is how many ingredients were compared. " +
    "countedAll false: a request has no stocked recipe or there are more requests than this read counts, so more can be short. ingredients null: the stock could not be read.",
  sousChefNote:
    "Name each ingredient in short to the person, with the missing quantity, before you propose to accept the plan.",
  words: {
    en: "production plan, planned quantities, how much to make, review before accepting, do we have enough ingredients for the plan, what is short for tomorrow's production",
    ja: "製造計画、予定数量、製造数、受付前の確認、計画の材料は足りるか、明日の製造で足りない材料",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object(
    { locationId: RECORD_ID },
    { additionalProperties: false },
  ),
  subject: ({ locationId }) => ({ type: "production_plan", id: locationId }),
  view: Type.Object({
    locationId: RECORD_ID,
    ...boundedList(
      "requests",
      Type.Object({
        requestId: RECORD_ID,
        requestRevision: Type.Integer({ minimum: 1 }),
        inventoryItemId: RECORD_ID,
        itemName: orNull(writtenText("member", 160)),
        recipeId: RECORD_ID,
        requestedQuantity: QUANTITY,
        plannedQuantity: orNull(QUANTITY),
        unit: writtenText("member", 40),
        neededBy: ISO_TIME,
      }),
      PRODUCTION_PLAN_ACCEPT_LIMIT,
    ),
    ingredients: orNull(
      Type.Object({
        checked: Type.Integer({ minimum: 0 }),
        countedAll: Type.Boolean(),
        ...boundedList(
          "short",
          Type.Object({
            inventoryItemId: RECORD_ID,
            item: writtenText("member", 160),
            unit: writtenText("member", 40),
            needed: QUANTITY,
            inStock: orNull(QUANTITY),
            missing: QUANTITY,
          }),
          SHORT_INGREDIENTS,
        ),
      }),
    ),
  }),
  run: async (context: ReadContext<Env>, { locationId }) => {
    const page = await productionRequests(
      context,
      atLocation(locationId, ["requested"]),
      PRODUCTION_PLAN_ACCEPT_LIMIT,
    );
    if (page === null) return { kind: "unavailable" };
    const planned = await plannedQuantities(context, locationId);
    const requests = page.requests.map((line) => ({
      requestId: line.requestId,
      requestRevision: line.requestRevision,
      inventoryItemId: line.inventoryItemId,
      itemName: line.item,
      recipeId: line.recipeId,
      requestedQuantity: quantityText(line.quantity),
      plannedQuantity: planned.get(line.requestId) ?? null,
      unit: line.quantity.unit,
      neededBy: line.neededBy,
    }));
    return {
      kind: "found",
      view: {
        locationId,
        requests,
        more: page.more,
        ingredients: await ingredientsOf(
          context,
          page.plane,
          locationId,
          page.requests.map(({ requestId, recipeId, quantity }) => ({
            recipeId,
            quantity: plannedOr(quantity, planned.get(requestId)),
          })),
          page.more,
        ),
      },
    };
  },
});
