import type {
  InventoryPositionStock,
  InventoryQuantity,
} from "@kiji-kinetics/area-commerce-contract/server/stock-positions";
import type { CounterStockChange } from "./commands";

/**
 * The counter pieces that Kitchen last saw for each inventory position that
 * Commerce counts in pieces (Plan 24 S1). The engine feed gives the stock of
 * a position after a change; a fall below a bake level also needs the stock
 * before it. The table is in the Organisation Actor, which runs the bake
 * commands one at a time.
 */
export function createBakeCounterMemorySchema(sql: SqlStorage): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS bake_counter_memory (
    inventory_item_id TEXT NOT NULL,
    location_id TEXT NOT NULL,
    position_revision INTEGER NOT NULL CHECK (position_revision >= 1),
    pieces INTEGER NOT NULL,
    PRIMARY KEY (inventory_item_id, location_id)
  )`);
  carryReadCopyPieces(sql);
}

/**
 * An Actor from before Refactor 19 step 5 holds the read copy of the shop,
 * which the commerce schema drops after this. The pieces of each position in
 * `each` go into the memory first, so that the first change after the
 * upgrade still has the pieces before it. An Actor without the copy writes
 * nothing.
 */
function carryReadCopyPieces(sql: SqlStorage): void {
  const copy = sql
    .exec(
      `SELECT 1 FROM sqlite_master
       WHERE type = 'table' AND name = 'commerce_projection'`,
    )
    .toArray();
  if (copy.length === 0) return;
  sql.exec(`INSERT OR IGNORE INTO bake_counter_memory (
      inventory_item_id, location_id, position_revision, pieces
    )
    SELECT json_extract(projection_json, '$.projection.inventoryItemId'),
           json_extract(projection_json, '$.projection.locationId'),
           revision,
           json_extract(projection_json, '$.projection.balance.available.amount')
    FROM commerce_projection
    WHERE projection_kind = 'inventory_position'
      AND revision >= 1
      AND json_type(projection_json, '$.projection.inventoryItemId') = 'text'
      AND json_type(projection_json, '$.projection.locationId') = 'text'
      AND json_extract(projection_json, '$.projection.balance.available.unit') = 'each'
      AND json_extract(projection_json, '$.projection.balance.available.scale') = 0
      AND json_type(projection_json, '$.projection.balance.available.amount') = 'integer'`);
}

type MemoryRow = Record<string, SqlStorageValue> & {
  readonly position_revision: number;
  readonly pieces: number;
};

/**
 * Keeps the pieces of each position in the delivery and answers each change
 * with the pieces before it. A position that the memory holds at the same or
 * a later revision changes nothing: a replayed or late delivery writes no
 * row. Null before is the first stock that Kitchen sees of a position.
 */
export function rememberCounterPieces(
  sql: SqlStorage,
  positions: readonly InventoryPositionStock[],
): readonly CounterStockChange[] {
  const changes: CounterStockChange[] = [];
  for (const position of positions) {
    const afterPieces = pieceCount(position.available);
    if (afterPieces === null) continue;
    const known = sql
      .exec<MemoryRow>(
        `SELECT position_revision, pieces FROM bake_counter_memory
         WHERE inventory_item_id = ? AND location_id = ?`,
        position.inventoryItemId,
        position.locationId,
      )
      .toArray()[0];
    if (known !== undefined && known.position_revision >= position.revision)
      continue;
    sql.exec(
      `INSERT INTO bake_counter_memory (
         inventory_item_id, location_id, position_revision, pieces
       ) VALUES (?, ?, ?, ?)
       ON CONFLICT (inventory_item_id, location_id) DO UPDATE SET
         position_revision = excluded.position_revision,
         pieces = excluded.pieces`,
      position.inventoryItemId,
      position.locationId,
      position.revision,
      afterPieces,
    );
    changes.push({
      inventoryItemId: position.inventoryItemId,
      locationId: position.locationId,
      beforePieces: known?.pieces ?? null,
      afterPieces,
    });
  }
  return changes;
}

/** Pieces of a quantity counted in `each`; null for any other unit. */
export function pieceCount(quantity: InventoryQuantity): number | null {
  return quantity.unit === "each"
    ? Math.floor(quantity.amount / 10 ** quantity.scale)
    : null;
}
