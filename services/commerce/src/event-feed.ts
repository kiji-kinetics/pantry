import {
  parseReceipt,
  type CommerceChangesV1,
  type CommerceDeliveryV1,
  type CommerceEventResourceV1,
  type CommerceEventV1,
  type CommerceMutationReceiptV1,
  type CommerceResourceEventV1,
} from "@kiji-kinetics/commerce-client";

import type { CommerceDatabase } from "./database.ts";
import { COLLECTIONS_COMMAND_EVENTS } from "./plugins/collections/index.ts";
import { MEDIA_COMMAND_EVENTS } from "./plugins/media/index.ts";
import { MARKETS_COMMAND_EVENTS } from "./plugins/markets/index.ts";
import { DISCOUNTS_COMMAND_EVENTS } from "./plugins/discounts/index.ts";
import { CUSTOMERS_COMMAND_EVENTS } from "./plugins/customers/index.ts";
import { RETURNS_COMMAND_EVENTS } from "./plugins/returns/index.ts";
import { STORED_VALUE_COMMAND_EVENTS } from "./plugins/stored-value/index.ts";
import { FOOD_SERVICE_COMMAND_EVENTS } from "./plugins/food-service/index.ts";

const MAXIMUM_PAGE = 200;

type CommandKind = CommerceMutationReceiptV1["commandKind"];

const COMMAND_EVENTS: Readonly<Partial<Record<CommandKind, string>>> = {
  create_location: "location.created",
  place_channel_listing: "product.listed",
  publish_catalog_listing: "product.published",
  update_product_description: "product.updated",
  update_product: "product.updated",
  delete_product: "product.deleted",
  update_variant: "variant.updated",
  update_offer: "offer.updated",
  update_storefront_tax: "storefront.updated",
  adjust_offer_price: "offer.updated",
  pause_plugin: "plugin.paused",
  resume_plugin: "plugin.resumed",
  configure_plugin: "plugin.configured",
  edit_order: "order.edited",
  record_order_manual_payment: "order.paid",
  open_order_balance: "checkout.created",
  create_webhook_subscription: "webhook_subscription.created",
  restart_webhook_subscription: "webhook_subscription.restarted",
  rotate_webhook_secret: "webhook_subscription.secret_rotated",
  delete_webhook_subscription: "webhook_subscription.deleted",
  create_pickup_checkout: "checkout.created",
  create_shipping_checkout: "checkout.created",
  create_in_person_checkout: "checkout.created",
  record_counter_cash_payment: "order.created",
  begin_checkout_payment: "checkout.payment_started",
  record_checkout_payment_capture: "payment.captured",
  resolve_checkout_payment: "checkout.payment_resolved",
  expire_checkout: "checkout.expired",
  cancel_order: "order.cancelled",
  record_counter_manual_cash_refund: "refund.succeeded",
  record_provider_refund: "refund.succeeded",
  mark_pickup_ready: "fulfillment.ready",
  complete_pickup: "fulfillment.completed",
  purchase_shipping_label: "fulfillment.label_purchased",
  attach_fulfillment_tracking: "shipment.updated",
  record_shipping_tracking: "shipment.updated",
  observe_payment_dispute: "dispute.updated",
  create_inventory_item: "inventory_item.created",
  open_inventory_position: "inventory.updated",
  receive_inventory: "inventory.updated",
  reconcile_inventory: "inventory.updated",
  ...COLLECTIONS_COMMAND_EVENTS,
  ...MEDIA_COMMAND_EVENTS,
  ...MARKETS_COMMAND_EVENTS,
  ...DISCOUNTS_COMMAND_EVENTS,
  ...CUSTOMERS_COMMAND_EVENTS,
  ...RETURNS_COMMAND_EVENTS,
  ...STORED_VALUE_COMMAND_EVENTS,
  ...FOOD_SERVICE_COMMAND_EVENTS,
};

type OutboxRow = Readonly<{
  deliveryId: string;
  merchantRevision: number;
  deliveryJson: string;
}>;

