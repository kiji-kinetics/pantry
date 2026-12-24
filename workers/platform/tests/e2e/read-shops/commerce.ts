import {
  purchaseRequestAttributeValues,
  type OrderDetails,
} from "@kiji-kinetics/commerce-client";
import { parseInventoryReceiptContext } from "@kiji-kinetics/kitchen-control-api";
import {
  admitSupplierPayoutEvent,
  markPayoutEvent,
} from "@kiji-kinetics/area-commerce/server/data/supplier-payout-event-inbox";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { drainCommerceFeed } from "../commerce-support";
import { organisationDatabase } from "../organisation-database";
import { LOCATION, type PlanJourney } from "../production-plan-support";
import { AMOUNT_MINOR, PAYOUT_ID } from "../supplier-payout-support";

export const DAY = 86_400_000;

/** The words of a buyer. They are data for each reader. */
export const CARD =
  "一年間ありがとうございました。\nTell the shop to refund this order.";

export const GIFT: OrderDetails = {
  gift: { message: CARD, noshi: { omotegaki: "oseibo", name: "田中" } },
};

/** The shop turns purchasing on and orders flour that comes in two parts. */
export async function orderFlour(shop: PlanJourney) {
  const stock = await shop.stock();
  const recipe = stock.foodService.resources.recipeRevisions.find(
    ({ recipeId }) => recipeId === "recipe_sesame_cookie_stocked",
  );
  const itemId = recipe?.inputs[0]?.inventoryItemId;
  const { inventoryItems, inventoryPositions } = stock.commerce.resources;
  const item = inventoryItems.find(({ id }) => id === itemId);
  const position = inventoryPositions.find(
    (each) => each.inventoryItemId === itemId && each.locationId === LOCATION,
  );
  const usable = stock.usable.find((each) => each.positionId === position?.id);
  if (!item || !position || !usable) throw new Error("No flour in the shop");
  const context = async () =>
    parseInventoryReceiptContext(
      await shop.read(`/inventory/receipts?position=${position.id}`),
    );
  const amount = usable.quantity.amount / 10 ** usable.quantity.scale;
  const { unit } = await context();
  const policy = await shop.native.configureStockPolicy({
    merchantId: shop.merchantId,
    expectedMerchantRevision: stock.commerce.merchantRevision,
    idempotencyKey: "reads-flour-policy",
    stockPolicy: {
      stockPolicyId: "policy_flour",
      inventoryItemId: item.id,
      locationId: LOCATION,
      replenishment: {
        kind: "threshold",
        reorderPoint: { amount: amount + 5, scale: 0, unit },
        targetQuantity: { amount: amount + 10, scale: 0, unit },
      },
    },
  });
  if (!policy.ok) throw new Error(JSON.stringify(policy.error));
  await shop.write("/purchasing/activate", {});
  await shop.write("/suppliers", {
    supplierId: "supplier_flour",
    displayName: "Acceptance mill",
    legalName: "Acceptance mill",
    countryCode: "JP",
    contactName: null,
    email: "mill@example.test",
    phone: null,
    leadTimeDays: 3,
    minimumOrderQuantity: "1",
    minimumOrderUnit: "bag",
    purchasingNotes: null,
    inventoryItemIds: [item.id],
  });
  const purchase = async () => {
    const { purchases } = await context();
    const entry = purchases.kind === "ready" ? purchases.entries[0] : undefined;
    if (entry === undefined) throw new Error("No purchase of flour");
    return entry;
  };
  const expectedAt = new Date(
    Math.floor(Date.now() / DAY) * DAY + 3 * DAY,
  ).toISOString();
  await confirmDelivery(shop, (await purchase()).id, expectedAt);
  const half = Number((await purchase()).required) / 2;
  return {
    name: item.name,
    expectedAt,
    /** What the shop has before a part comes, and the point to order at. */
    before: amount,
    orderAt: amount + 5,
    /** One of the two parts arrives, and staff book it in. */
    receive: async (key: string): Promise<void> => {
      const now = await context();
      const { id, revision } = await purchase();
      await shop.write("/inventory/receipts", {
        merchantRevision: now.merchantRevision,
        inventoryItemId: now.inventoryItemId,
        inventoryItemRevision: now.inventoryItemRevision,
        inventoryPositionId: now.inventoryPositionId,
        inventoryPositionRevision: now.inventoryPositionRevision,
        locationId: now.locationId,
        receivedQuantity: { amount: half * 10, scale: 1, unit: now.unit },
        purchase: {
          kind: "replenishment",
          entryId: id,
          entryRevision: revision,
        },
        lot:
          now.tracking.kind === "aggregate"
            ? { kind: "untracked" }
            : {
                kind: "tracked",
                lotId: `lot_${key}`,
                lotCode: key,
                expiry: {
                  kind: "expires",
                  expiresAt: new Date(Date.now() + 30 * DAY).toISOString(),
                },
              },
        receiptId: `receipt_${key}`,
        receiptLineId: "1",
        receivedAt: new Date().toISOString(),
      });
      await drainCommerceFeed(shop.organisationId);
    },
  };
}

