import {
  parseInventoryProductionContext,
  parseInventoryQuantityText,
  parseInventoryReceiptContext,
  type InventoryProductionContext,
  type InventoryProductionPlanOutcome,
  type InventoryReceiptContext,
  type ProductionRequestAdvanceInput,
  type ProductionRequestCreateInput,
  type PurchaseRequestUpdateInput,
  type StockAdjustInput,
  type StockCountInput,
  type StockReceiveInput,
} from "@kiji-kinetics/kitchen-control-api";

import type { SupplierCreation } from "@kiji-kinetics/commerce-control-api";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import type { Quantity } from "@kiji-kinetics/commerce-contracts";
import { isRecord } from "@kiji-kinetics/std";

/**
 * The inventory pages' reads of the Platform, the paths they change, and the
 * changes of the Supplier Directory.
 */

/** The fields of the Add supplier form. The name gives the supplier its id. */
export type SupplierFields = Omit<SupplierCreation, "supplierId">;

/** Adds one supplier to the directory. */
export async function createSupplier(
  organisationId: string,
  supplier: SupplierFields,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "supplier.create",
    supplier,
    idempotencyKey,
  );
}

/**
 * Sets or clears a supplier's invoice registration number (T-number). The
 * operation takes any form that `normalizeInvoiceRegistrationNumber` takes,
 * and answers the plain form that it stored.
 */
export async function setSupplierInvoiceRegistration(
  organisationId: string,
  supplierId: string,
  invoiceRegistrationNumber: string | null,
  idempotencyKey: string,
): Promise<string | null> {
  const outcome = await requestOperation(
    organisationId,
    "supplier.invoice_registration_set",
    { supplierId, invoiceRegistrationNumber },
    idempotencyKey,
  );
  const stored = outcome.invoiceRegistrationNumber;
  if (stored !== null && typeof stored !== "string")
    throw new Error("The invoice registration number was not saved.");
  return stored;
}

/**
 * Gives the photos of a product a new order (`product_photos.arrange`). A
 * photo that the list leaves out is no longer a photo of the product.
 */
export async function arrangeProductPhotos(
  organisationId: string,
  input: Readonly<{
    productId: string;
    expectedPhotoRevision: number;
    mediaIds: readonly string[];
  }>,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "product_photos.arrange",
    input,
    idempotencyKey,
  );
}

function inventoryPath(organisationId: string, resource = ""): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/inventory${resource}`;
}

function productionPath(organisationId: string): string {
  return inventoryPath(organisationId, "/production-requests");
}

function receiptPath(organisationId: string): string {
  return inventoryPath(organisationId, "/receipts");
}

function reconciliationPath(organisationId: string): string {
  return inventoryPath(organisationId, "/reconciliations");
}

/** Records one delivery of one stock item (`stock.receive`). */
export async function receiveStock(
  organisationId: string,
  input: StockReceiveInput,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "stock.receive",
    input,
    idempotencyKey,
  );
}

/** A count of a stock item, or a change of it by a quantity. */
export type StockReconciliation =
  | Readonly<{ operation: "stock.count"; input: StockCountInput }>
  | Readonly<{ operation: "stock.adjust"; input: StockAdjustInput }>;

export async function reconcileStock(
  organisationId: string,
  { operation, input }: StockReconciliation,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(organisationId, operation, input, idempotencyKey);
}

/** Asks the kitchen to make a finished good (`production_request.create`). */
export async function createProductionRequest(
  organisationId: string,
  input: ProductionRequestCreateInput,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "production_request.create",
    input,
    idempotencyKey,
  );
}

/** Accepts a production request, or marks an accepted one as scheduled. */
export async function advanceProductionRequest(
  organisationId: string,
  input: ProductionRequestAdvanceInput,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "production_request.advance",
    input,
    idempotencyKey,
  );
}

/** Turns purchasing on for the shop (`purchasing.activate`). */
export async function activatePurchasing(
  organisationId: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "purchasing.activate",
    {},
    crypto.randomUUID(),
  );
}

/** Makes the purchase list again from the stock (`purchasing.reconcile`). */
export async function reconcilePurchasing(
  organisationId: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "purchasing.reconcile",
    {},
    crypto.randomUUID(),
  );
}

/** Turns production requests on for the shop (`production.set_up`). */
export async function setUpProduction(
  organisationId: string,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "production.set_up",
    {},
    idempotencyKey,
  );
}

/** Gives a finished good a recipe that makes it (`production_recipe.link`). */
export async function linkProductionRecipe(
  organisationId: string,
  input: Readonly<{
    inventoryItemId: string;
    locationId: string;
    recipeId: string;
  }>,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "production_recipe.link",
    input,
    idempotencyKey,
  );
}

/** One line of "Accept plan": a request and the text of its quantity. */
export type ProductionPlanLine = Readonly<{
  requestId: string;
  /** The revision of the request that the page shows. */
  requestRevision: number;
  quantity: string;
  unit: Quantity["unit"];
}>;

/**
 * Accepts the requests of one location with their planned quantities
 * (`production_plan.accept`). The answer has one result for each line.
 */
export async function acceptProductionPlan(
  organisationId: string,
  locationId: string,
  lines: readonly ProductionPlanLine[],
  idempotencyKey: string,
): Promise<readonly InventoryProductionPlanOutcome[]> {
  const outcome = await requestOperation(
    organisationId,
    "production_plan.accept",
    {
      locationId,
      lines: lines.map(({ requestId, requestRevision, quantity }) => ({
        requestId,
        requestRevision,
        quantity,
      })),
    },
    idempotencyKey,
  );
  if (!Array.isArray(outcome.lines))
    throw new Error("The answer of the production plan is not valid.");
  const sent = new Map(lines.map((line) => [line.requestId, line]));
  return outcome.lines.map((line: unknown) => {
    if (!isRecord(line) || typeof line.requestId !== "string")
      throw new Error("The answer of the production plan is not valid.");
    const { requestId } = line;
    const revised = line.revised === true;
    const planned = sent.get(requestId);
    if (line.result === "accepted" && planned !== undefined)
      return {
        requestId,
        revised,
        outcome: "accepted",
        quantity: parseInventoryQuantityText(planned.quantity, planned.unit),
      };
    if (
      line.result === "refused" &&
      (line.reason === "request_missing" ||
        line.reason === "request_changed" ||
        line.reason === "quantity_invalid")
    )
      return { requestId, revised, outcome: "refused", reason: line.reason };
    return { requestId, revised, outcome: "unavailable" };
  });
}

/** Records the order of one purchase request (`purchase_request.update`). */
export async function updatePurchaseRequest(
  organisationId: string,
  input: PurchaseRequestUpdateInput,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "purchase_request.update",
    input,
    idempotencyKey,
  );
}

export function readInventory(organisationId: string): Promise<unknown> {
  return controlRead(inventoryPath(organisationId));
}

export function readCommerceCosts(organisationId: string): Promise<unknown> {
  return controlRead(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/costs`,
  );
}

