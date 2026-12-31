import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { queueCommerceFeed } from "@kiji-kinetics/area-commerce-contract/server/feed-read";
import {
  commerceListEntryPatchCommand,
  productionRequestCreateCommand,
} from "@kiji-kinetics/area-commerce-contract/server/list-entry-commands";
import {
  operationEntityPlane,
  operationShop,
  type OperationShop,
} from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { inventoryQuantity } from "@kiji-kinetics/area-kitchen-contract/server/inventory-overview";
import {
  parseListEntryReadRequest,
  parseProductionRequestFields,
  productionRequestAttributes,
  purchaseRequestAttributeValues,
} from "@kiji-kinetics/commerce-client";
import type {
  CommerceEntityPlaneError,
  CommerceListEntry,
} from "@kiji-kinetics/commerce-contracts";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  ProductionRequestAdvanceInput,
  ProductionRequestCreateInput,
  PurchaseRequestUpdateInput,
} from "@kiji-kinetics/kitchen-control-api";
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
import { sha256Hex } from "@kiji-kinetics/std";
import { Type } from "typebox";
import { listEntryText } from "../purchasing/purchasing-lists";
import {
  DECIMAL,
  NONE,
  PLACE_LABELS,
  PLACE_REFUSALS,
  PURCHASING_INACTIVE,
  RECORD_ID,
  STOCK_CONTENT,
  TIME,
  placeOf,
  quantityOf,
  timeOf,
  written,
} from "./stock-parts";

/**
 * The requests of the Stock pages, as operations (FND-12): a production
 * request, its next step, and the order of a purchase request. A caller names
 * the item, the request and the values as a person does. The step reads the
 * position, the recipe, the list and each revision from the records of now.
 * Each one is an entry of a list of the shop (COM-05).
 */

export const PRODUCTION_LIST = "production_requests";
const PURCHASE_LIST = "replenishment_queue";

const AUTHORITY = {
  capability: CAPABILITY_KEYS.commerceStockRequestChange,
  role: "operator",
  readRole: "viewer",
} as const;

const REQUEST_REFUSALS = {
  request_changed: {
    status: 409,
    words: {
      en: "The request changed at that moment. Nothing was saved. Look at it and try again.",
      ja: "ちょうど依頼が変わったため、保存していません。確認して、もう一度お試しください。",
    },
    agent:
      "Read the request again, tell the person what it is now, then call the tool one more time if the person still wants the change.",
  },
  request_refused: {
    status: 422,
    words: {
      en: "The shop refused this change of the request.",
      ja: "この依頼の変更は記録できません。",
    },
    agent:
      "Explain the refusal. Retry once only if the shop code identifies a field you can correct from the request.",
  },
} as const;

const PRODUCTION_NOT_SET_UP = {
  status: 409,
  words: {
    en: "Production requests are not on in this shop. An owner or admin turns them on from the Production requests page.",
    ja: "この店舗では製造依頼が有効になっていません。オーナーまたは管理者が「製造依頼」ページで有効にします。",
  },
  agent:
    "Tell the person how to turn on production requests. Continue with other requests.",
} as const;

const LABELS = {
  ...PLACE_LABELS,
  quantity: { en: "Quantity", ja: "数量" },
  neededBy: { en: "Needed by", ja: "必要な日時" },
  recipe: { en: "Recipe", ja: "レシピ" },
  status: { en: "Status", ja: "状態" },
  orderedBy: { en: "Ordered by", ja: "発注した人" },
  delivery: { en: "Expected delivery", ja: "納品予定" },
  notes: { en: "Notes", ja: "メモ" },
} as const satisfies Readonly<Record<string, Words>>;

const PRODUCTION_STATUS = {
  requested: { en: "requested", ja: "依頼済み" },
  accepted: { en: "accepted", ja: "受付済み" },
  scheduled: { en: "scheduled", ja: "予定済み" },
} as const satisfies Readonly<Record<string, Words>>;