export function readEventPage(
  database: CommerceDatabase,
  merchantId: string,
  after: string | undefined,
  limit: number,
): Readonly<{ events: readonly CommerceEventV1[]; nextCursor: string | null }> {
  const position = after === undefined ? undefined : parseCursor(after);
  const size = Math.max(1, Math.min(MAXIMUM_PAGE, Math.trunc(limit)));
  const rows =
    position === undefined
      ? database
          .prepare(
            `SELECT delivery_id AS deliveryId, merchant_revision AS merchantRevision,
                    delivery_json AS deliveryJson
             FROM observation_outbox WHERE merchant_id = ?
             ORDER BY merchant_revision, delivery_id LIMIT ?`,
          )
          .all<OutboxRow>(merchantId, size)
      : database
          .prepare(
            `SELECT delivery_id AS deliveryId, merchant_revision AS merchantRevision,
                    delivery_json AS deliveryJson
             FROM observation_outbox
             WHERE merchant_id = ? AND (merchant_revision > ? OR
               (merchant_revision = ? AND delivery_id > ?))
             ORDER BY merchant_revision, delivery_id LIMIT ?`,
          )
          .all<OutboxRow>(
            merchantId,
            position.revision,
            position.revision,
            position.deliveryId,
            size,
          );
  const receipts = receiptsByDelivery(
    database,
    merchantId,
    rows.map((row) => row.deliveryId),
  );
  const events = rows.map((row) => {
    const delivery = storedDelivery(row.deliveryJson);
    const receipt = receipts.get(row.deliveryId);
    const resources = changedResources(receipt, delivery.observations);
    return {
      eventId: row.deliveryId,
      cursor: formatCursor(row.merchantRevision, row.deliveryId),
      kind: eventKind(receipt, resources),
      merchantRevision: row.merchantRevision,
      occurredAt: delivery.observedAt,
      resources,
      delivery,
    };
  });
  return { events, nextCursor: events.at(-1)?.cursor ?? null };
}

const MAXIMUM_RESOURCE_EVENTS = 100;

export function readResourceEvents(
  database: CommerceDatabase,
  merchantId: string,
  resource: Readonly<{ kind: string; id: string }>,
  limit: number,
): readonly CommerceResourceEventV1[] {
  const size = Math.max(
    1,
    Math.min(MAXIMUM_RESOURCE_EVENTS, Math.trunc(limit)),
  );
  const rows = database
    .prepare(
      `SELECT indexed.delivery_id AS deliveryId,
              indexed.merchant_revision AS merchantRevision,
              indexed.resource_revision AS revision,
              outbox.delivery_json AS deliveryJson
       FROM event_resource AS indexed
       JOIN observation_outbox AS outbox
         ON outbox.delivery_id = indexed.delivery_id
       WHERE indexed.merchant_id = ? AND indexed.resource_kind = ?
         AND indexed.resource_id = ?
       ORDER BY indexed.merchant_revision DESC, indexed.delivery_id DESC
       LIMIT ?`,
    )
    .all<OutboxRow & Readonly<{ revision: number }>>(
      merchantId,
      resource.kind,
      resource.id,
      size,
    );
  const receipts = receiptsByDelivery(
    database,
    merchantId,
    rows.map((row) => row.deliveryId),
  );
  return rows.map((row) => {
    const delivery = storedDelivery(row.deliveryJson);
    return {
      eventId: row.deliveryId,
      kind: eventKind(
        receipts.get(row.deliveryId),
        deliveryResources(delivery.observations),
      ),
      merchantRevision: row.merchantRevision,
      occurredAt: delivery.observedAt,
      revision: row.revision,
    };
  });
}

const SALE_COMMANDS: readonly CommandKind[] = [
  "create_pickup_checkout",
  "create_shipping_checkout",
  "create_in_person_checkout",
  "begin_checkout_payment",
  "record_checkout_payment_capture",
  "resolve_checkout_payment",
  "expire_checkout",
  "place_paid_checkout",
  "place_stored_value_checkout",
  "record_counter_cash_payment",
];

export type ChangesQuery = Readonly<{
  from: string;
  to: string;
  limit: number;
  resource: Readonly<{ kind: string; id: string | null }> | null;
  person: string | null;
}>;

