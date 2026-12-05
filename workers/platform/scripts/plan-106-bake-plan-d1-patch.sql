-- Plan 106 phase 2: the bake plan.
-- Apply ONE time to each deployed REGIONAL database before the release that
-- reads it:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/plan-106-bake-plan-d1-patch.sql
-- Alters table bake_stock_level: it gains decide_by_minute (D8) and
-- limit_pieces (D12). Both are null on every row, so no level changes. The
-- Platform before this release names its columns, so it reads and writes the
-- table as before.
-- Adds the table bake_stock_level_day (the level of one weekday), the table
-- bake_plan_step with its index idx_bake_plan_step_item (the accepted steps)
-- and the table bake_plan_dismissal (the dismissed suggestions).
-- Do not apply it a second time: the second run finds the new columns.
ALTER TABLE bake_stock_level ADD COLUMN decide_by_minute INTEGER CHECK (decide_by_minute IS NULL OR decide_by_minute BETWEEN -1440 AND 1439);
ALTER TABLE bake_stock_level ADD COLUMN limit_pieces INTEGER CHECK (limit_pieces IS NULL OR limit_pieces BETWEEN 1 AND 10000);

CREATE TABLE IF NOT EXISTS bake_stock_level_day (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  inventory_item_id TEXT NOT NULL CHECK (length(inventory_item_id) BETWEEN 1 AND 255),
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  level_pieces INTEGER NOT NULL CHECK (level_pieces BETWEEN 1 AND 10000),
  previous_pieces INTEGER CHECK (previous_pieces IS NULL OR previous_pieces BETWEEN 1 AND 10000),
  effective_from TEXT NOT NULL CHECK (effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  time_zone TEXT NOT NULL CHECK (length(time_zone) BETWEEN 1 AND 64),
  revision INTEGER NOT NULL CHECK (revision > 0),
  set_by TEXT NOT NULL,
  set_at INTEGER NOT NULL CHECK (set_at >= 0),
  PRIMARY KEY (organisation_id, inventory_item_id, weekday)
);

CREATE TABLE IF NOT EXISTS bake_plan_step (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  step_id TEXT NOT NULL CHECK (length(step_id) BETWEEN 1 AND 64),
  inventory_item_id TEXT NOT NULL CHECK (length(inventory_item_id) BETWEEN 1 AND 255),
  product_name TEXT NOT NULL CHECK (length(product_name) BETWEEN 1 AND 120),
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  kind TEXT NOT NULL CHECK (kind IN ('level', 'price')),
  from_value INTEGER NOT NULL CHECK (from_value >= 0),
  to_value INTEGER NOT NULL CHECK (to_value >= 0),
  margin_minor INTEGER CHECK (margin_minor IS NULL OR margin_minor >= 0),
  first_date TEXT NOT NULL CHECK (first_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
  accepted_by TEXT NOT NULL,
  accepted_at INTEGER NOT NULL CHECK (accepted_at >= 0),
  PRIMARY KEY (organisation_id, step_id)
);

CREATE INDEX IF NOT EXISTS idx_bake_plan_step_item
  ON bake_plan_step (organisation_id, inventory_item_id, weekday, accepted_at);

CREATE TABLE IF NOT EXISTS bake_plan_dismissal (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  inventory_item_id TEXT NOT NULL CHECK (length(inventory_item_id) BETWEEN 1 AND 255),
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  dismissed_date TEXT NOT NULL CHECK (dismissed_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  dismissed_by TEXT NOT NULL,
  dismissed_at INTEGER NOT NULL CHECK (dismissed_at >= 0),
  PRIMARY KEY (organisation_id, inventory_item_id, weekday)
);
