// The waste list of the month pack (Plan 110, section 2, "No waste entry").
// It lists each `waste` and `damage` stock movement of a window, with the
// cost that Kitchen knows now: the invoice cost of its lots, or else the
// standing pack price of the item, or else the recipe cost of an item that a
// recipe makes. The Worker wires this read to the Books port. It writes
// nothing.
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

/** One `waste` or `damage` movement with its cost: a row of `waste.csv`. */
type KitchenWasteRow = Readonly<{
  /** The instant of the movement, ISO 8601 in UTC. */
  occurredAt: string;
  itemName: string;
  /** The quantity in the base unit of the item. */
  quantity: number;
  /** The base unit code of the item ("gram", "milliliter", "each"). */
  unit: string;
  reason: "waste" | "damage";
  /** The cost in the minor unit of the shop currency, or null when unknown. */
  costMinor: number | null;
  costBasis: "lot" | "standing" | "recipe" | null;
  /** The explanation of the movement. */
  note: string;
}>;

type Movement = CommerceStockSnapshot["movements"][number];

const UNKNOWN_COST = { costMinor: null, costBasis: null } as const;

export async function readKitchenWasteList(
  input: Readonly<{
    env: Env;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    /** The window `[from, to)` as ISO 8601 instants in UTC. */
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
  // A shop with no merchant has no stock, so it has no waste.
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

/** The row of a `waste` or `damage` movement; null for any other movement. */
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
    // The engine names an item or a unit that Kitchen does not know.
    return {
      ...described,
      quantity: scaledQuantityAmount(change.quantity),
      unit: change.quantity.unit,
      ...UNKNOWN_COST,
    };
  }
  // Each allocated lot is a part at its own invoice cost; a part with no lot
  // cost, or a movement with no lots, takes the rate of the item.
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
