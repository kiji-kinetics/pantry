import type { CommerceStockSnapshot } from "@kiji-kinetics/commerce-client";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  scaledQuantityAmount,
  type SupplyCostItem,
} from "@kiji-kinetics/kitchen-control-api";
import {
  inBaseUnit,
  readStockCosts,
  type StockRate,
  type StockRates,
} from "./stock-costs";

type KitchenWasteRow = Readonly<{
  occurredAt: string;
  itemName: string;
  quantity: number;
  unit: string;
  reason: "waste" | "damage";
  costMinor: number | null;
  costBasis: "lot" | "standing" | "recipe" | null;
  note: string;
}>;

type Movement = CommerceStockSnapshot["movements"][number];

const UNKNOWN_COST = { costMinor: null, costBasis: null } as const;

export async function readKitchenWasteList(
  input: Readonly<{
    env: Env;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    from: string;
    to: string;
  }>,
): Promise<Result<readonly KitchenWasteRow[], "commerce_unavailable">> {
  const fromMs = Date.parse(input.from);
  const toMs = Date.parse(input.to);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
    throw new RangeError("The waste window needs two ISO 8601 instants.");
  }
  const read = await readStockCosts(input);
  if (!read.ok) {
    return read;
  }
  if (read.value === null) {
    return { ok: true, value: [] };
  }
  const { overview, snapshot, rates } = read.value;
  const items = new Map(overview.items.map((item) => [item.id, item]));
  const rows = snapshot.movements
    .map((movement) => ({ movement, ms: Date.parse(movement.occurredAt) }))
    .filter(({ ms }) => ms >= fromMs && ms < toMs)
    .toSorted(
      (left, right) =>
        left.ms - right.ms || left.movement.id.localeCompare(right.movement.id),
    )
    .flatMap(({ movement, ms }) => {
      const row = wasteRow(
        movement,
        items.get(movement.inventoryItemId),
        rates,
      );
      return row === null
        ? []
        : [{ ...row, occurredAt: new Date(ms).toISOString() }];
    });
  return { ok: true, value: rows };
}

function wasteRow(
  movement: Movement,
  item: SupplyCostItem | undefined,
  rates: StockRates,
): Omit<KitchenWasteRow, "occurredAt"> | null {
  const change = movement.change;
  if (change.kind !== "decrease") {
    return null;
  }
  const reason = change.reason;
  if (reason.kind !== "waste" && reason.kind !== "damage") {
    return null;
  }
  const described = {
    itemName: item?.name ?? movement.inventoryItemId,
    reason: reason.kind,
    note: reason.explanation,
  };
  const quantity =
    item === undefined ? null : inBaseUnit(change.quantity, item);
  if (item === undefined || quantity === null) {
    return {
      ...described,
      quantity: scaledQuantityAmount(change.quantity),
      unit: change.quantity.unit,
      ...UNKNOWN_COST,
    };
  }
  const parts =
    change.lotAllocation.kind === "allocated"
      ? change.lotAllocation.lots.map((lot) => ({
          quantity: lot.quantity,
          rate: rates.lots.get(lot.lotId) ?? rates.items.get(item.id),
        }))
      : [{ quantity: change.quantity, rate: rates.items.get(item.id) }];
  let costMinor = 0;
  let costBasis: StockRate["basis"] = "lot";
  for (const part of parts) {
    const partQuantity = inBaseUnit(part.quantity, item);
    if (partQuantity === null || part.rate === undefined) {
      return { ...described, quantity, unit: item.baseUnit, ...UNKNOWN_COST };
    }
    costMinor += partQuantity * part.rate.minorPerBaseUnit;
    if (part.rate.basis !== "lot") {
      costBasis = part.rate.basis;
    }
  }
  return {
    ...described,
    quantity,
    unit: item.baseUnit,
    costMinor: Math.round(costMinor),
    costBasis,
  };
}
