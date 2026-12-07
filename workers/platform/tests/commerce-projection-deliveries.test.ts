import type { CommerceDeliveryV1 } from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import {
  applyCommerceDelivery,
  createCommerceProjectionSchema,
} from "@kiji-kinetics/area-commerce/server/actors/commerce-projection";
import { normalizeCommerceEngineDelivery } from "@kiji-kinetics/area-commerce/server/provider";
import { parseIntegrationAccountId, parseOrganisationId } from "@kiji-kinetics/kernel/ids";
import { sqlStorage, emptySqliteFixture } from "./sqlite-storage";

const ORGANISATION_ID = parseOrganisationId(
  "organisation_commerce_low_stock",
);
const INTEGRATION_ACCOUNT_ID = parseIntegrationAccountId(
  "integration_commerce_low_stock",
);
const ACCEPT_ALL_COMMERCE_DELIVERIES = { verify: acceptCommerceDelivery };

it("canonicalizes first-party shipment package lines and label attempts", async () => {
  if (!ORGANISATION_ID.ok || !INTEGRATION_ACCOUNT_ID.ok)
    throw new Error("invalid shipment fixture identity");
  const normalized = await normalizeCommerceEngineDelivery({
    delivery: firstPartyShipmentDelivery(),
    organisationId: ORGANISATION_ID.value,
    merchantId: "merchant_nuki_cafe",
    integrationAccountId: INTEGRATION_ACCOUNT_ID.value,
    verifier: ACCEPT_ALL_COMMERCE_DELIVERIES,
  });
  expect(normalized.ok).toBe(true);
  if (!normalized.ok) throw new Error(normalized.error);
  if (normalized.kind !== "aggregate")
    throw new Error("expected aggregate delivery");
  const observation = normalized.delivery.observations[0];
  if (
    observation?.kind !== "upsert" ||
    observation.projection.kind !== "shipment"
  ) {
    throw new Error("first-party shipment observation missing");
  }
  expect(observation.projection.projection).toMatchObject({
    kind: "first_party",
    package: {
      packageId: "commerce:merchant_nuki_cafe:package_cafe_1",
      lineQuantities: [
        { orderLineId: "commerce:merchant_nuki_cafe:order_line_latte" },
      ],
      customsLines: [
        { orderLineId: "commerce:merchant_nuki_cafe:order_line_latte" },
      ],
    },
    lifecycle: {
      state: "delivered",
      labelAttemptId: "commerce:merchant_nuki_cafe:label_attempt_1",
    },
  });
});

it("converges when the receipt cohort arrives before the opening inventory delivery", async function inventoryReceiptOutOfOrderConvergence() {
  if (!ORGANISATION_ID.ok || !INTEGRATION_ACCOUNT_ID.ok)
    throw new Error("invalid inventory fixture identity");
  const sqlite = emptySqliteFixture();
  const sql = sqlStorage(sqlite.storage);
  createCommerceProjectionSchema(sql);
  const receipt = await requireNormalizedCommerceDelivery(oatReceiptDelivery());
  const opening = await requireNormalizedCommerceDelivery(oatOpeningDelivery());

  expect(
    applyCommerceDelivery(
      sql,
      {
        organisationId: ORGANISATION_ID.value,
        integrationAccountId: INTEGRATION_ACCOUNT_ID.value,
        delivery: receipt,
        cueFacts: [],
        processedAt: Date.parse("2026-08-14T09:30:01Z"),
      },
      { kind: "builtin_commerce", revision: 4 },
    ),
  ).toMatchObject({
    ok: true,
    value: {
      disposition: "accepted",
      observations: [
        { disposition: "applied" },
        { disposition: "applied" },
        { disposition: "applied" },
      ],
    },
  });
  expect(
    applyCommerceDelivery(
      sql,
      {
        organisationId: ORGANISATION_ID.value,
        integrationAccountId: INTEGRATION_ACCOUNT_ID.value,
        delivery: opening,
        cueFacts: [],
        processedAt: Date.parse("2026-08-14T09:30:02Z"),
      },
      { kind: "builtin_commerce", revision: 4 },
    ),
  ).toMatchObject({
    ok: true,
    value: {
      disposition: "accepted",
      observations: [
        { disposition: "applied" },
        { disposition: "out_of_order" },
        { disposition: "applied" },
        { disposition: "applied" },
      ],
    },
  });

  expect(
    sql
      .exec(
        `SELECT projection_kind AS kind, COUNT(*) AS count
       FROM commerce_projection
      WHERE projection_kind IN ('inventory_position', 'inventory_movement', 'inventory_lot')
      GROUP BY projection_kind
      ORDER BY projection_kind`,
      )
      .toArray(),
  ).toEqual([
    { kind: "inventory_lot", count: 1 },
    { kind: "inventory_movement", count: 1 },
    { kind: "inventory_position", count: 2 },
  ]);
});

