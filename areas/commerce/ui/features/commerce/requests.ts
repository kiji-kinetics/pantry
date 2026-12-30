import {
  parseInventoryProductionContext,
  parseInventoryReceiptContext,
  type InventoryProductionContext,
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

export function productionPath(organisationId: string): string {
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
