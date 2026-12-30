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

type StockKind = "ingredient" | "finished" | "supplies";

type KitchenStockRow = Readonly<{
  itemId: string;
  itemName: string;
  kind: StockKind;
  quantity: number;
  unit: string;
  unitCostMinor: number | null;
  valueMinor: number;
  costBasis: StockCostBasis | null;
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

const DECIMALS = 10_000;

export async function readKitchenStockValue(
  input: Readonly<{
    env: Env;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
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

function onHand(position: Position) {
  return position.balance.kind === "accounted"
    ? position.balance.onHand
    : position.balance.available;
}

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
