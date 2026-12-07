-- Plan 109: the price sensitivity of each product in the cost plan, for the
-- price test of Costs & margins. Null is "normal". Apply to each bound
-- regional database before the release.
ALTER TABLE bakery_cost_product_plan ADD COLUMN price_sensitivity TEXT CHECK (price_sensitivity IS NULL OR price_sensitivity IN ('little', 'normal', 'a_lot'));
