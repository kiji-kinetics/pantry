// The history of past days for the sell-out journeys (Plan 106): the stock
// changes and the asks of days before the journey starts. A Platform journey
// posts the fixture Worker's `past_stock_movements` and `past_sell_out_asks`
// scenarios; with `past_sales_at` (copies of one real sale at given times)
// they give the engine's sell-out report the days that a bake plan reads.
// Each row is what the engine's own command writes at that time, through the
// same writer; only the time is in the past.
import { parseInventoryMovement } from "@kiji-kinetics/commerce-client";
import { isRecord } from "@kiji-kinetics/std";

import { ORDER_PLACED_AT_SQL } from "../../../src/commerce-authority/order-times.ts";
import type { CommerceDatabase } from "../../../src/database.ts";
import { insertReconciliationMovement } from "../../../src/inventory-persistence.ts";
import { writeSellOutAsk } from "../../../src/plugins/food-service/index.ts";

/** A person's stock change on a past day: a bake by hand, or a discard at close. */
type PastStockMovement = Readonly<{
  inventoryItemId: string;
  kind: "bake" | "waste";
  pieces: number;
  at: string;
}>;

/**
 * Stock changes of past days on each item's one counted position, as an
 * adjustment writes them: a bake by hand is a `correction` increase (as the
 * Bakes page records one), and the pieces discarded at close are a `waste`
 * decrease (as Close the day records them). The position's count does not
 * change: the journey gives each past day as many pieces out as in.
 */
export function writePastStockMovements(
  database: CommerceDatabase,
  merchantId: string,
  raw: unknown,
): Readonly<{ movements: number }> {
  if (!Array.isArray(raw))
    throw new Error("Fixture input movements must be a list");
  const movements = raw.map(pastStockMovement);
  database.transaction(() => {
    movements.forEach((movement, index) => {
      const position = database
        .prepare(
          `SELECT inventory_position_id AS positionId, location_id AS locationId
           FROM inventory_position
           WHERE merchant_id = ? AND inventory_item_id = ? AND balance_kind = 'accounted'`,
        )
        .all<Readonly<{ positionId: string; locationId: string }>>(
          merchantId,
          movement.inventoryItemId,
        );
      const [only, ...others] = position;
      if (only === undefined || others.length > 0)
        throw new Error(
          `${movement.inventoryItemId} needs one counted position`,
        );
      const id = `movement_past_${movement.kind}_${index + 1}_${Date.parse(movement.at)}`;
      const quantity = {
        amount: movement.pieces,
        scale: 0,
        unit: "each",
      } as const;
      insertReconciliationMovement(
        database,
        merchantId,
        only.positionId,
        parseInventoryMovement({
          id,
          inventoryItemId: movement.inventoryItemId,
          locationId: only.locationId,
          change:
            movement.kind === "bake"
              ? {
                  kind: "increase",
                  quantity,
                  reason: { kind: "correction", explanation: "Baked by hand." },
                }
              : {
                  kind: "decrease",
                  quantity,
                  reason: {
                    kind: "waste",
                    explanation: "Left on the counter at close.",
                  },
                  lotAllocation: { kind: "not_tracked" },
                },
          occurredAt: movement.at,
          idempotencyKey: `fixture:${id}`,
        }),
      );
    });
    keepTimeOrder(database, merchantId, "stock_movement");
  });
  return { movements: movements.length };
}

/**
 * The engine writes each order and stock movement when it occurs, so its
 * reads of a window scan them newest first by insertion and stop at the
 * first one older than the window (`scanNewestFirst`). Rows of past days
 * that the fixture writes now must sit before the rows of today: this puts
 * the merchant's rows of the table in the order of their times again.
 */
export function keepTimeOrder(
  database: CommerceDatabase,
  merchantId: string,
  table: "commerce_order" | "stock_movement",
): void {
  const time =
    table === "commerce_order" ? ORDER_PLACED_AT_SQL : "o.occurred_at";
  const top =
    database
      .prepare(`SELECT MAX(rowid) AS top FROM ${table}`)
      .get<Readonly<{ top: number | null }>>()?.top ?? 0;
  const rows = database
    .prepare(
      `SELECT o.rowid AS id FROM ${table} o WHERE o.merchant_id = ? ORDER BY ${time}, o.rowid`,
    )
    .all<Readonly<{ id: number }>>(merchantId);
  const move = database.prepare(
    `UPDATE ${table} SET rowid = ? WHERE rowid = ?`,
  );
  // The new rowids are above every row of the table, so no two meet.
  rows.forEach((row, index) => move.run(top + 1 + index, row.id));
}

/** Customers who asked for a product off sale on past days, as the ask command writes them. */
export function writePastSellOutAsks(
  database: CommerceDatabase,
  merchantId: string,
  raw: unknown,
): Readonly<{ asks: number }> {
  if (!Array.isArray(raw)) throw new Error("Fixture input asks must be a list");
  database.transaction(() => {
    for (const ask of raw) {
      if (
        !isRecord(ask) ||
        typeof ask.askId !== "string" ||
        typeof ask.locationId !== "string" ||
        typeof ask.variantId !== "string" ||
        !isInstant(ask.at)
      )
        throw new Error(
          "Fixture ask needs askId, locationId, variantId and at",
        );
      writeSellOutAsk(database, merchantId, {
        askId: ask.askId,
        locationId: ask.locationId,
        variantId: ask.variantId,
        askedAt: new Date(ask.at).toISOString(),
        source: "counter",
      });
    }
  });
  return { asks: raw.length };
}

/** ISO instants, each in the past, for `past_sales_at`. */
export function pastInstants(raw: unknown, now: string): readonly string[] {
  if (!Array.isArray(raw) || raw.length === 0 || !raw.every(isInstant))
    throw new Error("Fixture input times must be a list of ISO instants");
  const times = raw.map((time) => new Date(time).toISOString());
  if (times.some((time) => time >= now))
    throw new Error("Fixture times must be in the past");
  return times;
}

function pastStockMovement(raw: unknown): PastStockMovement {
  if (
    !isRecord(raw) ||
    typeof raw.inventoryItemId !== "string" ||
    (raw.kind !== "bake" && raw.kind !== "waste") ||
    typeof raw.pieces !== "number" ||
    !Number.isInteger(raw.pieces) ||
    raw.pieces < 1 ||
    !isInstant(raw.at)
  )
    throw new Error(
      "Fixture movement needs inventoryItemId, kind (bake or waste), pieces and at",
    );
  return {
    inventoryItemId: raw.inventoryItemId,
    kind: raw.kind,
    pieces: raw.pieces,
    at: new Date(raw.at).toISOString(),
  };
}

function isInstant(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}