const PURCHASE_STATUS = {
  needs_review: { en: "to order", ja: "未発注" },
  requested: { en: "ordered", ja: "発注済み" },
  expected: {
    en: "ordered, with a delivery day",
    ja: "発注済み（納品日あり）",
  },
  late: { en: "late", ja: "遅延" },
  partial: { en: "arrived in part", ja: "一部入荷" },
  received: { en: "arrived", ja: "入荷済み" },
} as const satisfies Readonly<Record<string, Words>>;

type Plane = NonNullable<Awaited<ReturnType<typeof operationEntityPlane>>>;

/** The shop and its lists for one step. */
export type Desk = Readonly<{ shop: OperationShop; plane: Plane }>;

/** Null: the Organisation has no merchant, or Commerce gave no answer. */
export async function openDesk(
  context: OperationCardContext<Env>,
): Promise<Desk | null> {
  const [shop, plane] = await Promise.all([
    operationShop(context),
    operationEntityPlane(context),
  ]);
  return shop === null || plane === null ? null : { shop, plane };
}

/**
 * The list as the shop published it. "off": the shop has not turned the list
 * on. Null: Commerce gave no answer.
 */
async function publishedList(
  context: OperationCardContext<Env>,
  { plane }: Desk,
  listId: string,
) {
  const metadata = await plane.client.publishedResourceMetadata({
    kind: "enumerate",
    organisationId: String(context.scope.organisationId),
    merchantId: plane.merchantId,
  });
  if (!metadata.ok || metadata.value.kind !== "enumerated") return null;
  return (
    metadata.value.lists.find((list) => list.listId === listId) ??
    ("off" as const)
  );
}

type Entry = Readonly<{ entry: CommerceListEntry; listRevision: number }>;

/** "missing": the list has no entry with the id. Null: no answer. */
export async function entryOf(
  { plane }: Desk,
  listId: string,
  entryId: string,
): Promise<Entry | "missing" | null> {
  const read = await plane.client.readListEntry(
    parseListEntryReadRequest({
      merchantId: plane.merchantId,
      listId,
      entryId,
    }),
  );
  if (!read.ok) return null;
  return read.value.kind === "missing"
    ? "missing"
    : {
        entry: read.value.entry,
        listRevision: Number(read.value.listRevision),
      };
}

/** What each command of a step names. */
function commandScope(
  context: OperationContext<Env>,
  { shop, plane }: Desk,
  nonce: string,
  listRevision: number,
) {
  return {
    organisationId: String(context.scope.organisationId),
    merchantId: plane.merchantId,
    principalId: String(context.actor.member.personId),
    commandId: `request:${nonce}`,
    merchantRevision: shop.snapshot.commerce.merchantRevision,
    listRevision,
  };
}

type Rejection = CommerceEntityPlaneError;

/**
 * Sends one command. An engine that gives no answer possibly made the
 * change, so the end is not known: the error tells the gate so, and the same
 * call again finds what the first run made.
 */
async function send(
  context: OperationContext<Env>,
  { plane }: Desk,
  command: Parameters<Plane["client"]["command"]>[0],
  what: string,
): Promise<Rejection | null> {
  const result = await plane.client.command(command);
  if (!result.ok) throw new Error(`Commerce did not confirm ${what}`);
  if (result.value.status !== "accepted") return result.value.error;
  // The open pages and the projections follow at once.
  await queueCommerceFeed(context.env, {
    organisationId: context.scope.organisationId,
    integrationAccountId: plane.integrationAccountId,
  });
  return null;
}

/** The refusal of the engine in the words of the operation. */
function rejected(
  error: Rejection,
): OperationRefused<keyof typeof REQUEST_REFUSALS> {
  if (error.code === "revision_conflict") return refused("request_changed");
  return refused(
    "request_refused",
    error.code === "invalid_attribute_value"
      ? { code: error.code, attributeId: error.attributeId }
      : { code: error.code },
  );
}