/** The supplier deliveries of the stock timeline. The caller parses them. */
export function readInventoryDeliveries(
  organisationId: string,
): Promise<unknown> {
  return controlRead(inventoryPath(organisationId, "/deliveries"));
}

/** The production of one stock position: its recipes and its requests. */
export async function readProductionContext(
  organisationId: string,
  positionId: string,
): Promise<InventoryProductionContext> {
  return parseInventoryProductionContext(
    await controlRead(
      `${productionPath(organisationId)}?position=${encodeURIComponent(positionId)}`,
    ),
  );
}

/**
 * A page of production requests, with the item and location filters of
 * the page's address. The answer is checked by the caller.
 */
export function readProductionRequests(
  organisationId: string,
  cursor: string | null,
): Promise<unknown> {
  const selected = new URLSearchParams(window.location.search);
  const query = new URLSearchParams();
  for (const name of ["inventoryItem", "location"]) {
    const value = selected.get(name);
    if (value !== null) {
      query.set(name, value);
    }
  }
  if (cursor !== null) {
    query.set("cursor", cursor);
  }
  return controlRead(
    `${productionPath(organisationId)}${query.size === 0 ? "" : `?${query}`}`,
  );
}

/** The first page of production requests, with no filter. */
export function readAllProductionRequests(
  organisationId: string,
): Promise<unknown> {
  return controlRead(productionPath(organisationId));
}

/** One production request. The answer is checked by the caller. */
export function readProductionRequest(
  organisationId: string,
  requestId: string,
): Promise<unknown> {
  return controlRead(
    `${productionPath(organisationId)}?request=${encodeURIComponent(requestId)}`,
  );
}

/** The receipts and purchases of one stock position. */
export async function readReceiptContext(
  organisationId: string,
  positionId: string,
): Promise<InventoryReceiptContext> {
  return parseInventoryReceiptContext(
    await controlRead(
      `${receiptPath(organisationId)}?position=${encodeURIComponent(positionId)}`,
    ),
  );
}

/** The count of one stock position. */
export async function readReconciliationContext(
  organisationId: string,
  positionId: string,
): Promise<InventoryReceiptContext> {
  return parseInventoryReceiptContext(
    await controlRead(
      `${reconciliationPath(organisationId)}?position=${encodeURIComponent(positionId)}`,
    ),
  );
}

/** Changes the price of one product, through its operation (FND-12). */
export async function changeProductPrice(
  organisationId: string,
  price: Readonly<{
    productId: string;
    variantId: string;
    amountMinor: number;
    expectedOfferRevision: number;
  }>,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "product_price.change",
    price,
    idempotencyKey,
  );
}

/** One change of the row menu of the Products page, each an operation (FND-12). */
export type ProductChange =
  | Readonly<{
      operation: "product.edit";
      productId: string;
      /** Null: the part keeps its text. */
      title: string | null;
      description: string | null;
    }>
  | Readonly<{
      operation: "product.status_set";
      productId: string;
      status: "active" | "archived";
    }>
  | Readonly<{ operation: "product.delete"; productId: string }>;

/** `expectedProductRevision` is the revision that the page read. */
export async function changeProduct(
  organisationId: string,
  { operation, ...input }: ProductChange,
  expectedProductRevision: number,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    operation,
    { ...input, expectedProductRevision },
    idempotencyKey,
  );
}
