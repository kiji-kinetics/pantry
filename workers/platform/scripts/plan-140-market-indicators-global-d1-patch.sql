-- Global database patch: Plan 140. Shared Japan indicator ingredient price
-- catalogue (canonical basket, scraper observations, and weekly history).
-- Apply to the global database (DB) before the release.
CREATE TABLE IF NOT EXISTS market_indicator_item (
  indicator_id TEXT PRIMARY KEY CHECK (length(indicator_id) BETWEEN 3 AND 120),
  market TEXT NOT NULL CHECK (market IN ('JP')),
  currency TEXT NOT NULL CHECK (currency IN ('JPY')),
  category TEXT NOT NULL CHECK (
    category IN (
      'flour_grain',
      'dairy_egg',
      'cafe_bar',
      'sugar_sweetener',
      'chocolate_cocoa',
      'nuts_fruit_spice',
      'savoury_filling',
      'packaging'
    )
  ),
  name_ja TEXT NOT NULL CHECK (length(name_ja) BETWEEN 1 AND 120),
  name_en TEXT NOT NULL CHECK (length(name_en) BETWEEN 1 AND 120),
  aliases_json TEXT NOT NULL CHECK (json_valid(aliases_json)),
  grade_note_ja TEXT NOT NULL CHECK (length(grade_note_ja) <= 160),
  grade_note_en TEXT NOT NULL CHECK (length(grade_note_en) <= 160),
  display_unit TEXT NOT NULL CHECK (display_unit IN ('kilogram', 'liter', 'each')),
  tax_rate_bps INTEGER NOT NULL CHECK (tax_rate_bps IN (800, 1000)),
  typical_pack_quantity REAL NOT NULL CHECK (typical_pack_quantity > 0),
  typical_pack_unit TEXT NOT NULL CHECK (typical_pack_unit IN ('each', 'gram', 'kilogram', 'milliliter', 'liter')),
  median_jpy_per_display_unit INTEGER CHECK (median_jpy_per_display_unit IS NULL OR median_jpy_per_display_unit > 0),
  p25_jpy_per_display_unit INTEGER CHECK (p25_jpy_per_display_unit IS NULL OR p25_jpy_per_display_unit > 0),
  p75_jpy_per_display_unit INTEGER CHECK (p75_jpy_per_display_unit IS NULL OR p75_jpy_per_display_unit > 0),
  sample_count INTEGER NOT NULL DEFAULT 0 CHECK (sample_count >= 0),
  source_count INTEGER NOT NULL DEFAULT 0 CHECK (source_count >= 0),
  change_30d_bps INTEGER,
  as_of_at INTEGER CHECK (as_of_at IS NULL OR as_of_at >= 0),
  stale INTEGER NOT NULL DEFAULT 0 CHECK (stale IN (0, 1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0)
) STRICT;

CREATE TABLE IF NOT EXISTS market_indicator_observation (
  observation_id TEXT PRIMARY KEY CHECK (length(observation_id) BETWEEN 8 AND 160),
  indicator_id TEXT NOT NULL REFERENCES market_indicator_item (indicator_id),
  source_key TEXT NOT NULL CHECK (length(source_key) BETWEEN 2 AND 40),
  external_sku TEXT NOT NULL CHECK (length(external_sku) BETWEEN 1 AND 120),
  pack_quantity REAL NOT NULL CHECK (pack_quantity > 0),
  pack_unit TEXT NOT NULL CHECK (pack_unit IN ('each', 'gram', 'kilogram', 'milliliter', 'liter')),
  price_jpy_ex_tax INTEGER NOT NULL CHECK (price_jpy_ex_tax > 0),
  jpy_per_display_unit INTEGER NOT NULL CHECK (jpy_per_display_unit > 0),
  in_stock INTEGER NOT NULL CHECK (in_stock IN (0, 1)),
  quarantined INTEGER NOT NULL DEFAULT 0 CHECK (quarantined IN (0, 1)),
  observed_at INTEGER NOT NULL CHECK (observed_at > 0),
  batch_id TEXT NOT NULL CHECK (length(batch_id) BETWEEN 1 AND 120)
) STRICT;

CREATE INDEX IF NOT EXISTS market_indicator_obs_lookup
  ON market_indicator_observation (indicator_id, observed_at DESC);

CREATE INDEX IF NOT EXISTS market_indicator_obs_source_sku
  ON market_indicator_observation (indicator_id, source_key, external_sku, observed_at DESC);

CREATE TABLE IF NOT EXISTS market_indicator_history (
  indicator_id TEXT NOT NULL REFERENCES market_indicator_item (indicator_id),
  week_start TEXT NOT NULL CHECK (week_start GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  median_jpy_per_display_unit INTEGER NOT NULL CHECK (median_jpy_per_display_unit > 0),
  p25_jpy_per_display_unit INTEGER NOT NULL CHECK (p25_jpy_per_display_unit > 0),
  p75_jpy_per_display_unit INTEGER NOT NULL CHECK (p75_jpy_per_display_unit > 0),
  sample_count INTEGER NOT NULL CHECK (sample_count > 0),
  PRIMARY KEY (indicator_id, week_start)
) STRICT;