export function itemName({ shop }: Desk, inventoryItemId: string): string {
  return (
    shop.snapshot.commerce.resources.inventoryItems.find(
      ({ id }) => id === inventoryItemId,
    )?.name ?? inventoryItemId
  );
}

function statusWords(
  words: Readonly<Record<string, Words>>,
  status: string,
): Words | string {
  return words[status] ?? status;
}

// ---------------------------------------------------------------------------
// A production request
// ---------------------------------------------------------------------------

const CREATE_REFUSALS = {
  ...PLACE_REFUSALS,
  ...REQUEST_REFUSALS,
  production_not_set_up: PRODUCTION_NOT_SET_UP,
  production_item_not_made: {
    status: 422,
    words: {
      en: "The kitchen does not make this item. Only a finished good takes a production request.",
      ja: "この品目はキッチンで作るものではありません。製造依頼ができるのは完成品だけです。",
    },
    agent:
      "inventory_read gives the category of each item. Tell the person. For an ingredient the shop orders from a supplier.",
  },
  production_recipe_missing: {
    status: 409,
    words: {
      en: "This item has no active recipe that makes it. Link a recipe to it on the Products page.",
      ja: "この品目を作る有効なレシピがありません。「商品」ページでレシピを紐付けてください。",
    },
    agent:
      "Tell the person. If the call named a recipeId, the detail lists the recipes that make the item.",
  },
  production_recipe_needed: {
    status: 422,
    words: {
      en: "More than one active recipe makes this item. Name the recipe.",
      ja: "この品目を作る有効なレシピが複数あります。レシピを指定してください。",
    },
    agent:
      "The detail lists the recipe ids. recipe_read shows their names. Ask the person which one, and give recipeId.",
  },
} as const;

type CreateRefusal = keyof typeof CREATE_REFUSALS;

const createOutcome = Type.Object(
  {
    requestId: Type.String({ pattern: RECORD_ID }),
    inventoryItemId: Type.String({ pattern: RECORD_ID }),
    locationId: Type.String({ pattern: RECORD_ID }),
    recipeId: Type.String({ pattern: RECORD_ID }),
  },
  { additionalProperties: false },
);

type CreateOutcome = Readonly<{
  requestId: string;
  inventoryItemId: string;
  locationId: string;
  recipeId: string;
}>;

/** The request as the records of now allow it, with its card. */
function planCreate({ shop }: Desk, input: ProductionRequestCreateInput) {
  const place = placeOf(shop.snapshot, input);
  if (place.kind === "refused") return place;
  const { item, location } = place;
  if (item.category !== "finished_good")
    return refused("production_item_not_made");
  const quantity = quantityOf(input.quantity, item, false);
  if ("kind" in quantity) return quantity;
  const neededBy = timeOf(input.neededBy);
  if (neededBy === null) return refused("stock_time_invalid");
  const makes = shop.snapshot.foodService.resources.recipeRevisions.filter(
    (recipe) =>
      recipe.lifecycle.state === "active" &&
      recipe.output.kind === "stocked" &&
      recipe.output.inventoryItemId === item.id &&
      recipe.output.yieldQuantity.unit === item.baseUnit,
  );
  const recipeIds = [...new Set(makes.map(({ recipeId }) => String(recipeId)))];
  const named =
    input.recipeId === null
      ? makes
      : makes.filter(({ recipeId }) => String(recipeId) === input.recipeId);
  if (named.length === 0)
    return refused("production_recipe_missing", { recipeIds });
  if (input.recipeId === null && recipeIds.length > 1)
    return refused("production_recipe_needed", { recipeIds });
  const recipe = named.reduce((latest, candidate) =>
    candidate.revision > latest.revision ? candidate : latest,
  );
  return {
    kind: "planned",
    item,
    location,
    quantity,
    neededBy,
    recipe,
    facts: [
      written(LABELS.item, item.name),
      written(LABELS.location, location.name),
      {
        label: LABELS.quantity,
        before: null,
        after: inventoryQuantity(quantity),
      },
      { label: LABELS.neededBy, before: null, after: input.neededBy },
      written(LABELS.recipe, recipe.name),
    ] satisfies readonly OperationFact[],
  } as const;
}