export function readChanges(
  database: CommerceDatabase,
  merchantId: string,
  query: ChangesQuery,
): Pick<CommerceChangesV1, "changes" | "more"> {
  const { resource } = query;
  const rows = database
    .prepare(
      `SELECT outbox.delivery_json AS deliveryJson,
              receipt.receipt_json AS receiptJson
       FROM observation_outbox AS outbox
       JOIN command_receipt AS receipt
         ON receipt.merchant_id = outbox.merchant_id
        AND json_extract(receipt.receipt_json, '$.deliveryId') = outbox.delivery_id
       WHERE outbox.merchant_id = ?1
         AND outbox.created_at >= ?2 AND outbox.created_at < ?3
         AND json_extract(receipt.receipt_json, '$.schemaVersion')
           LIKE 'commerce.mutation-receipt.%'
         AND (?7 IS NOT NULL
           OR json_extract(receipt.receipt_json, '$.commandKind')
             NOT IN (SELECT value FROM json_each(?5)))
         AND (?6 IS NULL
           OR json_extract(receipt.receipt_json, '$.actor.person') = ?6)
         AND (?4 IS NULL OR EXISTS (
           SELECT 1 FROM event_resource AS indexed
           WHERE indexed.delivery_id = outbox.delivery_id
             AND ((indexed.resource_kind = ?4
                 AND (?7 IS NULL OR indexed.resource_id = ?7))
               OR (?4 = 'product' AND indexed.resource_kind = 'sellable_variant'
                 AND indexed.resource_id IN (
                   SELECT resource_id FROM sellable_variant
                   WHERE merchant_id = ?1 AND product_id = ?7))
               OR (?4 IN ('product', 'sellable_variant')
                 AND indexed.resource_kind = 'offer'
                 AND indexed.resource_id IN (
                   SELECT offer.resource_id FROM offer
                   JOIN sellable_variant AS variant
                     ON variant.merchant_id = offer.merchant_id
                    AND variant.resource_id = offer.variant_id
                   WHERE offer.merchant_id = ?1
                     AND ?7 IN (variant.product_id, variant.resource_id))))))
       ORDER BY outbox.merchant_revision DESC, outbox.delivery_id DESC
       LIMIT ?8`,
    )
    .all<Readonly<{ deliveryJson: string; receiptJson: string }>>(
      merchantId,
      query.from,
      query.to,
      resource?.kind ?? null,
      JSON.stringify(SALE_COMMANDS),
      query.person,
      resource?.id ?? null,
      query.limit + 1,
    );
  return {
    changes: rows.slice(0, query.limit).map(({ deliveryJson, receiptJson }) => {
      const receipt = parseReceipt(JSON.parse(receiptJson));
      const observed = deliveryResources(
        storedDelivery(deliveryJson).observations,
      );
      const changed = receiptResource(receipt);
      const resources = [
        changed,
        ...observed.filter(
          ({ kind, id }) => kind !== changed.kind || id !== changed.id,
        ),
      ];
      return {
        eventId: receipt.deliveryId,
        receiptId: receipt.receiptId,
        kind: eventKind(receipt, observed),
        occurredAt: receipt.committedAt,
        resources,
        actor:
          receipt.schemaVersion === "commerce.mutation-receipt.v2"
            ? (receipt.actor ?? null)
            : null,
      };
    }),
    more: rows.length > query.limit,
  };
}

function changedResources(
  receipt: CommerceMutationReceiptV1 | undefined,
  observations: readonly unknown[],
): readonly CommerceEventResourceV1[] {
  const observed = deliveryResources(observations);
  return observed.length === 0 && receipt !== undefined
    ? [receiptResource(receipt)]
    : observed;
}

function receiptResource({
  resource: { kind, id, revision },
}: CommerceMutationReceiptV1): CommerceEventResourceV1 {
  return { kind: eventResourceName(kind), id, revision };
}

function storedDelivery(json: string): CommerceDeliveryV1 {
  const value: unknown = JSON.parse(json);
  if (
    typeof value !== "object" ||
    value === null ||
    !Array.isArray((value as { observations?: unknown }).observations) ||
    typeof (value as { observedAt?: unknown }).observedAt !== "string"
  )
    throw new Error("Stored delivery is not valid");
  return value as CommerceDeliveryV1;
}

