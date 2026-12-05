-- Regional database patch (Plan 107).
--
-- Phase 1B (D2): creates kitchen_product_workflow as the single Kitchen owner
-- of (organisation_id, location_id, inventory_item_id) -> workflow_id, copies
-- existing robot-level workflow links from bake_stock_level, and rebuilds
-- bake_stock_level without the duplicate workflow_id column.
--
-- Apply once to each bound regional database before releasing Plan 107.
CREATE TABLE IF NOT EXISTS kitchen_product_workflow (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  location_id TEXT NOT NULL CHECK (length(location_id) BETWEEN 1 AND 128),
  inventory_item_id TEXT NOT NULL CHECK (length(inventory_item_id) BETWEEN 1 AND 255),
  workflow_id TEXT NOT NULL CHECK (length(workflow_id) BETWEEN 1 AND 128),
  output_destination_id TEXT CHECK (
    output_destination_id IS NULL OR length(output_destination_id) BETWEEN 1 AND 128
  ),
  revision INTEGER NOT NULL CHECK (revision > 0),
  set_by TEXT NOT NULL,
  set_at INTEGER NOT NULL CHECK (set_at >= 0),
  PRIMARY KEY (organisation_id, location_id, inventory_item_id)
);

CREATE INDEX IF NOT EXISTS idx_kitchen_product_workflow_org_workflow
  ON kitchen_product_workflow (organisation_id, workflow_id);

INSERT OR IGNORE INTO kitchen_product_workflow (
  organisation_id,
  location_id,
  inventory_item_id,
  workflow_id,
  output_destination_id,
  revision,
  set_by,
  set_at
)
SELECT
  organisation_id,
  kitchen_location,
  inventory_item_id,
  workflow_id,
  NULL,
  1,
  set_by,
  set_at
FROM bake_stock_level
WHERE workflow_id IS NOT NULL AND kitchen_location IS NOT NULL;

CREATE TABLE bake_stock_level_plan_107 (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  inventory_item_id TEXT NOT NULL CHECK (length(inventory_item_id) BETWEEN 1 AND 255),
  product_name TEXT NOT NULL CHECK (length(product_name) BETWEEN 1 AND 120),
  level_pieces INTEGER NOT NULL CHECK (level_pieces BETWEEN 1 AND 10000),
  pieces_per_group INTEGER NOT NULL CHECK (pieces_per_group BETWEEN 1 AND 1000),
  kitchen_location TEXT CHECK (kitchen_location IS NULL OR length(kitchen_location) BETWEEN 1 AND 64),
  revision INTEGER NOT NULL CHECK (revision > 0),
  set_by TEXT NOT NULL,
  set_at INTEGER NOT NULL CHECK (set_at >= 0),
  PRIMARY KEY (organisation_id, inventory_item_id)
);

INSERT INTO bake_stock_level_plan_107 (
  organisation_id,
  inventory_item_id,
  product_name,
  level_pieces,
  pieces_per_group,
  kitchen_location,
  revision,
  set_by,
  set_at
)
SELECT
  organisation_id,
  inventory_item_id,
  product_name,
  level_pieces,
  pieces_per_group,
  kitchen_location,
  revision,
  set_by,
  set_at
FROM bake_stock_level;

DROP TABLE bake_stock_level;
ALTER TABLE bake_stock_level_plan_107 RENAME TO bake_stock_level;
