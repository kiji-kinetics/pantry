import type { CommerceDatabase } from "../../database.ts";

export const FOOD_SERVICE_ENTITY_TYPES = [
  "menu",
  "recipe_revision",
  "preparation_ticket",
  "production_batch",
  "stock_policy",
  "modifier_group_revision",
  "preparation_station",
] as const;

type FoodServiceEntityType = (typeof FOOD_SERVICE_ENTITY_TYPES)[number];

export const FOOD_SERVICE_ENTITY_ROWS = {
  table: "food_service_resource",
  idColumn: "resource_id",
  lifecycleColumn: "lifecycle_state",
  payloadColumn: "resource_json",
  occurredAt:
    "COALESCE(json_extract(resource_json, '$.occurredAt'), json_extract(resource_json, '$.provenance.occurredAt'))",
} as const;

export function foodServiceLatestRevision(alias: string): string {
  return `${alias}.revision = (
      SELECT MAX(latest.revision)
      FROM food_service_resource AS latest
      WHERE latest.merchant_id = ${alias}.merchant_id
        AND latest.resource_kind = ${alias}.resource_kind
        AND latest.resource_id = ${alias}.resource_id
    )`;
}

export function latestFoodServiceResources(
  kinds: readonly FoodServiceEntityType[],
): string {
  return `food_service_resource AS resource
     WHERE resource.resource_kind IN (${kinds.map((kind) => `'${kind}'`).join(", ")})
       AND ${foodServiceLatestRevision("resource")}`;
}

export function readShipmentProductionBatches(
  database: CommerceDatabase,
  merchantId: string,
): readonly Readonly<{ sourceId: string; targetId: string }>[] {
  return database
    .prepare(
      `SELECT shipment.resource_id AS sourceId, batch.resource_id AS targetId
     FROM shipment AS shipment
     JOIN food_service_resource AS batch
       ON batch.merchant_id = shipment.merchant_id
      AND batch.resource_kind = 'production_batch'
      AND ${foodServiceLatestRevision("batch")}
      AND json_extract(batch.resource_json, '$.demand.shipmentId') = shipment.resource_id
     WHERE shipment.merchant_id = ?`,
    )
    .all<Readonly<{ sourceId: string; targetId: string }>>(merchantId);
}

export function readLatestFoodServiceResourceJson(
  database: CommerceDatabase,
  merchantId: string,
  kind: FoodServiceEntityType,
  resourceId: string,
): string | undefined {
  return database
    .prepare(
      `SELECT resource_json AS resourceJson
       FROM food_service_resource
      WHERE merchant_id = ? AND resource_kind = ? AND resource_id = ?
      ORDER BY revision DESC LIMIT 1`,
    )
    .get<Readonly<{ resourceJson: string }>>(merchantId, kind, resourceId)
    ?.resourceJson;
}

export function readStockPoliciesOfPosition(
  database: CommerceDatabase,
  merchantId: string,
  inventoryPositionId: string,
): readonly string[] {
  return database
    .prepare(
      `SELECT policy.resource_id AS policyId
       FROM inventory_position AS position
       JOIN food_service_resource AS policy
         ON policy.merchant_id = position.merchant_id
        AND policy.resource_kind = 'stock_policy'
        AND ${foodServiceLatestRevision("policy")}
        AND json_extract(policy.resource_json, '$.inventoryItemId') = position.inventory_item_id
        AND json_extract(policy.resource_json, '$.locationId') = position.location_id
      WHERE position.merchant_id = ? AND position.inventory_position_id = ?`,
    )
    .all<Readonly<{ policyId: string }>>(merchantId, inventoryPositionId)
    .map((row) => row.policyId);
}