export function headCursor(
  database: CommerceDatabase,
  merchantId: string,
): string {
  const row = database
    .prepare(
      `SELECT delivery_id AS deliveryId, merchant_revision AS merchantRevision
       FROM observation_outbox WHERE merchant_id = ?
       ORDER BY merchant_revision DESC, delivery_id DESC LIMIT 1`,
    )
    .get<Readonly<{ deliveryId: string; merchantRevision: number }>>(
      merchantId,
    );
  return row === undefined
    ? formatCursor(0, "")
    : formatCursor(row.merchantRevision, row.deliveryId);
}

function eventKind(
  receipt: CommerceMutationReceiptV1 | undefined,
  resources: readonly CommerceEventResourceV1[],
): string {
  const first = resources[0];
  if (receipt === undefined)
    return `${eventResourceName(first?.kind ?? "merchant")}.updated`;
  if (receipt.commandKind === "place_paid_checkout")
    return receipt.resource.revision === 1 ? "order.created" : "order.paid";
  if (receipt.commandKind === "place_stored_value_checkout")
    return "order.created";
  if (receipt.commandKind === "refund_order")
    return resources.some((resource) => resource.kind === "payment")
      ? "refund.succeeded"
      : "refund.updated";
  return (
    COMMAND_EVENTS[receipt.commandKind] ??
    `${eventResourceName(receipt.resource.kind)}.updated`
  );
}

function eventResourceName(kind: string): string {
  return kind === "commerce_order" ? "order" : kind;
}

function deliveryResources(
  observations: readonly unknown[],
): readonly CommerceEventResourceV1[] {
  const resources: CommerceEventResourceV1[] = [];
  for (const observation of observations) {
    if (typeof observation !== "object" || observation === null) continue;
    const { kind, resource } = observation as Readonly<{
      kind?: unknown;
      resource?: unknown;
    }>;
    if (
      typeof kind !== "string" ||
      typeof resource !== "object" ||
      resource === null
    )
      continue;
    const { id, revision } = resource as Readonly<{
      id?: unknown;
      revision?: unknown;
    }>;
    if (typeof id === "string" && typeof revision === "number")
      resources.push({ kind: eventResourceName(kind), id, revision });
  }
  return resources;
}

const RECEIPT_CHUNK = 50;

function receiptsByDelivery(
  database: CommerceDatabase,
  merchantId: string,
  deliveryIds: readonly string[],
): ReadonlyMap<string, CommerceMutationReceiptV1> {
  const receipts = new Map<string, CommerceMutationReceiptV1>();
  const rows: Readonly<{ receiptJson: string }>[] = [];
  for (let start = 0; start < deliveryIds.length; start += RECEIPT_CHUNK) {
    const chunk = deliveryIds.slice(start, start + RECEIPT_CHUNK);
    rows.push(
      ...database
        .prepare(
          `SELECT receipt_json AS receiptJson FROM command_receipt
           WHERE merchant_id = ?
             AND json_extract(receipt_json, '$.deliveryId') IN (${chunk
               .map(() => "?")
               .join(", ")})`,
        )
        .all<Readonly<{ receiptJson: string }>>(merchantId, ...chunk),
    );
  }
  for (const row of rows) {
    let receipt: CommerceMutationReceiptV1;
    try {
      receipt = parseReceipt(JSON.parse(row.receiptJson));
    } catch {
      continue;
    }
    receipts.set(receipt.deliveryId, receipt);
  }
  return receipts;
}

export function formatCursor(revision: number, deliveryId: string): string {
  return `${revision}:${deliveryId}`;
}

export function parseCursor(
  cursor: string,
): Readonly<{ revision: number; deliveryId: string }> {
  const separator = cursor.indexOf(":");
  const revision = Number(cursor.slice(0, separator));
  if (separator < 1 || !Number.isSafeInteger(revision) || revision < 0)
    throw new Error("Event cursor is not valid");
  return { revision, deliveryId: cursor.slice(separator + 1) };
}
