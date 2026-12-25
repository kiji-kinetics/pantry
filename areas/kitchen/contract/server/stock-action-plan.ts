// What an agent's proposal for a production request or a purchase request
// becomes: the current records, read now, and the exact change for the
// approval card. Each refusal is in words that the agent can act on. Nothing
// changes here. A delivery, a count and an adjustment are operations
// (`areas/kitchen/server/operations/stock.ts`).
import { parseInventoryQuantityText } from "@kiji-kinetics/kitchen-control-api";
import type { Quantity } from "@kiji-kinetics/commerce-contracts";
import {
  parseListEntryReadRequest,
  parseProductionRequestFields,
  purchaseRequestAttributeValues,
  type CommerceEntityPlaneClient,
  type CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import type { CommerceListEntry } from "@kiji-kinetics/commerce-contracts";

import { StockActionRequestError } from "./stock-action";
import type {
  StockOperation,
  StockOperationAction,
} from "@kiji-kinetics/area-commerce-contract/server/stock-operations";

export type StockProposalRequest = Readonly<{
  kind:
    | "request_production"
    | "advance_production_request"
    | "update_purchase_request";
  reason: string;
  /** The position or the list entry's revision that the agent read. */
  expectedRevision: number;
  inventoryPositionId: string | null;
  entryId: string | null;
  quantity: string | null;
  recipeId: string | null;
  neededBy: string | null;
  status: "accepted" | "scheduled" | null;
  owner: string | null;
  purchaseRequestId: string | null;
  expectedDeliveryAt: string | null;
  notes: string | null;
}>;

type Observed = (
  entityType: string,
  entityId: string,
  revision: number,
) => boolean;

type PlanInput = Readonly<{
  organisationId: string;
  merchantId: string;
  snapshot: CommerceStockSnapshot;
  plane: CommerceEntityPlaneClient;
  observed: Observed;
  /** Canonical ids hold the provider id after the last colon. */
  providerId: (id: string) => string;
}>;

type Item =
  CommerceStockSnapshot["commerce"]["resources"]["inventoryItems"][number];

function refuse(words: string): never {
  throw new StockActionRequestError(words);
}

function requireField<T>(value: T | null, name: string, kind: string): T {
  if (value === null) refuse(`${kind} needs ${name}.`);
  return value;
}

function quantityOf(
  text: string | null,
  item: Item,
  kind: string,
  allowZero = false,
): Quantity {
  const value = requireField(text, "quantity", kind);
  try {
    return parseInventoryQuantityText(value, item.baseUnit, allowZero);
  } catch {
    return refuse(
      `The quantity "${value}" is not valid for ${item.name}. Give a decimal number in ${item.baseUnit}.`,
    );
  }
}

function timestamp(text: string, name: string): string {
  const parsed = Date.parse(text);
  if (!Number.isFinite(parsed))
    refuse(`${name} must be a date and time, such as 2026-11-03T06:00:00Z.`);
  return new Date(parsed).toISOString();
}

function positionContext(input: PlanInput, request: StockProposalRequest) {
  const id = requireField(
    request.inventoryPositionId,
    "inventoryPositionId",
    request.kind,
  );
  if (!input.observed("inventory_position", id, request.expectedRevision))
    refuse(
      "Read this stock position with commerce_entity_context first. Give its id and the revision that you read.",
    );
  const resources = input.snapshot.commerce.resources;
  const providerId = input.providerId(id);
  const position = resources.inventoryPositions.find(
    (candidate) => candidate.id === providerId,
  );
  if (position === undefined) refuse("This stock position no longer exists.");
  if (position.revision !== request.expectedRevision)
    refuse(
      `The stock position changed since that read: it is now at revision ${position.revision}. Read it again before you propose.`,
    );
  const item = resources.inventoryItems.find(
    (candidate) => candidate.id === position.inventoryItemId,
  );
  const location = resources.locations.find(
    (candidate) => candidate.id === position.locationId,
  );
  if (item === undefined || location === undefined)
    refuse("This stock position has no item or location.");
  return { position, item, location };
}

async function listEntry(
  input: PlanInput,
  listId: string,
  entryId: string,
): Promise<Readonly<{ entry: CommerceListEntry; listRevision: number }>> {
  const read = await input.plane.readListEntry(
    parseListEntryReadRequest({
      merchantId: input.merchantId,
      listId,
      entryId,
    }),
  );
  if (!read.ok) throw new Error("stock proposal list entry unavailable");
  if (read.value.kind === "missing")
    refuse(`List entry ${entryId} no longer exists.`);
  return {
    entry: read.value.entry,
    listRevision: Number(read.value.listRevision),
  };
}

function itemNameOf(input: PlanInput, itemId: string): string {
  return (
    input.snapshot.commerce.resources.inventoryItems.find(
      (candidate) => candidate.id === itemId,
    )?.name ?? itemId
  );
}

function attributeText(entry: CommerceListEntry, id: string): string | null {
  const value = entry.attributeValues.find(
    (attribute) => attribute.attributeId === id,
  )?.value;
  return value?.kind === "short_text" ? String(value.value) : null;
}

async function publishedList(input: PlanInput, listId: string) {
  const metadata = await input.plane.publishedResourceMetadata({
    kind: "enumerate",
    organisationId: input.organisationId,
    merchantId: input.merchantId,
  });
  if (!metadata.ok || metadata.value.kind !== "enumerated")
    throw new Error("stock proposal list metadata unavailable");
  const list = metadata.value.lists.find(
    (candidate) => candidate.listId === listId,
  );
  if (list === undefined)
    refuse(
      listId === "production_requests"
        ? "Production requests are not set up. An owner or admin turns them on from the Production requests page."
        : "Purchasing is not set up. An owner or admin turns it on from the Purchasing page.",
    );
  return list;
}

async function planProductionRequest(
  input: PlanInput,
  request: StockProposalRequest,
): Promise<StockOperation> {
  const { position, item, location } = positionContext(input, request);
  if (item.category !== "finished_good")
    refuse(
      `${item.name} is not a finished good. Only those have production requests.`,
    );
  const quantity = quantityOf(request.quantity, item, request.kind);
  const neededBy = timestamp(
    requireField(request.neededBy, "neededBy", request.kind),
    "neededBy",
  );
  const active = input.snapshot.foodService.resources.recipeRevisions.filter(
    (recipe) =>
      recipe.lifecycle.state === "active" &&
      recipe.output.kind === "stocked" &&
      recipe.output.inventoryItemId === item.id &&
      recipe.output.yieldQuantity.unit === item.baseUnit,
  );
  const named =
    request.recipeId === null
      ? active
      : active.filter((recipe) => String(recipe.recipeId) === request.recipeId);
  const recipeIds = new Set(named.map((recipe) => String(recipe.recipeId)));
  if (recipeIds.size === 0)
    refuse(
      `${item.name} has no active recipe that matches. A person links one from the Products page.`,
    );
  if (recipeIds.size > 1)
    refuse(
      `${item.name} has ${recipeIds.size} active recipes. Ask the person which recipe to use, and give recipeId.`,
    );
  const recipe = named.reduce((latest, candidate) =>
    candidate.revision > latest.revision ? candidate : latest,
  );
  const list = await publishedList(input, "production_requests");
  return {
    kind: "request_production",
    inventoryItemId: item.id,
    inventoryPositionId: position.id,
    locationId: location.id,
    itemName: item.name,
    locationName: location.name,
    recipeId: String(recipe.recipeId),
    recipeRevision: recipe.revision,
    recipeName: recipe.name,
    quantity,
    neededBy,
    listRevision: Number(list.publishedRevision),
  };
}

function observedEntry(
  input: PlanInput,
  request: StockProposalRequest,
  listId: string,
): string {
  const entryId = requireField(request.entryId, "entryId", request.kind);
  if (
    !input.observed(`list_entry:${listId}`, entryId, request.expectedRevision)
  )
    refuse(
      "Read this list entry with commerce_entity_context first. Give its entryId and the revision that you read.",
    );
  return entryId;
}

function staleEntry(entry: CommerceListEntry, expected: number): void {
  if (Number(entry.revision) !== expected)
    refuse(
      `The list entry changed since that read: it is now at revision ${Number(entry.revision)}. Read it again before you propose.`,
    );
}

async function planProductionAdvance(
  input: PlanInput,
  request: StockProposalRequest,
): Promise<StockOperation> {
  const entryId = observedEntry(input, request, "production_requests");
  const status = requireField(request.status, "status", request.kind);
  const { entry, listRevision } = await listEntry(
    input,
    "production_requests",
    entryId,
  );
  staleEntry(entry, request.expectedRevision);
  const fields = parseProductionRequestFields(entry.attributeValues);
  const from = status === "accepted" ? "requested" : "accepted";
  if (fields.status !== from)
    refuse(
      `This production request is ${fields.status}. It must be ${from} before it can become ${status}.`,
    );
  return {
    kind: "advance_production_request",
    entryId,
    expectedRevision: request.expectedRevision,
    listRevision,
    status,
    itemName: itemNameOf(input, String(entry.entityRef.entityId)),
    recipeId: fields.recipeId,
    recipeRevision: fields.recipeRevision,
    locationId: fields.locationId,
    quantity: fields.quantity,
    neededBy: fields.neededBy,
  };
}

async function planPurchaseUpdate(
  input: PlanInput,
  request: StockProposalRequest,
): Promise<StockOperation> {
  const entryId = observedEntry(input, request, "replenishment_queue");
  const owner = requireField(request.owner, "owner", request.kind);
  const purchaseRequestId = requireField(
    request.purchaseRequestId,
    "purchaseRequestId",
    request.kind,
  );
  const expectedDeliveryAt =
    request.expectedDeliveryAt === null
      ? null
      : timestamp(request.expectedDeliveryAt, "expectedDeliveryAt");
  const { entry } = await listEntry(input, "replenishment_queue", entryId);
  staleEntry(entry, request.expectedRevision);
  const list = await publishedList(input, "replenishment_queue");
  return {
    kind: "update_purchase_request",
    entryId,
    expectedRevision: request.expectedRevision,
    listRevision: Number(list.publishedRevision),
    itemName: itemNameOf(
      input,
      attributeText(entry, "inventory_item_id") ??
        String(entry.entityRef.entityId),
    ),
    owner,
    purchaseRequestId,
    expectedDeliveryAt,
    notes: request.notes,
    attributeValues: purchaseRequestAttributeValues(list, entry, {
      owner,
      purchaseRequestId,
      expectedDeliveryAt,
      notes: request.notes,
    }),
  };
}

export async function planStockOperation(
  input: PlanInput,
  request: StockProposalRequest,
): Promise<StockOperationAction> {
  const plan = (): Promise<StockOperation> | StockOperation => {
    switch (request.kind) {
      case "request_production":
        return planProductionRequest(input, request);
      case "advance_production_request":
        return planProductionAdvance(input, request);
      case "update_purchase_request":
        return planPurchaseUpdate(input, request);
    }
  };
  return {
    kind: "stock_operation",
    reason: request.reason,
    operation: await plan(),
  };
}
