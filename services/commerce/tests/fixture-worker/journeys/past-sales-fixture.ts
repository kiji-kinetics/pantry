// Past sales for journeys: copies of one real sale, so that a journey can
// have thousands of orders without ringing each one up. The engine's
// journeys call it directly; Platform journeys post the fixture Worker's
// `past_sales` scenario.
import type { CommerceDatabase } from "../../../src/database.ts";
import { refreshCommerceRelationshipRelation } from "../../../src/entity-plane/commerce-relationship-relation.ts";

/**
 * Copies of one sale's order, payment and fulfillment, each with its own id
 * and time, as the merchant's past sales. Each copy has its rows in the
 * entity index, and the relationship index has the copies' relationships, as
 * a real sale writes them.
 */
export function copyPastSales(
  database: CommerceDatabase,
  merchantId: string,
  orderId: string,
  times: readonly string[],
): void {
  const order = database.prepare(
    `INSERT INTO commerce_order (
       merchant_id, resource_id, revision, sales_channel_id, origin_kind,
       buyer_kind, lifecycle_state, order_snapshot_json, occurred_at
     )
     SELECT merchant_id, ?1, revision, sales_channel_id, origin_kind,
       buyer_kind, lifecycle_state,
       json_set(order_snapshot_json, '$.id', ?1, '$.placedAt', ?2, '$.occurredAt', ?2),
       ?2
     FROM commerce_order WHERE merchant_id = ?3 AND resource_id = ?4`,
  );
  const payment = database.prepare(
    `INSERT INTO payment (
       merchant_id, resource_id, revision, order_id, amount_minor, currency,
       lifecycle_state, payment_snapshot_json, occurred_at
     )
     SELECT merchant_id, ?1 || '_' || resource_id, revision, ?1, amount_minor,
       currency, lifecycle_state,
       json_set(payment_snapshot_json, '$.id', ?1 || '_' || resource_id, '$.orderId', ?1),
       ?2
     FROM payment WHERE merchant_id = ?3 AND order_id = ?4`,
  );
  const fulfillment = database.prepare(
    `INSERT INTO fulfillment (
       merchant_id, resource_id, revision, order_id, location_id,
       fulfillment_kind, lifecycle_state, fulfillment_snapshot_json, occurred_at
     )
     SELECT merchant_id, ?1 || '_' || resource_id, revision, ?1, location_id,
       fulfillment_kind, lifecycle_state,
       json_set(fulfillment_snapshot_json, '$.id', ?1 || '_' || resource_id, '$.orderId', ?1),
       ?2
     FROM fulfillment WHERE merchant_id = ?3 AND order_id = ?4`,
  );
  // The order keeps its id in the index; its payments and fulfillments get
  // the copy's prefix, as above.
  const indexed = database.prepare(
    `INSERT INTO commerce_entity_relation_index (
       merchant_id, entity_origin, entity_type, entity_id, revision, updated_at,
       display_name, display_name_folded, search_text_folded, payload_json
     )
     SELECT merchant_id, entity_origin, entity_type,
       CASE entity_type WHEN 'order' THEN ?1 ELSE ?1 || '_' || entity_id END,
       revision, updated_at,
       CASE entity_type WHEN 'order' THEN ?1 ELSE ?1 || '_' || entity_id END,
       CASE entity_type WHEN 'order' THEN ?1 ELSE ?1 || '_' || entity_id END,
       CASE entity_type WHEN 'order' THEN ?1 ELSE ?1 || '_' || entity_id END,
       payload_json
     FROM commerce_entity_relation_index
     WHERE merchant_id = ?3 AND entity_origin = 'system' AND (
       (entity_type = 'order' AND entity_id = ?4) OR
       (entity_type = 'payment' AND entity_id IN (
         SELECT resource_id FROM payment WHERE merchant_id = ?3 AND order_id = ?4
       )) OR
       (entity_type = 'fulfillment' AND entity_id IN (
         SELECT resource_id FROM fulfillment WHERE merchant_id = ?3 AND order_id = ?4
       ))
     )`,
  );
  database.transaction(() => {
    times.forEach((time, index) => {
      const copy = `${orderId}_past_${index + 1}`;
      for (const statement of [order, payment, fulfillment, indexed])
        statement.run(copy, time, merchantId, orderId);
    });
    refreshCommerceRelationshipRelation(database, merchantId);
  });
}
