// The stock of a month end for the books (Plan 110 phase 3, "Stock"). The
// quantity of each item at the instant comes from the stock movements,
// replayed back from the stock now: the stock on hand less each movement
// after the instant. The unit cost is the last purchase cost (最終仕入原価法):
// the newest invoiced lot of the item that arrived before the instant, else
// the standing pack price; a finished good takes its recipe cost. The rates
// are those of the waste list (`stock-costs.ts`). The Worker wires this read
// to the Books port. It writes nothing.
import type { CommerceStockSnapshot } from "@kiji-kinetics/commerce-client";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { SupplyCostItem } from "@kiji-kinetics/kitchen-control-api";
import {
  inBaseUnit,
  readStockCosts,
  type StockCostBasis,
  type StockRate,
  type StockRates,
} from "./stock-costs";

/** The account group of an item: 原材料, 製品, or 貯蔵品 for supplies. */
type StockKind = "ingredient" | "finished" | "supplies";

/** One item of the stock at a month end: a row of the stock list. */
type KitchenStockRow = Readonly<{
  itemId: string;
  itemName: string;
  kind: StockKind;
  /** The quantity at the instant, in the base unit of the item. */
  quantity: number;
  /** The base unit code of the item ("gram", "milliliter", "each"). */
  unit: string;
  /** The cost of one base unit in minor units, or null when unknown. */
  unitCostMinor: number | null;
  /** The quantity at the unit cost, in whole minor units; 0 with no cost. */
  valueMinor: number;
  costBasis: StockCostBasis | null;
  /** The last stock count of the item before the instant, ISO 8601, or null. */
  lastCountedAt: string | null;
}>;

type Position =
  CommerceStockSnapshot["commerce"]["resources"]["inventoryPositions"][number];

const KINDS: Readonly<Record<SupplyCostItem["category"], StockKind>> = {
  ingredient: "ingredient",
  finished_good: "finished",
  packaging: "supplies",
  operating_supply: "supplies",
};

/** The precision of a quantity and of a unit cost in the list. */
const DECIMALS = 10_000;

export async function readKitchenStockValue(
  input: Readonly<{
    env: Env;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    /** The month end: an ISO 8601 instant in UTC. */
    at: string;
  }>,
): Promise<Result<readonly KitchenStockRow[], "commerce_unavailable">> {
  const atMs = Date.parse(input.at);
  if (!Number.isFinite(atMs)) {
    throw new RangeError("The month end needs an ISO 8601 instant.");
  }
  const read = await readStockCosts(input);
  if (!read.ok) {
    return read;
  }
  // A shop with no merchant has no stock.
  if (read.value === null) {
    return { ok: true, value: [] };
  }
  const { overview, snapshot, rates } = read.value;
  const quantities = new Map<string, number>();
  const counted = new Map<string, number>();
  const items = new Map(overview.items.map((item) => [item.id, item]));
  const add = (itemId: string, amount: number | null) => {
    if (amount !== null) {
      quantities.set(itemId, (quantities.get(itemId) ?? 0) + amount);
    }
  };
  for (const position of snapshot.commerce.resources.inventoryPositions) {
    const item = items.get(position.inventoryItemId);
    if (item !== undefined) {
      add(item.id, inBaseUnit(onHand(position), item));
    }
  }
  // One pass over the movements: each one after the instant goes back out of
  // the stock now; a count before it is the item's last count.
  for (const movement of snapshot.movements) {
    const item = items.get(movement.inventoryItemId);
    const ms = Date.parse(movement.occurredAt);
    if (item === undefined) {
      continue;
    }
    if (ms >= atMs) {
      const amount = inBaseUnit(movement.change.quantity, item);
      add(
        item.id,
        amount === null
          ? null
          : movement.change.kind === "increase"
            ? -amount
            : amount,
      );
    } else if (
      movement.change.reason.kind === "stock_count" &&
      ms > (counted.get(item.id) ?? Number.NEGATIVE_INFINITY)
    ) {
      counted.set(item.id, ms);
    }
  }
  const purchased = newestLots(rates, atMs);
  const rows: KitchenStockRow[] = [];
  for (const [itemId, amount] of quantities) {
    const item = items.get(itemId);
    const quantity = Math.round(amount * DECIMALS) / DECIMALS;
    if (item === undefined || quantity <= 0) {
      continue;
    }
    // The last purchase cost: the newest invoiced lot that arrived before
    // the instant, else the standing or the recipe rate.
    const rate = purchased.get(itemId) ?? rates.items.get(itemId) ?? null;
    const unitCostMinor =
      rate === null
        ? null
        : Math.round(rate.minorPerBaseUnit * DECIMALS) / DECIMALS;
    const countedMs = counted.get(itemId);
    rows.push({
      itemId,
      itemName: item.name,
      kind: KINDS[item.category],
      quantity,
      unit: item.baseUnit,
      unitCostMinor,
      valueMinor:
        unitCostMinor === null ? 0 : Math.round(quantity * unitCostMinor),
      costBasis: rate?.basis ?? null,
      lastCountedAt:
        countedMs === undefined ? null : new Date(countedMs).toISOString(),
    });
  }
  const order: readonly StockKind[] = ["ingredient", "finished", "supplies"];
  return {
    ok: true,
    value: rows.toSorted(
      (left, right) =>
        order.indexOf(left.kind) - order.indexOf(right.kind) ||
        left.itemName.localeCompare(right.itemName) ||
        left.itemId.localeCompare(right.itemId),
    ),
  };
}

/** The stock on hand of a position; a position with no count gives its available. */
function onHand(position: Position) {
  return position.balance.kind === "accounted"
    ? position.balance.onHand
    : position.balance.available;
}

/** The newest invoiced lot of each item that arrived before the instant. */
function newestLots(
  rates: StockRates,
  atMs: number,
): ReadonlyMap<string, StockRate & Readonly<{ receivedAtMs: number }>> {
  const newest = new Map<
    string,
    StockRate & Readonly<{ receivedAtMs: number }>
  >();
  for (const lot of rates.lots.values()) {
    const before = newest.get(lot.inventoryItemId);
    if (
      lot.receivedAtMs < atMs &&
      (before === undefined || lot.receivedAtMs > before.receivedAtMs)
    ) {
      newest.set(lot.inventoryItemId, lot);
    }
  }
  return newest;
}
