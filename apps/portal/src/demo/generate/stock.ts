import type { StockLot, StockRow } from "@kiji-kinetics/commerce-contracts";

import { ITEMS, type DemoItem, type DemoSupply } from "../catalogue";
import { DAY, HOUR, iso, MINUTE } from "../clock";
import type { DemoShop } from "../shop";
import { numbers } from "./random";

type Movement = StockRow["movements"][number];
type Reservation = StockRow["reservations"][number];

const MOVEMENTS_SHOWN = 10;

const UNIT_LABEL = { gram: "g", milliliter: "ml", each: "each" } as const;
type Unit = keyof typeof UNIT_LABEL;

export function quantity(value: number, unit: Unit): string {
  return `${value.toLocaleString("en-US")} ${UNIT_LABEL[unit]}`;
}

export function pieces(count: number): string {
  return quantity(count, "each");
}

function newestFirst(movements: readonly Movement[]): readonly Movement[] {
  return [...movements]
    .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt))
    .slice(0, MOVEMENTS_SHOWN);
}

function bakeCode(at: number, index: number): string {
  const date = new Date(at);
  const day = `${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
  return `B${day}-${String(index)}`;
}

const YESTERDAY_BAKE = 8 * HOUR;

function shelfDays(item: DemoItem): number {
  return item.slug.startsWith("financier") || item.slug.startsWith("hotcake")
    ? 3
    : 1;
}

function sellBy(shop: DemoShop, item: DemoItem, at: number): string {
  const day = Math.floor((at - shop.dayStart) / DAY);
  return iso(shop.dayStart + (day + 1 + shelfDays(item)) * DAY - MINUTE);
}

export type ProductHistory = Readonly<{
  reserved: number;
  lots: readonly StockLot[];
  movements: readonly Movement[];
  reservations: readonly Reservation[];
}>;

type Hold = Readonly<{
  id: string;
  orderId: string | null;
  state: Reservation["state"];
  pieces: number;
}>;

function holdsOf(shop: DemoShop, item: DemoItem): readonly Hold[] {
  const holds: Hold[] = [];
  for (const order of shop.open) {
    if (order.stage === "finished") continue;
    for (const line of order.sale.lines)
      if (line.item === item)
        holds.push({
          id: `reservation_${order.sale.orderId}_${item.slug}`,
          orderId: order.sale.orderId,
          state: "allocated_to_order",
          pieces: line.quantity,
        });
  }
  for (const checkout of shop.unpaid)
    if (checkout.item === item)
      holds.push({
        id: `reservation_${checkout.paymentAttemptId}`,
        orderId: null,
        state: "held",
        pieces: checkout.quantity,
      });
  return holds;
}

function productLots(
  shop: DemoShop,
  item: DemoItem,
  onHand: number,
  wasted: number,
): StockLot[] {
  const bakes = shop.handRecords
    .filter(
      (record) =>
        record.inventoryItemId === item.inventoryItemId &&
        record.state === "recorded",
    )
    .sort((left, right) => right.recordedAt - left.recordedAt);
  const lots: StockLot[] = [];
  let left = onHand;
  bakes.forEach((bake, index) => {
    const remaining = Math.min(bake.goodPieces, left);
    left -= remaining;
    lots.push({
      id: `lot_${bake.recordId}`,
      code: bakeCode(bake.recordedAt, bakes.length - index),
      remaining: pieces(remaining),
      expiresAt: sellBy(shop, item, bake.recordedAt),
      status: remaining === 0 ? "depleted" : "available",
    });
  });
  const yesterday = shop.dayStart - YESTERDAY_BAKE;
  if (left > 0 || bakes.length === 0)
    lots.push({
      id: `lot_${item.slug}_yesterday`,
      code: bakeCode(yesterday, 3),
      remaining: pieces(left),
      expiresAt: sellBy(shop, item, yesterday),
      status: left === 0 ? "depleted" : "available",
    });
  if (wasted > 0)
    lots.push({
      id: `lot_${item.slug}_expired`,
      code: bakeCode(yesterday - DAY, 2),
      remaining: pieces(0),
      expiresAt: iso(shop.dayStart - MINUTE),
      status: "expired",
    });
  return lots;
}

function wastedPieces(shop: DemoShop, item: DemoItem): number {
  if (shelfDays(item) > 1) return 0;
  const random = numbers("waste", item.slug, shop.dayStart / HOUR);
  return random.chance(0.6) ? random.whole(1, 3) : 0;
}

export function productHistory(shop: DemoShop, item: DemoItem): ProductHistory {
  const holds = holdsOf(shop, item);
  const reserved = holds.reduce((sum, hold) => sum + hold.pieces, 0);
  const wasted = wastedPieces(shop, item);
  const onHand = shop.counter(item) + reserved;
  const movements: Movement[] = [];
  let bakedToday = 0;
  let bakesToday = 0;
  for (const bake of shop.handRecords)
    if (
      bake.inventoryItemId === item.inventoryItemId &&
      bake.state === "recorded"
    ) {
      bakedToday += bake.goodPieces;
      bakesToday += 1;
      movements.push({
        id: `movement_${bake.recordId}`,
        direction: "increase",
        quantity: pieces(bake.goodPieces),
        reason: "production",
        occurredAt: iso(bake.recordedAt),
      });
    }
  const carried = Math.max(0, onHand - bakedToday);
  if (carried > 0 || bakesToday === 0)
    movements.push({
      id: `movement_${item.slug}_yesterday`,
      direction: "increase",
      quantity: pieces(Math.max(carried, item.level ?? 1)),
      reason: "production",
      occurredAt: iso(shop.dayStart - YESTERDAY_BAKE),
    });
  for (const sale of shop.salesToday())
    for (const line of sale.lines)
      if (line.item === item)
        movements.push({
          id: `movement_${sale.orderId}_${item.slug}`,
          direction: "decrease",
          quantity: pieces(line.quantity),
          reason: "sale",
          occurredAt: iso(sale.at),
        });
  if (wasted > 0)
    movements.push({
      id: `movement_waste_${item.slug}`,
      direction: "decrease",
      quantity: pieces(wasted),
      reason: "waste",
      occurredAt: iso(shop.dayStart + 6.5 * HOUR),
    });
  return {
    reserved,
    lots: productLots(shop, item, onHand, wasted),
    movements: newestFirst(movements),
    reservations: holds.map(({ pieces: held, ...hold }) => ({
      ...hold,
      quantity: pieces(held),
    })),
  };
}

function usePerPiece(item: DemoItem, inventoryItemId: string): number {
  const { supply } = item.item;
  const batch = supply.kind === "stocked" ? supply.batchYield : 1;
  let amount = 0;
  for (const input of supply.inputs)
    if (input.ingredient.inventoryItemId === inventoryItemId)
      amount += input.amount / batch;
  return amount;
}

const LOT_EVENTS: Readonly<Record<string, "quarantined" | "expired">> = {
  inventory_orchard_fruit: "quarantined",
  inventory_heavy_cream: "expired",
};

const COUNTED: Readonly<Record<string, number>> = {
  inventory_sugar: -180,
  inventory_matcha_powder: -15,
  inventory_financier_bag: 12,
};

export type SupplyHistory = Readonly<{
  lots: readonly StockLot[];
  movements: readonly Movement[];
}>;

function supplyLots(entry: DemoSupply, now: number): StockLot[] {
  const { supply } = entry;
  const id = supply.inventoryItemId;
  const random = numbers("lots", id);
  const code = (index: number): string =>
    `L-${supply.merchantCode.split("-")[0] ?? "LOT"}-${String(index)}`;
  const expires = (daysBefore: number): string | null =>
    entry.expiresInDays === null
      ? null
      : iso(now + Math.max(1, entry.expiresInDays - daysBefore) * DAY);
  const lots: StockLot[] = [];
  if (entry.available === 0) {
    lots.push({
      id: `lot_${id}_1`,
      code: code(1),
      remaining: quantity(0, supply.unit),
      expiresAt: expires(3),
      status: "depleted",
    });
    return lots;
  }
  const olderShare = random.chance(0.6) ? 0.15 + random.next() * 0.25 : 0;
  const older = Math.round((entry.available * olderShare) / 10) * 10;
  if (older > 0)
    lots.push({
      id: `lot_${id}_1`,
      code: code(1),
      remaining: quantity(older, supply.unit),
      expiresAt: expires(random.whole(1, 3)),
      status: "available",
    });
  lots.push({
    id: `lot_${id}_2`,
    code: code(2),
    remaining: quantity(entry.available - older, supply.unit),
    expiresAt: expires(0),
    status: "available",
  });
  const event = LOT_EVENTS[id];
  if (event === "quarantined")
    lots.push({
      id: `lot_${id}_3`,
      code: code(3),
      remaining: quantity(Math.round(entry.target / 40) * 10, supply.unit),
      expiresAt: expires(-1),
      status: "quarantined",
    });
  if (event === "expired")
    lots.unshift({
      id: `lot_${id}_0`,
      code: code(0),
      remaining: quantity(0, supply.unit),
      expiresAt: iso(now - DAY),
      status: "expired",
    });
  return lots;
}

export function supplyHistory(
  shop: DemoShop,
  entry: DemoSupply,
): SupplyHistory {
  const { supply } = entry;
  const id = supply.inventoryItemId;
  const now = Date.now();
  const amount = (value: number): string =>
    quantity(Math.max(1, Math.round(value)), supply.unit);
  const movements: Movement[] = [
    ...[shop.dayStart + 6.5 * HOUR, shop.dayStart - 2 * DAY + 6.5 * HOUR].map(
      (at, index): Movement => ({
        id: `movement_receipt_${id}_${String(index)}`,
        direction: "increase",
        quantity: quantity(supply.dailyReceipt, supply.unit),
        reason: "receipt",
        occurredAt: iso(at),
      }),
    ),
  ];
  for (const item of ITEMS) {
    const each = usePerPiece(item, id);
    if (each === 0) continue;
    for (const bake of shop.handRecords)
      if (
        bake.inventoryItemId === item.inventoryItemId &&
        bake.state === "recorded"
      )
        movements.push({
          id: `movement_${bake.recordId}_${id}`,
          direction: "decrease",
          quantity: amount(each * bake.plannedPieces),
          reason: "production",
          occurredAt: iso(bake.recordedAt - 40 * MINUTE),
        });
    if (item.stocked) continue;
    for (const sale of shop.salesToday())
      for (const line of sale.lines)
        if (line.item === item)
          movements.push({
            id: `movement_${sale.orderId}_${item.slug}_${id}`,
            direction: "decrease",
            quantity: amount(each * line.quantity),
            reason: "preparation",
            occurredAt: iso(sale.at),
          });
  }
  const counted = COUNTED[id];
  if (counted !== undefined)
    movements.push({
      id: `movement_count_${id}`,
      direction: counted < 0 ? "decrease" : "increase",
      quantity: quantity(Math.abs(counted), supply.unit),
      reason: "stock_count",
      occurredAt: iso(shop.dayStart + 12.5 * HOUR),
    });
  return { lots: supplyLots(entry, now), movements: newestFirst(movements) };
}
