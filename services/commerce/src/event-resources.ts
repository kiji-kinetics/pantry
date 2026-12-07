// The index of each live event by the records that its delivery observed
// (schema 103). The two writers of the outbox call it in the transaction of
// the delivery; `readResourceEvents` in event-feed.ts reads it.
import type { CommerceDatabase } from "./database.ts";

/** The rows of the deliveries that `filter` selects. */
function eventResourceRows(filter: string): string {
  return `INSERT OR IGNORE INTO event_resource (
  merchant_id, resource_kind, resource_id, merchant_revision, delivery_id,
  resource_revision
)
SELECT merchant_id, resource_kind, resource_id, merchant_revision,
       delivery_id, resource_revision
FROM (
  SELECT outbox.merchant_id AS merchant_id,
         CASE json_extract(observation.value, '$.kind')
           WHEN 'commerce_order' THEN 'order'
           ELSE json_extract(observation.value, '$.kind') END AS resource_kind,
         CASE json_extract(observation.value, '$.kind')
           WHEN 'menu' THEN json_extract(observation.value, '$.resource.menuId')
           WHEN 'modifier_group_revision'
             THEN json_extract(observation.value, '$.resource.modifierGroupId')
           WHEN 'recipe_revision'
             THEN json_extract(observation.value, '$.resource.recipeId')
           WHEN 'preparation_station'
             THEN json_extract(observation.value, '$.resource.stationId')
           WHEN 'preparation_ticket'
             THEN json_extract(observation.value, '$.resource.ticketId')
           WHEN 'production_batch'
             THEN json_extract(observation.value, '$.resource.productionBatchId')
           WHEN 'stock_policy'
             THEN json_extract(observation.value, '$.resource.stockPolicyId')
           ELSE json_extract(observation.value, '$.resource.id') END
           AS resource_id,
         outbox.merchant_revision AS merchant_revision,
         outbox.delivery_id AS delivery_id,
         -- A movement has no revision: it is written once.
         COALESCE(json_extract(observation.value, '$.resource.revision'), 1)
           AS resource_revision
  FROM observation_outbox AS outbox,
       json_each(outbox.delivery_json, '$.observations') AS observation
  WHERE ${filter}
)
WHERE typeof(resource_kind) = 'text' AND typeof(resource_id) = 'text'
  AND typeof(resource_revision) = 'integer' AND resource_revision > 0`;
}

/**
 * Indexes one stored delivery by each record that it observed, so that
 * `readResourceEvents` finds the history of a record. A delivery with no
 * observation names no record. The row goes with its delivery.
 */
export function indexEventResources(
  database: CommerceDatabase,
  deliveryId: string,
): void {
  database.prepare(eventResourceRows("outbox.delivery_id = ?")).run(deliveryId);
}

/** Indexes every live event: the data step of schema 103. */
export function indexAllEventResources(database: CommerceDatabase): void {
  database.exec(eventResourceRows("1 = 1"));
}
