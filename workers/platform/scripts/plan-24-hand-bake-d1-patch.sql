-- Regional database patch (Plan 24, hand bakes). Alters table
-- bake_stock_level (workflow_id and kitchen_location may both be NULL: a
-- person bakes the product by hand), and adds table bake_hand_record and the
-- indexes bake_hand_record_recent and bake_hand_record_unsettled.
--
-- SQLite cannot drop a NOT NULL, so the patch builds bake_stock_level again:
-- create, copy all rows, drop, rename. No table, index, view or trigger
-- references bake_stock_level. Apply it once to each bound regional database,
-- before the release. The Worker of the old release keeps working with the
-- new table, because it writes both columns. D1 runs the file as one
-- transaction: a failure leaves the old table as it was.
--
-- Run it a second time only after a failure. A second run on a patched
-- database copies the rows again and changes nothing.
DROP TABLE IF EXISTS bake_stock_level_rebuilt;
CREATE TABLE bake_stock_level_rebuilt (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  inventory_item_id TEXT NOT NULL CHECK (length(inventory_item_id) BETWEEN 1 AND 255),
  product_name TEXT NOT NULL CHECK (length(product_name) BETWEEN 1 AND 120),
  level_pieces INTEGER NOT NULL CHECK (level_pieces BETWEEN 1 AND 10000),
  pieces_per_group INTEGER NOT NULL CHECK (pieces_per_group BETWEEN 1 AND 1000),
  workflow_id TEXT CHECK (workflow_id IS NULL OR length(workflow_id) BETWEEN 1 AND 128),
  kitchen_location TEXT CHECK (kitchen_location IS NULL OR length(kitchen_location) BETWEEN 1 AND 64),
  revision INTEGER NOT NULL CHECK (revision > 0),
  set_by TEXT NOT NULL,
  set_at INTEGER NOT NULL CHECK (set_at >= 0),
  PRIMARY KEY (organisation_id, inventory_item_id),
  CHECK ((workflow_id IS NULL) = (kitchen_location IS NULL))
);
INSERT INTO bake_stock_level_rebuilt (
  organisation_id, inventory_item_id, product_name, level_pieces,
  pieces_per_group, workflow_id, kitchen_location, revision, set_by, set_at)
SELECT organisation_id, inventory_item_id, product_name, level_pieces,
       pieces_per_group, workflow_id, kitchen_location, revision, set_by, set_at
  FROM bake_stock_level;
DROP TABLE bake_stock_level;
ALTER TABLE bake_stock_level_rebuilt RENAME TO bake_stock_level;

-- Plan 24, hand bakes: one bake that a person made and recorded. The row holds
-- the intent before the counter stock changes: target_pieces is the count that
-- the person gave, and good_pieces the count that the counter stock has. Each
-- intent takes the next revision, and one stock change has one key, made from
-- the record id and the revision. The pieces that were planned and are not
-- good are waste of the record; they never enter the stock.
CREATE TABLE IF NOT EXISTS bake_hand_record (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  record_id TEXT NOT NULL CHECK (length(record_id) BETWEEN 1 AND 64),
  inventory_item_id TEXT NOT NULL CHECK (length(inventory_item_id) BETWEEN 1 AND 255),
  product_name TEXT NOT NULL CHECK (length(product_name) BETWEEN 1 AND 120),
  stock_location_id TEXT NOT NULL CHECK (length(stock_location_id) BETWEEN 1 AND 255),
  state TEXT NOT NULL CHECK (state IN ('recording', 'recorded', 'correcting', 'undoing', 'undone', 'refused')),
  planned_pieces INTEGER NOT NULL CHECK (planned_pieces BETWEEN 1 AND 10000),
  good_pieces INTEGER NOT NULL CHECK (good_pieces BETWEEN 0 AND 10000),
  target_pieces INTEGER NOT NULL CHECK (target_pieces BETWEEN 0 AND 10000),
  revision INTEGER NOT NULL CHECK (revision > 0),
  recorded_by TEXT NOT NULL CHECK (length(recorded_by) BETWEEN 1 AND 128),
  recorded_role TEXT NOT NULL CHECK (recorded_role IN ('owner', 'admin', 'operator')),
  recorded_at INTEGER NOT NULL CHECK (recorded_at >= 0),
  changed_by TEXT NOT NULL CHECK (length(changed_by) BETWEEN 1 AND 128),
  changed_at INTEGER NOT NULL CHECK (changed_at >= 0),
  stock_receipt_id TEXT CHECK (stock_receipt_id IS NULL OR length(stock_receipt_id) BETWEEN 1 AND 255),
  undone_by TEXT,
  undone_at INTEGER,
  PRIMARY KEY (organisation_id, record_id),
  CHECK (state <> 'recorded' OR good_pieces = target_pieces),
  CHECK (state NOT IN ('recording', 'refused', 'undone') OR good_pieces = 0),
  CHECK (state NOT IN ('undoing', 'undone') OR target_pieces = 0),
  CHECK ((state = 'undone') = (undone_at IS NOT NULL)),
  CHECK ((undone_by IS NULL) = (undone_at IS NULL))
);
CREATE INDEX IF NOT EXISTS bake_hand_record_recent
  ON bake_hand_record (organisation_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS bake_hand_record_unsettled
  ON bake_hand_record (organisation_id, inventory_item_id)
  WHERE state IN ('recording', 'correcting', 'undoing');