async function acceptCommerceDelivery(): Promise<boolean> {
  return true;
}

function firstPartyShipmentDelivery(): CommerceDeliveryV1 {
  const occurredAt = "2026-08-09T00:00:00Z";
  return {
    schemaVersion: "commerce.commerce-delivery.v1",
    deliveryId: "delivery_first_party_shipment",
    organisationId: ORGANISATION_ID.ok
      ? ORGANISATION_ID.value
      : "organisation_commerce_low_stock",
    merchantId: "merchant_nuki_cafe",
    merchantRevision: 9,
    observedAt: occurredAt,
    observations: [
      {
        kind: "shipment",
        resource: {
          id: "shipment_cafe_1",
          revision: 1,
          orderId: "order_cafe_1",
          fulfillmentId: "fulfillment_cafe_1",
          occurredAt,
          kind: "first_party",
          package: {
            packageId: "package_cafe_1",
            weight: { grams: 650 },
            dimensions: {
              lengthMillimeters: 220,
              widthMillimeters: 160,
              heightMillimeters: 90,
            },
            lineQuantities: [
              {
                orderLineId: "order_line_latte",
                quantity: { amount: 1, scale: 0, unit: "each" },
              },
            ],
            customsLines: [
              {
                orderLineId: "order_line_latte",
                description: "Latte",
                quantity: { amount: 1, scale: 0, unit: "each" },
                weight: { grams: 650 },
                declaredValue: { amountMinor: 800, currency: "JPY" },
                countryOfOrigin: "JP",
                hsCode: "0901.21",
              },
            ],
          },
          lifecycle: {
            state: "delivered",
            labelAttemptId: "label_attempt_1",
            trackingNumber: "CAFE-TRACK-1",
            handedOverAt: "2026-08-08T00:00:00Z",
            deliveredAt: occurredAt,
          },
          events: [
            {
              id: "tracking_event_delivered",
              occurredAt,
              kind: { kind: "delivered" },
              location: "Cafe",
            },
          ],
        },
      },
    ],
    signer: {
      keyId: "key_commerce_low_stock",
      algorithm: "ed25519",
      signature: "signature",
    },
  };
}

async function requireNormalizedCommerceDelivery(delivery: CommerceDeliveryV1) {
  if (!ORGANISATION_ID.ok || !INTEGRATION_ACCOUNT_ID.ok)
    throw new Error("invalid inventory fixture identity");
  const normalized = await normalizeCommerceEngineDelivery({
    delivery,
    organisationId: ORGANISATION_ID.value,
    merchantId: "merchant_nuki_cafe",
    integrationAccountId: INTEGRATION_ACCOUNT_ID.value,
    verifier: ACCEPT_ALL_COMMERCE_DELIVERIES,
  });
  if (!normalized.ok) throw new Error(normalized.error);
  if (normalized.kind !== "aggregate")
    throw new Error("expected aggregate delivery");
  return normalized.delivery;
}

