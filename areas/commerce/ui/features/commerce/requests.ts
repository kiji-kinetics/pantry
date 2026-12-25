import {
  parseInventoryProductionContext,
  parseInventoryReceiptContext,
  type InventoryProductionContext,
  type InventoryReceiptContext,
  type StockAdjustInput,
  type StockCountInput,
  type StockReceiveInput,
} from "@kiji-kinetics/kitchen-control-api";

import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";

/** The inventory pages' reads of the Platform, and the paths they change. */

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