export const productionRequestCreate = defineOperation({
  id: "production_request.create",
  title: { en: "Ask the kitchen to make a product", ja: "製造を依頼" },
  description:
    "Ask the kitchen to make a finished good, as staff do with Request production on the Stock page. " +
    "Give inventoryItemId and locationId from inventory_read; locationId can be null when the shop keeps the item at one location. " +
    'quantity is a decimal number as text, in the unit of the item in inventory_read: 24 pieces is "24". ' +
    "neededBy is the moment that the product must be ready, with the offset of the shop, such as 2027-06-30T07:00:00+09:00. " +
    "recipeId is null, unless the item has more than one recipe and the person named one. " +
    "The request starts as requested: the kitchen accepts and schedules it with production_request_advance, or production_plan_accept accepts each request of a location. It bakes nothing and changes no stock.",
  input: Type.Unsafe<ProductionRequestCreateInput>({
    type: "object",
    properties: {
      inventoryItemId: { type: "string", pattern: RECORD_ID },
      locationId: { type: ["string", "null"], pattern: RECORD_ID },
      quantity: { type: "string", pattern: DECIMAL },
      neededBy: { type: "string", pattern: TIME },
      recipeId: { type: ["string", "null"], pattern: RECORD_ID },
    },
    required: [
      "inventoryItemId",
      "locationId",
      "quantity",
      "neededBy",
      "recipeId",
    ],
    additionalProperties: false,
  }),
  outcome: createOutcome,
  refusals: CREATE_REFUSALS,
  subject: (_, outcome: CreateOutcome | null) => ({
    type: "production_request",
    id: outcome?.requestId ?? null,
  }),
  authority: AUTHORITY,
  content: STOCK_CONTENT,
  // The kitchen plans its day from the requests, and no step takes one back.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "production_requests_read",
  next: "The request waits for the kitchen: it is not accepted yet. production_request_advance accepts this one, and production_plan_accept accepts each request of a location with its planned quantity. The person answers the card of each.",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<CreateRefusal>> => {
    const desk = await openDesk(context);
    const list =
      desk === null
        ? null
        : await publishedList(context, desk, PRODUCTION_LIST);
    if (desk === null || list === null)
      throw new Error("Commerce gave no production requests");
    if (list === "off") return refused("production_not_set_up");
    const planned = planCreate(desk, input);
    return planned.kind === "refused"
      ? planned
      : { kind: "card", facts: planned.facts };
  },
  say: {
    en: () => "The production request is with the kitchen.",
    ja: () => "製造依頼をキッチンに送りました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<CreateOutcome, CreateRefusal>> => {
    const desk = await openDesk(context);
    if (desk === null) return { kind: "unavailable" };
    const list = await publishedList(context, desk, PRODUCTION_LIST);
    if (list === null) return { kind: "unavailable" };
    if (list === "off") return refused("production_not_set_up");
    const nonce = (await sha256Hex(context.key)).slice(0, 32);
    // The key names the request, so a second run of the call finds it.
    const requestId = `production_request_${nonce}`;
    const made = await entryOf(desk, PRODUCTION_LIST, requestId);
    if (made === null) return { kind: "unavailable" };
    if (made !== "missing") {
      const fields = parseProductionRequestFields(made.entry.attributeValues);
      return {
        kind: "done",
        outcome: {
          requestId,
          inventoryItemId: String(made.entry.entityRef.entityId),
          locationId: fields.locationId,
          recipeId: fields.recipeId,
        },
      };
    }
    const planned = planCreate(desk, input);
    if (planned.kind === "refused") return planned;
    const { item, location, recipe } = planned;
    const rejection = await send(
      context,
      desk,
      productionRequestCreateCommand({
        ...commandScope(context, desk, nonce, Number(list.publishedRevision)),
        entryId: requestId,
        inventoryItemId: item.id,
        fields: {
          status: "requested",
          recipeId: String(recipe.recipeId),
          recipeRevision: recipe.revision,
          locationId: location.id,
          quantity: planned.quantity,
          neededBy: planned.neededBy,
        },
      }),
      "a production request",
    );
    return rejection === null
      ? {
          kind: "done",
          outcome: {
            requestId,
            inventoryItemId: item.id,
            locationId: location.id,
            recipeId: String(recipe.recipeId),
          },
        }
      : rejected(rejection);
  },
});

