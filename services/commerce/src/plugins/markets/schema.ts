export const MARKET_SCHEMA = `
CREATE TABLE IF NOT EXISTS market (
  merchant_id TEXT NOT NULL,
  market_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  currency TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'inactive')),
  market_json TEXT NOT NULL CHECK (json_valid(market_json)),
  occurred_at TEXT NOT NULL,
  PRIMARY KEY (merchant_id, market_id)
) STRICT;`;
