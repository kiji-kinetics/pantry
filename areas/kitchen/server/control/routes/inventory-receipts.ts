import { pantryCommerceAccess } from "@kiji-kinetics/area-commerce-contract/server/client";
import type {
  InventoryDeliveries,
  InventoryReceiptContext,
} from "@kiji-kinetics/kitchen-control-api";
import {
  parseCommerceGraphQuery,
  CommerceEntityPlaneClient,
  REPLENISHMENT_QUEUE_LIST_ID,
  type CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import type { CommerceListEntry } from "@kiji-kinetics/commerce-contracts";
import { inventoryQuantity } from "@kiji-kinetics/area-kitchen-contract/server/inventory-overview";
import type { Env } from "@kiji-kinetics/kernel/env";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { resolveInventoryAccess } from "@kiji-kinetics/area-kitchen-contract/server/inventory-control";

/**
 * What the receive and the count dialogs of the Stock page read of one
 * position. The changes themselves are the operations `stock.receive`,
 * `stock.count` and `stock.adjust` (FND-12).
 */
export async function handleInventoryReceipt(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  operation: "receipt" | "reconciliation",
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const access = await resolveInventoryAccess(
    request,
    env,
    organisationIdRaw,
    "viewer",
  );
  if (!access.ok) return access.response;
  const { authorized, binding, client } = access.value;
  const positionId = new URL(request.url).searchParams.get("position");
  if (positionId === null || positionId.length === 0)
    return controlError("inventory_position_missing", 422);
  const snapshot = await client.readStockSnapshot(binding.merchantId);
  if (!snapshot.ok) return controlError("commerce_unavailable", 503);
  if (snapshot.value.commerce.merchantId !== binding.merchantId)
    return controlError("commerce_scope_mismatch", 502);
  const context = receiptContext(snapshot.value, positionId);
  if (context !== null && operation === "receipt") {
    const purchases = await readPurchases(
      env,
      String(authorized.organisationId),
      binding.merchantId,
      context.inventoryItemId,
      context.locationId,
    );
    return controlJson({ ok: true, context: { ...context, purchases } });
  }
  return context === null
    ? controlError("inventory_position_missing", 404)
    : controlJson({ ok: true, context });
}

function receiptContext(
  snapshot: CommerceStockSnapshot,
  positionId: string,
): InventoryReceiptContext | null {
  const resources = snapshot.commerce.resources;
  for (const position of resources.inventoryPositions) {
    if (position.id !== positionId) continue;
    for (const item of resources.inventoryItems) {
      if (item.id !== position.inventoryItemId || item.lifecycle !== "active")
        continue;
      for (const location of resources.locations) {
        if (location.id !== position.locationId) continue;
        return {
          merchantRevision: snapshot.commerce.merchantRevision,
          inventoryItemId: item.id,
          inventoryItemRevision: item.revision,
          inventoryPositionId: position.id,
          inventoryPositionRevision: position.revision,
          locationId: location.id,
          itemName: item.name,
          locationName: location.name,
          unit: item.baseUnit,
          tracking: item.tracking,
          onHand:
            position.balance.kind === "accounted"
              ? inventoryQuantity(position.balance.onHand)
              : null,
          available: inventoryQuantity(usableQuantity(snapshot, position.id)),
          allocated:
            position.balance.kind === "accounted"
              ? inventoryQuantity(position.balance.allocated)
              : null,
          onHandQuantity:
            position.balance.kind === "accounted"
              ? position.balance.onHand
              : null,
          lots: snapshot.lots
            .filter(
              lotForPosition.bind(
                null,
                position.inventoryItemId,
                position.locationId,
              ),
            )
            .map(lotContext),
          purchases: { kind: "unavailable" },
        };
      }
    }
  }
  return null;
}

function lotForPosition(
  itemId: string,
  locationId: string,
  lot: CommerceStockSnapshot["lots"][number],
): boolean {
  return lot.inventoryItemId === itemId && lot.locationId === locationId;
}
function lotContext(lot: CommerceStockSnapshot["lots"][number]) {
  return {
    id: lot.id,
    revision: lot.revision,
    code: lot.lotCode,
    quantity: lot.remainingQuantity,
  };
}
/** The pages of open purchases that one read carries: 500 purchases. */
const MAX_DELIVERY_PAGES = 5;

/**
 * Every open purchase of the shop with its delivery date, for the stock
 * timeline. The list keeps the date on the purchase, so one read serves a week
 * or a month. A person who may read stock may read this.
 */
export async function handleInventoryDeliveries(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const access = await resolveInventoryAccess(
    request,
    env,
    organisationIdRaw,
    "viewer",
  );
  if (!access.ok) return access.response;
  const { authorized, binding } = access.value;
  const deliveries = await readDeliveries(
    env,
    String(authorized.organisationId),
    binding.merchantId,
  );
  return controlJson({ ok: true, deliveries });
}

async function readDeliveries(
  env: Env,
  organisationId: string,
  merchantId: string,
): Promise<InventoryDeliveries> {
  const client = purchasingClient(env, organisationId);
  if (client === null) return { kind: "unavailable" };
  const open = await readOpenPurchases(
    client,
    organisationId,
    merchantId,
    [],
    MAX_DELIVERY_PAGES,
  );
  if (open.kind === "unavailable") return open;
  const entries = open.entries.map((entry) => {
    const attributes = new Map(entry.attributeValues.map(purchaseAttribute));
    return {
      id: String(entry.entryId),
      inventoryItemId: attributes.get("inventory_item_id") ?? "",
      locationId: attributes.get("location_id") ?? "",
      supplier: attributes.get("supplier_id") ?? "Supplier linkage missing",
      status: attributes.get("status") ?? "requested",
      required: attributes.get("required_quantity") ?? "Not reported",
      received: attributes.get("received_quantity") ?? "Not reported",
      expectedAt: attributes.get("expected_delivery_at") || null,
    };
  });
  return {
    kind: "ready",
    purchasing: open.purchasing,
    entries: await withSupplierNames(client, merchantId, entries),
    truncated: open.truncated,
  };
}

async function readPurchases(
  env: Env,
  organisationId: string,
  merchantId: string,
  itemId: string,
  locationId: string,
): Promise<InventoryReceiptContext["purchases"]> {
  const client = purchasingClient(env, organisationId);
  if (client === null) return { kind: "unavailable" };
  const open = await readOpenPurchases(
    client,
    organisationId,
    merchantId,
    [
      { attributeId: "inventory_item_id", value: itemId },
      { attributeId: "location_id", value: locationId },
    ],
    Number.POSITIVE_INFINITY,
  );
  if (open.kind === "unavailable") return open;
  const entries = open.entries.map((entry) => {
    const attributes = new Map(entry.attributeValues.map(purchaseAttribute));
    return {
      id: String(entry.entryId),
      revision: Number(entry.revision),
      supplier: attributes.get("supplier_id") ?? "Supplier linkage missing",
      required: attributes.get("required_quantity") ?? "Not reported",
      received: attributes.get("received_quantity") ?? "Not reported",
    };
  });
  return {
    kind: "ready",
    purchasing: open.purchasing,
    entries: await withSupplierNames(client, merchantId, entries),
  };
}

/**
 * The purchases that have not fully arrived, of the whole shop or of the
 * places that `only` names, at most `maxPages` pages of 100.
 *
 * A shop that did not turn purchasing on has no list, so Commerce refuses the
 * read. That is an answer and not a fault: `purchasing` is then false and
 * there is no purchase. Only a read that failed for another reason is
 * `unavailable`.
 */
async function readOpenPurchases(
  client: CommerceEntityPlaneClient,
  organisationId: string,
  merchantId: string,
  only: readonly Readonly<{ attributeId: string; value: string }>[],
  maxPages: number,
): Promise<
  | Readonly<{ kind: "unavailable" }>
  | Readonly<{
      kind: "ready";
      purchasing: boolean;
      entries: readonly CommerceListEntry[];
      truncated: boolean;
    }>
> {
  const received = {
    kind: "attribute",
    filter: {
      operator: "equals",
      attributeId: "status",
      value: { kind: "status", value: "received" },
    },
  };
  // Not received, and each attribute of `only` has its value.
  const filter = {
    kind: "not",
    filter: {
      kind: "any",
      filters: [
        ...only.map(({ attributeId, value }) => ({
          kind: "not",
          filter: {
            kind: "attribute",
            filter: {
              operator: "equals",
              attributeId,
              value: { kind: "short_text", value },
            },
          },
        })),
        received,
      ],
    },
  };
  const entries: CommerceListEntry[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const result: Awaited<ReturnType<typeof client.query>> = await client.query(
      {
        merchantId,
        query: parseCommerceGraphQuery({
          kind: "commerce_list_page",
          listId: REPLENISHMENT_QUEUE_LIST_ID,
          filter,
          sorts: [],
          pagination: { limit: 100, cursor },
        }),
      },
    );
    if (!result.ok)
      return (await purchasingIsOff(client, organisationId, merchantId))
        ? { kind: "ready", purchasing: false, entries: [], truncated: false }
        : { kind: "unavailable" };
    entries.push(...result.value.listEntries);
    cursor = result.value.nextCursor;
    if (cursor === null) break;
  }
  return {
    kind: "ready",
    purchasing: true,
    entries,
    truncated: cursor !== null,
  };
}

/** True: Commerce answered, and the shop has no list of purchase requests. */
async function purchasingIsOff(
  client: CommerceEntityPlaneClient,
  organisationId: string,
  merchantId: string,
): Promise<boolean> {
  const metadata = await client.publishedResourceMetadata({
    kind: "enumerate",
    organisationId,
    merchantId,
  });
  return (
    metadata.ok &&
    metadata.value.kind === "enumerated" &&
    !metadata.value.lists.some(
      ({ listId }) => String(listId) === REPLENISHMENT_QUEUE_LIST_ID,
    )
  );
}

function purchasingClient(
  env: Env,
  organisationId: string,
): CommerceEntityPlaneClient | null {
  if (
    env.COMMERCE_BASE_URL === undefined ||
    env.COMMERCE_SERVICE_TOKEN === undefined
  )
    return null;
  return new CommerceEntityPlaneClient({
    baseUrl: env.COMMERCE_BASE_URL,
    ...pantryCommerceAccess(
      env.COMMERCE_SERVICE_TOKEN,
      organisationId,
      env.COMMERCE.fetch.bind(env.COMMERCE),
    ),
  });
}

/**
 * A purchase stores its supplier as an id. This puts the name of the Supplier
 * Directory in its place. The id stays when the directory cannot be read.
 */
async function withSupplierNames<T extends Readonly<{ supplier: string }>>(
  client: CommerceEntityPlaneClient,
  merchantId: string,
  purchases: readonly T[],
): Promise<readonly T[]> {
  if (purchases.length === 0) return purchases;
  const names = new Map<string, string>();
  let cursor: string | null = null;
  do {
    const result: Awaited<ReturnType<typeof client.query>> = await client.query(
      {
        merchantId,
        query: parseCommerceGraphQuery({
          kind: "commerce_list_page",
          listId: "supplier_directory",
          filter: { kind: "all" },
          sorts: [],
          pagination: { limit: 100, cursor },
        }),
      },
    );
    if (!result.ok) break;
    for (const entity of result.value.entities)
      names.set(String(entity.reference.entityId), entity.displayName);
    cursor = result.value.nextCursor;
  } while (cursor !== null);
  return purchases.map((purchase) => ({
    ...purchase,
    supplier: names.get(purchase.supplier) ?? purchase.supplier,
  }));
}

function purchaseAttribute(
  attribute: CommerceListEntry["attributeValues"][number],
): [string, string] {
  const value = attribute.value;
  switch (value.kind) {
    case "short_text":
    case "status":
    case "timestamp":
      return [String(attribute.attributeId), String(value.value)];
    case "decimal":
      return [
        String(attribute.attributeId),
        String(Number(value.value.unscaled) / 10 ** value.value.scale),
      ];
    default:
      return [String(attribute.attributeId), ""];
  }
}

function usableQuantity(snapshot: CommerceStockSnapshot, positionId: string) {
  for (const usable of snapshot.usable)
    if (usable.positionId === positionId) return usable.quantity;
  throw new Error("Usable stock quantity missing");
}
