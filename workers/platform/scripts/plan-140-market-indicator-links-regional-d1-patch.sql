-- Regional database patch: Plan 140. Per-Organisation links from stock items
-- to shared Japan market indicators for fallback recipe costing. Apply to each
-- bound regional database before the release.
CREATE TABLE IF NOT EXISTS bakery_item_market_indicator (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  inventory_item_id TEXT NOT NULL CHECK (length(inventory_item_id) BETWEEN 1 AND 160),
  indicator_id TEXT NOT NULL CHECK (length(indicator_id) BETWEEN 3 AND 120),
  linked_by_user_id TEXT NOT NULL CHECK (length(linked_by_user_id) BETWEEN 1 AND 128),
  linked_at INTEGER NOT NULL CHECK (linked_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0),
  PRIMARY KEY (organisation_id, inventory_item_id)
) STRICT;
