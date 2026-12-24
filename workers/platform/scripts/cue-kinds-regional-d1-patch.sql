-- Regional database patch: the cues that nothing tells (FND-03).
--   Tables cue_subscription and cue_binding: the rules for payment_failed,
--   inventory_shortage, order_unshipped, tracking_stalled, delivery_exception
--   and cancellation_refund_proposed go. No module told these cues, so no rule
--   ran. A shop with a rule for inventory_shortage and none for
--   inventory_low_stock first gets that one, as the feed drain did before.
--
-- The new Platform does not write or read these rules. Apply this patch to each
-- deployed REGIONAL database AFTER the Platform upload, so that an activation in
-- the old Platform cannot write one again:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/cue-kinds-regional-d1-patch.sql
-- A second run changes nothing.
INSERT INTO cue_subscription (
  organisation_id, subscription_id, version, surface_scope, source, event_type,
  condition, action, tier, debounce_ms, max_per_hour, enabled
)
SELECT organisation_id, 'onboarding-commerce-inventory-low-stock', 1,
       surface_scope, source, 'inventory_low_stock', NULL,
       json_object(
         'kind', 'propose',
         'template', 'Inventory crossed the stock policy reorder point. Review the item and propose replenishment.',
         'delivery', json_object('kind', 'immediate')
       ), 1, 1800000, 6, 1
  FROM cue_subscription AS shortage
 WHERE subscription_id = 'onboarding-commerce-inventory-shortage' AND enabled = 1
   AND NOT EXISTS (
     SELECT 1 FROM cue_subscription AS low_stock
      WHERE low_stock.organisation_id = shortage.organisation_id
        AND low_stock.event_type = 'inventory_low_stock'
   );
DELETE FROM cue_subscription
 WHERE event_type IN (
   'payment_failed', 'inventory_shortage', 'order_unshipped',
   'tracking_stalled', 'delivery_exception', 'cancellation_refund_proposed'
 );
DELETE FROM cue_binding
 WHERE cue_event_type IN (
   'payment_failed', 'inventory_shortage', 'order_unshipped',
   'tracking_stalled', 'delivery_exception', 'cancellation_refund_proposed'
 );
