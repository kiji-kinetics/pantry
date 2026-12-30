import type {
  ReconcileCommerceInventoryV1,
  CommerceMutationResultV1,
  CommerceQuantityV1,
} from "@kiji-kinetics/commerce-client";

import type { CommerceDatabase } from "../database.ts";
import {
  readInventoryLot,
  readInventoryPositionForItemLocation,
} from "../inventory-persistence.ts";
import { isAccountedPosition, scaledAmount } from "./inventory-planning.ts";
import type { MerchantRow } from "./ledger.ts";

const PASS_LIMIT = 100;

type LotExpiryOptions = Readonly<{
  database: CommerceDatabase;
  now: () => string;
  readMerchant: (merchantId: string) => MerchantRow | undefined;
  reconcileInventory: (
    command: ReconcileCommerceInventoryV1,
  ) => CommerceMutationResultV1;
}>;

type LapsedLotRow = Readonly<{ merchantId: string; lotId: string }>;

export function expireLapsedLots(options: LotExpiryOptions): string | null {
  const now = options.now();
  let written = 0;
  for (const row of lapsedLots(options.database, now)) {
    if (written === PASS_LIMIT) return now;
    const merchant = options.readMerchant(row.merchantId);
    const lot = readInventoryLot(options.database, row.merchantId, row.lotId);
    if (merchant === undefined || lot === undefined) continue;
    const position = readInventoryPositionForItemLocation(
      options.database,
      row.merchantId,
      lot.inventoryItemId,
      lot.locationId,
    );
    if (position === undefined || !isAccountedPosition(position)) continue;
    const quantity = freeWriteOff(lot.remainingQuantity, position.balance);
    if (quantity === undefined) continue;
    const expiresAt =
      lot.expiry.kind === "expires" ? lot.expiry.expiresAt : now;
    const result = options.reconcileInventory({
      schemaVersion: "commerce.reconcile-inventory.v1",
      merchantId: row.merchantId,
      expectedMerchantRevision: merchant.revision,
      idempotencyKey: `lot_expiry_${lot.id}_${lot.revision}`,
      requestedAt: now,
      inventoryPositionId: position.id,
      inventoryPositionRevision: position.revision,
      target: { kind: "lot", lotId: lot.id, lotRevision: lot.revision },
      change: {
        kind: "adjustment",
        direction: "decrease",
        quantity,
        reason: "waste",
        explanation: `Lot ${lot.lotCode} expired at ${expiresAt}`,
      },
    });
    if (result.outcome === "rejected") {
      console.warn(
        "commerce.lot_expiry_refused",
        row.lotId,
        result.error.code,
      );
      continue;
    }
    written += 1;
  }
  return nextLotExpiry(options.database, now);
}

function lapsedLots(
  database: CommerceDatabase,
  now: string,
): readonly LapsedLotRow[] {
  return database
    .prepare(
      `SELECT merchant_id AS merchantId, lot_id AS lotId FROM stock_lot
       WHERE lifecycle IN ('available', 'expired') AND expiry_kind = 'expires'
         AND remaining_amount > 0 AND expires_at <= ?
       ORDER BY expires_at, merchant_id, lot_id`,
    )
    .all<LapsedLotRow>(now);
}

function nextLotExpiry(database: CommerceDatabase, now: string): string | null {
  return (
    database
      .prepare(
        `SELECT MIN(expires_at) AS expiresAt FROM stock_lot
         WHERE lifecycle IN ('available', 'expired') AND expiry_kind = 'expires'
           AND remaining_amount > 0 AND expires_at > ?`,
      )
      .get<Readonly<{ expiresAt: string | null }>>(now)?.expiresAt ?? null
  );
}

function freeWriteOff(
  remaining: CommerceQuantityV1,
  balance: Readonly<{
    onHand: CommerceQuantityV1;
    allocated: CommerceQuantityV1;
  }>,
): CommerceQuantityV1 | undefined {
  if (
    balance.onHand.unit !== remaining.unit ||
    balance.allocated.unit !== remaining.unit
  )
    return undefined;
  const scale = Math.max(
    remaining.scale,
    balance.onHand.scale,
    balance.allocated.scale,
  );
  const free =
    scaledAmount(balance.onHand, scale) -
    scaledAmount(balance.allocated, scale);
  const lot = scaledAmount(remaining, scale);
  const factor = 10n ** BigInt(scale - remaining.scale);
  const amount = (free < lot ? free : lot) / factor;
  if (amount <= 0n) return undefined;
  return {
    amount: Number(amount),
    scale: remaining.scale,
    unit: remaining.unit,
  };
}