// ---------------------------------------------------------------------------
// The next step of a production request
// ---------------------------------------------------------------------------

const ADVANCE_REFUSALS = {
  ...REQUEST_REFUSALS,
  production_not_set_up: PRODUCTION_NOT_SET_UP,
  production_request_not_found: {
    status: 404,
    words: {
      en: "The shop has no production request with that id.",
      ja: "そのIDの製造依頼はありません。",
    },
    agent: "Call production_requests_read, and give a requestId from it.",
  },
  production_request_step: {
    status: 409,
    words: {
      en: "This production request cannot take that step. A requested one is accepted, and an accepted one is scheduled.",
      ja: "この製造依頼は、その状態に進めません。依頼済みは受付へ、受付済みは予定へ進みます。",
    },
    agent:
      "The detail gives the status of now. Tell the person. To schedule a requested one, accept it first with a call of its own.",
  },
} as const;

type AdvanceRefusal = keyof typeof ADVANCE_REFUSALS;

type AdvanceOutcome = Readonly<{
  requestId: string;
  status: "accepted" | "scheduled";
  /** False: the request had the status already. */
  changed: boolean;
}>;

/** The request of now and what the step does to it. */
async function planAdvance(desk: Desk, input: ProductionRequestAdvanceInput) {
  const read = await entryOf(desk, PRODUCTION_LIST, input.requestId);
  if (read === null) return null;
  if (read === "missing") return refused("production_request_not_found");
  const fields = parseProductionRequestFields(read.entry.attributeValues);
  const revision = Number(read.entry.revision);
  const item = itemName(desk, String(read.entry.entityRef.entityId));
  const facts = [
    written(LABELS.item, item),
    {
      label: LABELS.quantity,
      before: inventoryQuantity(fields.quantity),
      after: inventoryQuantity(fields.quantity),
    },
    {
      label: LABELS.status,
      before: statusWords(PRODUCTION_STATUS, fields.status),
      after: statusWords(PRODUCTION_STATUS, input.status),
    },
  ] satisfies readonly OperationFact[];
  if (fields.status === input.status)
    return {
      kind: "unchanged",
      facts,
      outcome: {
        requestId: input.requestId,
        status: input.status,
        changed: false,
      },
    } as const;
  if (
    fields.status !== (input.status === "accepted" ? "requested" : "accepted")
  )
    return refused("production_request_step", { status: fields.status });
  if (input.expectedRevision !== null && input.expectedRevision !== revision)
    return refused("request_changed", { revision });
  return { kind: "planned", read, fields, revision, facts } as const;
}

