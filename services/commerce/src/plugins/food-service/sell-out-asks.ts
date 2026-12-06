// The customers who asked for a product that was off sale (Plan 106). Staff
// record one ask with one tap on the Register, or the agent records it from a
// message. A row holds the time and the product, and no customer data.
import type { CommerceDatabase } from "../../database.ts";

export type SellOutAsk = Readonly<{
  askId: string;
  locationId: string;
  variantId: string;
  askedAt: string;
  source: "counter" | "agent";
}>;

export function readSellOutAsk(
  database: CommerceDatabase,
  merchantId: string,
  askId: string,
): SellOutAsk | undefined {
  return database
    .prepare(
      `SELECT ask_id AS askId, location_id AS locationId, variant_id AS variantId,
              asked_at AS askedAt, source
       FROM sell_out_ask WHERE merchant_id = ? AND ask_id = ?`,
    )
    .get<SellOutAsk>(merchantId, askId);
}

/** The asks of a location in a half-open window, in the order of time. */
export function readSellOutAsks(
  database: CommerceDatabase,
  merchantId: string,
  locationId: string,
  window: Readonly<{ start: string; end: string }>,
): readonly SellOutAsk[] {
  return database
    .prepare(
      `SELECT ask_id AS askId, location_id AS locationId, variant_id AS variantId,
              asked_at AS askedAt, source
       FROM sell_out_ask
       WHERE merchant_id = ? AND location_id = ? AND asked_at >= ? AND asked_at < ?
       ORDER BY asked_at`,
    )
    .all<SellOutAsk>(merchantId, locationId, window.start, window.end);
}

export function writeSellOutAsk(
  database: CommerceDatabase,
  merchantId: string,
  ask: SellOutAsk,
): void {
  database
    .prepare(
      `INSERT INTO sell_out_ask (
         merchant_id, ask_id, location_id, variant_id, asked_at, source
       ) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      merchantId,
      ask.askId,
      ask.locationId,
      ask.variantId,
      ask.askedAt,
      ask.source,
    );
}

export function deleteSellOutAsk(
  database: CommerceDatabase,
  merchantId: string,
  askId: string,
): void {
  database
    .prepare("DELETE FROM sell_out_ask WHERE merchant_id = ? AND ask_id = ?")
    .run(merchantId, askId);
}
