// The tables of the food-service built-in plugin (Plan 77 step 6): menus,
// modifier groups, recipes, stations, preparation tickets, production
// batches and stock policies, each revision as one JSON row; the "sold out
// today" marks; the sell-outs of Plan 106: each period that a mark held, and
// each customer who asked for a product off sale; and the shop's opening
// hours (Plan 102). The core schema builds them right after the merchant
// tables.
export const FOOD_SERVICE_SCHEMA = `CREATE TABLE IF NOT EXISTS food_service_resource (
  merchant_id TEXT NOT NULL,
  resource_kind TEXT NOT NULL CHECK (
    resource_kind IN (
      'menu', 'modifier_group_revision', 'recipe_revision',
      'preparation_station', 'preparation_ticket', 'production_batch', 'stock_policy'
    )
  ),
  resource_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  lifecycle_state TEXT NOT NULL,
  resource_json TEXT NOT NULL CHECK (json_valid(resource_json)),
  PRIMARY KEY (merchant_id, resource_kind, resource_id, revision),
  FOREIGN KEY (merchant_id) REFERENCES merchant (merchant_id) ON DELETE CASCADE
) STRICT;
CREATE TABLE IF NOT EXISTS menu_sold_out_mark (
  merchant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  sold_out_until TEXT,
  marked_at TEXT NOT NULL,
  PRIMARY KEY (merchant_id, location_id, variant_id),
  FOREIGN KEY (merchant_id) REFERENCES merchant (merchant_id) ON DELETE CASCADE
) STRICT;
CREATE TABLE IF NOT EXISTS sold_out_mark_period (
  merchant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  marked_at TEXT NOT NULL,
  until TEXT NOT NULL,
  cleared_at TEXT,
  PRIMARY KEY (merchant_id, location_id, variant_id, marked_at),
  FOREIGN KEY (merchant_id) REFERENCES merchant (merchant_id) ON DELETE CASCADE
) STRICT;
CREATE TABLE IF NOT EXISTS sell_out_ask (
  merchant_id TEXT NOT NULL,
  ask_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  asked_at TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('counter', 'agent')),
  PRIMARY KEY (merchant_id, ask_id),
  FOREIGN KEY (merchant_id) REFERENCES merchant (merchant_id) ON DELETE CASCADE
) STRICT;
CREATE TABLE IF NOT EXISTS food_service_shop_hours (
  merchant_id TEXT NOT NULL PRIMARY KEY,
  revision INTEGER NOT NULL CHECK (revision > 0),
  hours_json TEXT NOT NULL CHECK (json_valid(hours_json)),
  updated_at TEXT NOT NULL,
  FOREIGN KEY (merchant_id) REFERENCES merchant (merchant_id) ON DELETE CASCADE
) STRICT;
`;