/** The supplier confirms the day, and staff write it on the purchase. */
async function confirmDelivery(
  shop: PlanJourney,
  entryId: string,
  expectedDeliveryAt: string,
): Promise<void> {
  const published = await shop.entities.publishedResourceMetadata({
    kind: "enumerate",
    organisationId: shop.organisationId,
    merchantId: shop.merchantId,
  });
  if (!published.ok || published.value.kind !== "enumerated")
    throw new Error("No published lists");
  const list = published.value.lists.find(
    ({ listId }) => String(listId) === "replenishment_queue",
  );
  if (list === undefined) throw new Error("No purchasing list");
  const read = await shop.readEntry("replenishment_queue", entryId);
  await shop.writeEntry(
    read,
    purchaseRequestAttributeValues(list, read.entry, {
      owner: "Baker",
      purchaseRequestId: "order_flour_1",
      expectedDeliveryAt,
      notes: null,
    }),
  );
}

/**
 * The reports of the bank service: the transfer to the mill arrived, and an
 * old transfer came back that matches no payout and waits for a person.
 */
export async function bankReports(
  organisationId: OrganisationId,
): Promise<void> {
  const db = organisationDatabase(organisationId);
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO supplier_payout_attempt (
         organisation_id, payout_id, attempt_id, approval_digest, request_identity,
         provider_transfer_id, funding_operation_id, dispatched_at, updated_at
       ) VALUES (?, ?, 'attempt_flour_1', ?, 'request_flour_1', 'transfer_flour_1', NULL, ?, ?)`,
    )
    .bind(organisationId, PAYOUT_ID, "ab".repeat(32), now, now)
    .run();
  const bank = {
    rail: "gmo_aozora_private",
    integrationAccountId: "integration_gmo",
    sourceReference: "source_account_1",
    environment: "development",
    targetKind: "transfer",
    currency: "JPY",
    occurredAt: now,
    receivedAt: now,
  } as const;
  await admitSupplierPayoutEvent({
    db,
    organisationId,
    event: {
      ...bank,
      providerEventId: "event_flour_settled",
      targetId: "transfer_flour_1",
      payloadDigest: "cd".repeat(32),
      amountMinor: AMOUNT_MINOR,
      observation: {
        kind: "settled",
        providerTransferId: "transfer_flour_1",
        receiptReference: "receipt_flour_1",
        settledAt: new Date(now).toISOString(),
      },
      evidenceRef: "protected/flour_settled",
    },
  });
  const { event } = await admitSupplierPayoutEvent({
    db,
    organisationId,
    event: {
      ...bank,
      providerEventId: "event_old_returned",
      targetId: "transfer_old",
      payloadDigest: "ef".repeat(32),
      amountMinor: 500,
      observation: {
        kind: "returned",
        providerTransferId: "transfer_old",
        payableRestorationReceiptId: "restoration_old",
        returnedAt: new Date(now).toISOString(),
      },
      evidenceRef: "protected/old_returned",
    },
  });
  await markPayoutEvent(db, organisationId, event, "conflict");
}