export const productionRequestAdvance = defineOperation({
  id: "production_request.advance",
  title: {
    en: "Accept or schedule a production request",
    ja: "製造依頼を進める",
  },
  description:
    "Move a production request one step, as the kitchen does on the Production requests page: status accepted for a requested one, status scheduled for an accepted one. " +
    "Give requestId from production_requests_read. expectedRevision is null. " +
    "One call moves one request one step. It bakes nothing and changes no stock.",
  input: Type.Unsafe<ProductionRequestAdvanceInput>({
    type: "object",
    properties: {
      requestId: { type: "string", pattern: RECORD_ID },
      status: { type: "string", enum: ["accepted", "scheduled"] },
      expectedRevision: { type: ["integer", "null"], minimum: 1 },
    },
    required: ["requestId", "status", "expectedRevision"],
    additionalProperties: false,
  }),
  outcome: Type.Object(
    {
      requestId: Type.String({ pattern: RECORD_ID }),
      status: Type.Unsafe<AdvanceOutcome["status"]>({
        type: "string",
        enum: ["accepted", "scheduled"],
      }),
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: ADVANCE_REFUSALS,
  subject: ({ requestId }) => ({ type: "production_request", id: requestId }),
  authority: AUTHORITY,
  // An id and a status: the input holds no text.
  content: { ...STOCK_CONTENT, readers: "asker" },
  // The kitchen plans its day from an accepted request, and no step takes
  // the acceptance back.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "production_requests_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<AdvanceRefusal, AdvanceOutcome>> => {
    const desk = await openDesk(context);
    const planned = desk === null ? null : await planAdvance(desk, input);
    if (planned === null)
      throw new Error("Commerce gave no production request");
    if (planned.kind !== "planned") return planned;
    return { kind: "card", facts: planned.facts };
  },
  say: {
    en: ({ status, changed }) =>
      changed
        ? `The production request is ${status}.`
        : `The production request was ${status} already.`,
    ja: ({ status, changed }) =>
      `製造依頼は${changed ? "" : "すでに"}${PRODUCTION_STATUS[status].ja}です。`,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<AdvanceOutcome, AdvanceRefusal>> => {
    const desk = await openDesk(context);
    if (desk === null) return { kind: "unavailable" };
    const planned = await planAdvance(desk, input);
    if (planned === null) return { kind: "unavailable" };
    if (planned.kind === "refused") return planned;
    if (planned.kind === "unchanged")
      return { kind: "done", outcome: planned.outcome };
    const { read, fields, revision } = planned;
    const nonce = (await sha256Hex(context.key)).slice(0, 32);
    const rejection = await send(
      context,
      desk,
      commerceListEntryPatchCommand({
        ...commandScope(context, desk, nonce, read.listRevision),
        listId: PRODUCTION_LIST,
        entryId: input.requestId,
        entryRevision: revision,
        attributeValues: productionRequestAttributes({
          ...fields,
          status: input.status,
        }),
      }),
      "the step of a production request",
    );
    if (rejection === null)
      return {
        kind: "done",
        outcome: {
          requestId: input.requestId,
          status: input.status,
          changed: true,
        },
      };
    return rejection.code === "invalid_attribute_value" &&
      rejection.attributeId === "status"
      ? refused("production_request_step", { status: fields.status })
      : rejected(rejection);
  },
});

// ---------------------------------------------------------------------------
// The order of a purchase request
// ---------------------------------------------------------------------------

const UPDATE_REFUSALS = {
  ...REQUEST_REFUSALS,
  purchasing_inactive: PURCHASING_INACTIVE,
  stock_time_invalid: PLACE_REFUSALS.stock_time_invalid,
  purchase_request_not_found: {
    status: 404,
    words: {
      en: "The shop has no purchase request with that id.",
      ja: "そのIDの発注依頼はありません。",
    },
    agent:
      "Call stock_deliveries_read with of open: its deliveryId is the requestId. needs_me_read lists the ones that wait for an order.",
  },
  purchase_request_step: {
    status: 409,
    words: {
      en: "This purchase request cannot take an order now. Its delivery arrived, or the delivery day is in the past.",
      ja: "この発注依頼は、いま発注を記録できません。入荷済みか、納品日が過去の日付です。",
    },
    agent:
      "The detail gives the status of now. Tell the person. A delivery day must be in the future.",
  },
} as const;

type UpdateRefusal = keyof typeof UPDATE_REFUSALS;

type UpdateOutcome = Readonly<{
  requestId: string;
  status: "requested" | "expected";
  /** False: the request had these values already. */
  changed: boolean;
}>;

function entryMoment(entry: CommerceListEntry, attributeId: string) {
  const value = entry.attributeValues.find(
    (attribute) => String(attribute.attributeId) === attributeId,
  )?.value;
  return value?.kind === "timestamp" ? timeOf(String(value.value)) : null;
}

function entryStatus(entry: CommerceListEntry): string | null {
  const value = entry.attributeValues.find(
    (attribute) => String(attribute.attributeId) === "status",
  )?.value;
  return value?.kind === "status" ? String(value.value) : null;
}

/** A text that a person may leave empty: null with no characters. */
function textOrNull(value: string | null): string | null {
  const text = value?.trim() ?? "";
  return text === "" ? null : text;
}

/** The purchase request of now and the values after the order. */
async function planUpdate(
  context: OperationCardContext<Env>,
  desk: Desk,
  input: PurchaseRequestUpdateInput,
) {
  const list = await publishedList(context, desk, PURCHASE_LIST);
  if (list === null) return null;
  if (list === "off") return refused("purchasing_inactive");
  const read = await entryOf(desk, PURCHASE_LIST, input.requestId);
  if (read === null) return null;
  if (read === "missing") return refused("purchase_request_not_found");
  const { entry } = read;
  const expectedDeliveryAt =
    input.expectedDeliveryAt === null ? null : timeOf(input.expectedDeliveryAt);
  if (input.expectedDeliveryAt !== null && expectedDeliveryAt === null)
    return refused("stock_time_invalid");
  const owner = input.owner.trim();
  const notes = textOrNull(input.notes);
  const status = expectedDeliveryAt === null ? "requested" : "expected";
  const before = {
    owner: textOrNull(listEntryText(entry.attributeValues, "owner")),
    expectedDeliveryAt: entryMoment(entry, "expected_delivery_at"),
    notes: textOrNull(listEntryText(entry.attributeValues, "notes")),
    status: entryStatus(entry),
  };
  const revision = Number(entry.revision);
  const item = itemName(
    desk,
    listEntryText(entry.attributeValues, "inventory_item_id") ??
      String(entry.entityRef.entityId),
  );
  const facts = [
    written(LABELS.item, item),
    {
      label: LABELS.status,
      before:
        before.status === null
          ? NONE
          : statusWords(PURCHASE_STATUS, before.status),
      after: statusWords(PURCHASE_STATUS, status),
    },
    {
      label: LABELS.orderedBy,
      before: before.owner ?? NONE,
      after: owner,
      written: true,
    },
    {
      label: LABELS.delivery,
      before: before.expectedDeliveryAt ?? NONE,
      after: input.expectedDeliveryAt ?? NONE,
    },
    {
      label: LABELS.notes,
      before: before.notes ?? NONE,
      after: notes ?? NONE,
      written: true,
    },
  ] satisfies readonly OperationFact[];
  if (
    before.status === status &&
    before.owner === owner &&
    before.expectedDeliveryAt === expectedDeliveryAt &&
    before.notes === notes
  )
    return {
      kind: "unchanged",
      facts,
      outcome: { requestId: input.requestId, status, changed: false },
    } as const;
  if (input.expectedRevision !== null && input.expectedRevision !== revision)
    return refused("request_changed", { revision });
  return {
    kind: "planned",
    status,
    facts,
    read,
    revision,
    beforeStatus: before.status,
    listRevision: Number(list.publishedRevision),
    attributeValues: purchaseRequestAttributeValues(list, entry, {
      owner,
      // An order keeps its number. A first order takes that of its entry.
      purchaseRequestId:
        textOrNull(
          listEntryText(entry.attributeValues, "purchase_request_id"),
        ) ?? `pr-${input.requestId}`,
      expectedDeliveryAt,
      notes,
    }),
  } as const;
}

export const purchaseRequestUpdate = defineOperation({
  id: "purchase_request.update",
  title: { en: "Record an order with a supplier", ja: "発注を記録" },
  description:
    "Record that the shop ordered what a purchase request asks for, as staff do with the order form on the Purchasing page. " +
    "requestId is the deliveryId of stock_deliveries_read, or the id of a purchase in needs_me_read. " +
    "owner is the name of the person who placed the order. " +
    "expectedDeliveryAt is the moment that the supplier gave for the delivery, with the offset of the shop, such as 2027-06-30T10:00:00+09:00, or null when the supplier gave none. " +
    "notes is what the person said about the order, or null. expectedRevision is null. " +
    "It only records the order in Pantry: it sends nothing to the supplier and pays nothing. A delivery that arrived is stock_receive. " +
    "Use it only after the person said that they placed the order. To ask the person before an order, ask in words and name each purchase that waits (stock_deliveries_read, status needs_review): a card of this tool asks the supplier for nothing.",
  input: Type.Unsafe<PurchaseRequestUpdateInput>({
    type: "object",
    properties: {
      requestId: { type: "string", pattern: RECORD_ID },
      owner: textLimit({ type: "string", minLength: 1, maxLength: 256 }),
      expectedDeliveryAt: { type: ["string", "null"], pattern: TIME },
      notes: textLimit({ type: ["string", "null"], maxLength: 1000 }),
      expectedRevision: { type: ["integer", "null"], minimum: 1 },
    },
    required: [
      "requestId",
      "owner",
      "expectedDeliveryAt",
      "notes",
      "expectedRevision",
    ],
    additionalProperties: false,
  }),
  outcome: Type.Object(
    {
      requestId: Type.String({ pattern: RECORD_ID }),
      status: Type.Unsafe<UpdateOutcome["status"]>({
        type: "string",
        enum: ["requested", "expected"],
      }),
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  check: (input) => (input.owner.trim() === "" ? "request_refused" : null),
  refusals: UPDATE_REFUSALS,
  subject: ({ requestId }) => ({ type: "purchase_request", id: requestId }),
  authority: AUTHORITY,
  // The name and the notes are text that each member reads on Purchasing.
  content: STOCK_CONTENT,
  // The shop plans its deliveries from the order, and the status of a
  // request does not go back.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "stock_deliveries_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<UpdateRefusal, UpdateOutcome>> => {
    const desk = await openDesk(context);
    const planned =
      desk === null ? null : await planUpdate(context, desk, input);
    if (planned === null) throw new Error("Commerce gave no purchase request");
    if (planned.kind !== "planned") return planned;
    return { kind: "card", facts: planned.facts };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The order is recorded."
        : "The purchase request had this order already.",
    ja: ({ changed }) =>
      changed ? "発注を記録しました。" : "この発注はすでに記録されています。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<UpdateOutcome, UpdateRefusal>> => {
    const desk = await openDesk(context);
    if (desk === null) return { kind: "unavailable" };
    const planned = await planUpdate(context, desk, input);
    if (planned === null) return { kind: "unavailable" };
    if (planned.kind === "refused") return planned;
    if (planned.kind === "unchanged")
      return { kind: "done", outcome: planned.outcome };
    const nonce = (await sha256Hex(context.key)).slice(0, 32);
    const rejection = await send(
      context,
      desk,
      commerceListEntryPatchCommand({
        ...commandScope(context, desk, nonce, planned.listRevision),
        listId: PURCHASE_LIST,
        entryId: input.requestId,
        entryRevision: planned.revision,
        attributeValues: planned.attributeValues,
      }),
      "the order of a purchase request",
    );
    if (rejection === null)
      return {
        kind: "done",
        outcome: {
          requestId: input.requestId,
          status: planned.status,
          changed: true,
        },
      };
    return rejection.code === "invalid_attribute_value" &&
      rejection.attributeId === "status"
      ? refused("purchase_request_step", { status: planned.beforeStatus })
      : rejected(rejection);
  },
});