function oatOpeningDelivery(): CommerceDeliveryV1 {
  const occurredAt = "2026-08-14T09:00:00Z";
  return {
    schemaVersion: "commerce.commerce-delivery.v1",
    deliveryId: "delivery_oat_opening",
    organisationId: ORGANISATION_ID.ok
      ? ORGANISATION_ID.value
      : "organisation_commerce_low_stock",
    merchantId: "merchant_nuki_cafe",
    merchantRevision: 2,
    observedAt: occurredAt,
    observations: [
      {
        kind: "inventory_item",
        resource: {
          id: "inventory_oat_milk",
          revision: 1,
          merchantCode: "OAT-MILK",
          name: "Oat milk",
          baseUnit: "milliliter",
          category: "ingredient",
          tracking: { kind: "lot_tracked", expiry: "required" },
          lifecycle: "active",
          occurredAt,
        },
      },
      {
        kind: "inventory_position",
        resource: {
          id: "position_oat_milk_cafe",
          revision: 1,
          inventoryItemId: "inventory_oat_milk",
          locationId: "location_nuki_cafe",
          balance: {
            kind: "accounted",
            onHand: { amount: 0, scale: 0, unit: "milliliter" },
            allocated: { amount: 0, scale: 0, unit: "milliliter" },
            available: { amount: 0, scale: 0, unit: "milliliter" },
          },
          occurredAt,
        },
      },
      {
        kind: "inventory_item",
        resource: {
          id: "inventory_cookie",
          revision: 1,
          merchantCode: "COOKIE",
          name: "Cookie",
          baseUnit: "each",
          category: "finished_good",
          tracking: { kind: "lot_tracked", expiry: "required" },
          lifecycle: "active",
          occurredAt,
        },
      },
      {
        kind: "inventory_position",
        resource: {
          id: "position_cookie_cafe",
          revision: 1,
          inventoryItemId: "inventory_cookie",
          locationId: "location_nuki_cafe",
          balance: {
            kind: "accounted",
            onHand: { amount: 0, scale: 0, unit: "each" },
            allocated: { amount: 0, scale: 0, unit: "each" },
            available: { amount: 0, scale: 0, unit: "each" },
          },
          occurredAt,
        },
      },
    ],
    signer: {
      keyId: "key_commerce_low_stock",
      algorithm: "ed25519",
      signature: "signature",
    },
  };
}

function oatReceiptDelivery(): CommerceDeliveryV1 {
  const occurredAt = "2026-08-14T09:30:00Z";
  return {
    schemaVersion: "commerce.commerce-delivery.v1",
    deliveryId: "delivery_oat_receipt",
    organisationId: ORGANISATION_ID.ok
      ? ORGANISATION_ID.value
      : "organisation_commerce_low_stock",
    merchantId: "merchant_nuki_cafe",
    merchantRevision: 3,
    observedAt: occurredAt,
    observations: [
      {
        kind: "inventory_position",
        resource: {
          id: "position_oat_milk_cafe",
          revision: 2,
          inventoryItemId: "inventory_oat_milk",
          locationId: "location_nuki_cafe",
          balance: {
            kind: "accounted",
            onHand: { amount: 8_000, scale: 0, unit: "milliliter" },
            allocated: { amount: 0, scale: 0, unit: "milliliter" },
            available: { amount: 8_000, scale: 0, unit: "milliliter" },
          },
          occurredAt,
        },
      },
      {
        kind: "inventory_movement",
        resource: {
          id: "movement_oat_receipt_20260814",
          inventoryItemId: "inventory_oat_milk",
          locationId: "location_nuki_cafe",
          change: {
            kind: "increase",
            quantity: { amount: 8_000, scale: 0, unit: "milliliter" },
            reason: {
              kind: "receipt",
              purchase: { kind: "unlinked" },
              receiptId: "receipt_oat_milk",
              receiptLineId: "receipt_line_oat_milk_accepted",
            },
          },
          occurredAt,
          idempotencyKey: "scenario_cafe_patisserie_v2:receive_oat_milk:1",
        },
      },
      {
        kind: "inventory_lot",
        resource: {
          id: "lot_receipt_line_oat_milk_accepted",
          lotCode: "OAT-20260814-A",
          inventoryItemId: "inventory_oat_milk",
          locationId: "location_nuki_cafe",
          revision: 1,
          sourceMovementId: "movement_oat_receipt_20260814",
          receivedQuantity: { amount: 8_000, scale: 0, unit: "milliliter" },
          remainingQuantity: { amount: 8_000, scale: 0, unit: "milliliter" },
          expiry: { kind: "expires", expiresAt: "2026-08-21T00:00:00.000Z" },
          lifecycle: { state: "available" },
          occurredAt,
        },
      },
    ],
    signer: {
      keyId: "key_commerce_low_stock",
      algorithm: "ed25519",
      signature: "signature",
    },
  };
}
