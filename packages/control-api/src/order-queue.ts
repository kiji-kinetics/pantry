import {
  hasExactKeys,
  isNonNegativeInteger,
  isRecord,
} from "@kiji-kinetics/std";

import { parseOrderGiftView, type OrderGiftView } from "./order-gift.ts";

/**
 * The shop's open pickups (Plan 40B phase 3). Staff work through them in the
 * Portal, and a pickup board shows their codes. Neither names a buyer. A gift
 * order shows staff its card message and its noshi, which the buyer wrote.
 */

/** The first photo of a line's product; null when the product has none. */
type OrderLineImage = Readonly<{ url: string; altText: string }> | null;

function orderLineImage(value: unknown): OrderLineImage {
  return isRecord(value) &&
    typeof value.url === "string" &&
    typeof value.altText === "string"
    ? { url: value.url, altText: value.altText }
    : null;
}

/**
 * Where an order was sold (Plan 110 phase 2): a marketplace or an agent order
 * is not a counter sale. The commerce contract has the same four.
 */
type OrderChannel = "counter" | "online" | "marketplace" | "agent";

const ORDER_CHANNELS: readonly unknown[] = [
  "counter",
  "online",
  "marketplace",
  "agent",
] satisfies readonly OrderChannel[];

function isOrderChannel(value: unknown): value is OrderChannel {
  return ORDER_CHANNELS.includes(value);
}

/** How long one order took. It names no buyer. */
export type OrderTime = Readonly<{
  orderId: string;
  code: string;
  channel: OrderChannel;
  amount: Readonly<{ amountMinor: number; currency: string }>;
  placedAt: string;
  /** What the shop promised; null for an order with no fulfillment. */
  expectedBy: string | null;
  stage: "preparing" | "ready" | "finished" | "cancelled";
  stageAt: string | null;
  lines: readonly Readonly<{
    title: string | null;
    quantity: number;
    image?: OrderLineImage;
  }>[];
}>;

export type OrderTimesWindow = Readonly<{
  /** True when the window held more orders than this read returns. */
  truncated: boolean;
  orders: readonly OrderTime[];
}>;

function isOrderTime(value: unknown): value is OrderTime {
  return (
    isRecord(value) &&
    typeof value.orderId === "string" &&
    typeof value.code === "string" &&
    isOrderChannel(value.channel) &&
    isRecord(value.amount) &&
    isNonNegativeInteger(value.amount.amountMinor) &&
    typeof value.amount.currency === "string" &&
    typeof value.placedAt === "string" &&
    (value.expectedBy === null || typeof value.expectedBy === "string") &&
    (value.stage === "preparing" ||
      value.stage === "ready" ||
      value.stage === "finished" ||
      value.stage === "cancelled") &&
    (value.stageAt === null || typeof value.stageAt === "string") &&
    Array.isArray(value.lines) &&
    value.lines.every(
      (line) =>
        isRecord(line) &&
        (line.title === null || typeof line.title === "string") &&
        isNonNegativeInteger(line.quantity),
    )
  );
}

export function parseOrderTimes(value: unknown): OrderTimesWindow {
  if (
    !isRecord(value) ||
    typeof value.truncated !== "boolean" ||
    !Array.isArray(value.orders) ||
    !value.orders.every(isOrderTime)
  )
    throw new Error("The order times response is not valid.");
  return { truncated: value.truncated, orders: value.orders };
}

type OrderQueuePreparation =
  "not_needed" | "not_started" | "queued" | "preparing" | "completed";

export type OrderQueueEntry = Readonly<{
  fulfillmentId: string;
  orderId: string;
  code: string;
  channel: OrderChannel;
  stage: "preparing" | "ready";
  /** When the pickup entered its stage. */
  since: string;
  /** When the buyer placed the order. Its wait starts here. */
  placedAt: string;
  /** When the shop said that it is ready; null when it did not say. */
  expectedBy: string | null;
  /** True when the buyer chose that time, such as 15:00. */
  pickupChosen: boolean;
  preparation: OrderQueuePreparation;
  lines: readonly Readonly<{
    title: string;
    quantity: number;
    modifiers: readonly string[];
    image: OrderLineImage;
  }>[];
  /** What staff wrap and write for a gift order; null: not a gift. */
  gift: OrderGiftView | null;
}>;

/**
 * What changed on the order queue page. The signal carries no order: the page
 * reads the changed list through its checked route.
 */
export type OrderQueueChange = "orders" | "sold_out";

const ORDER_QUEUE_CHANGES: readonly OrderQueueChange[] = ["orders", "sold_out"];
const ORDER_QUEUE_SIGNAL = "order_queue_changed";

export function encodeOrderQueueSignal(change: OrderQueueChange): string {
  return JSON.stringify({ kind: ORDER_QUEUE_SIGNAL, change });
}

export function parseOrderQueueSignal(raw: unknown): OrderQueueChange | null {
  let value: unknown;
  try {
    value = typeof raw === "string" ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
  if (!isRecord(value) || value.kind !== ORDER_QUEUE_SIGNAL) return null;
  const { change } = value;
  return ORDER_QUEUE_CHANGES.find((known) => known === change) ?? null;
}

export type OrderQueueAction = "start" | "ready" | "hand_over";

/** The input of the operation `order_queue.advance` (FND-12). */
export type OrderQueueAdvanceInput = Readonly<{
  /** The pickup, from the queue. */
  fulfillmentId: string;
  action: OrderQueueAction;
}>;

/** One item of the café's menu, for "Sold out today". */
export type SoldOutItem = Readonly<{
  variantId: string;
  title: string;
  /** When the mark of the staff ends; null when the item has no mark. */
  soldOutUntil: string | null;
  /** The counted stock does not cover one piece, so no guest can buy it. */
  outOfStock: boolean;
  /** The first photo of the item's product, when it has one. */
  image?: OrderLineImage;
}>;

const SOLD_OUT_ITEM_KEYS = [
  "variantId",
  "title",
  "soldOutUntil",
  "outOfStock",
] as const;

export function parseSoldOutItems(
  value: unknown,
): readonly SoldOutItem[] | null {
  if (!Array.isArray(value)) return null;
  const items: SoldOutItem[] = [];
  for (const raw of value) {
    if (
      !isRecord(raw) ||
      !(
        hasExactKeys(raw, SOLD_OUT_ITEM_KEYS) ||
        hasExactKeys(raw, [...SOLD_OUT_ITEM_KEYS, "image"])
      ) ||
      typeof raw.variantId !== "string" ||
      typeof raw.title !== "string" ||
      typeof raw.outOfStock !== "boolean" ||
      (raw.soldOutUntil !== null && typeof raw.soldOutUntil !== "string")
    )
      return null;
    items.push({
      variantId: raw.variantId,
      title: raw.title,
      soldOutUntil: raw.soldOutUntil,
      outOfStock: raw.outOfStock,
      image: orderLineImage(raw.image),
    });
  }
  return items;
}

export const MENU_HOUR_DAYS = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;
export type MenuHourDay = (typeof MENU_HOUR_DAYS)[number];

/** The repeating hours of a menu on the shop's clock; null means all day. */
export type MenuHours = Readonly<{
  timeZone: string;
  slots: readonly Readonly<{
    days: readonly MenuHourDay[];
    startsAt: string;
    endsAt: string;
  }>[];
}>;

function isMenuHourDay(value: unknown): value is MenuHourDay {
  return MENU_HOUR_DAYS.some((day) => day === value);
}

/** The shape only: Commerce refuses hours that make no sense. */
export function parseMenuHours(value: unknown): MenuHours | null {
  if (
    !isRecord(value) ||
    typeof value.timeZone !== "string" ||
    !Array.isArray(value.slots)
  )
    return null;
  const slots: MenuHours["slots"][number][] = [];
  for (const raw of value.slots) {
    if (
      !isRecord(raw) ||
      !Array.isArray(raw.days) ||
      !raw.days.every(isMenuHourDay) ||
      typeof raw.startsAt !== "string" ||
      typeof raw.endsAt !== "string"
    )
      return null;
    slots.push({
      days: raw.days.filter(isMenuHourDay),
      startsAt: raw.startsAt,
      endsAt: raw.endsAt,
    });
  }
  return { timeZone: value.timeZone, slots };
}

export function isOrderQueueAction(value: unknown): value is OrderQueueAction {
  return value === "start" || value === "ready" || value === "hand_over";
}

/** A pickup board's codes, from `GET /v1/screens/pickup`. */
export type MenuScreenPickup = Readonly<{
  observedAt: number;
  preparing: readonly string[];
  ready: readonly string[];
}>;

const PREPARATION_STATES: readonly unknown[] = [
  "not_needed",
  "not_started",
  "queued",
  "preparing",
  "completed",
];

export function parseOrderQueueEntries(
  value: unknown,
): readonly OrderQueueEntry[] | null {
  if (!Array.isArray(value)) return null;
  const entries: OrderQueueEntry[] = [];
  for (const raw of value) {
    const entry = parseEntry(raw);
    if (entry === null) return null;
    entries.push(entry);
  }
  return entries;
}

/** A tablet keeps its page open over a release, so a new field is not an error. */
function parseEntry(raw: unknown): OrderQueueEntry | null {
  if (
    !isRecord(raw) ||
    typeof raw.fulfillmentId !== "string" ||
    typeof raw.orderId !== "string" ||
    typeof raw.code !== "string" ||
    !isOrderChannel(raw.channel) ||
    (raw.stage !== "preparing" && raw.stage !== "ready") ||
    typeof raw.since !== "string" ||
    typeof raw.placedAt !== "string" ||
    (raw.expectedBy !== null && typeof raw.expectedBy !== "string") ||
    typeof raw.pickupChosen !== "boolean" ||
    !PREPARATION_STATES.includes(raw.preparation) ||
    !Array.isArray(raw.lines)
  )
    return null;
  const lines: OrderQueueEntry["lines"][number][] = [];
  for (const line of raw.lines) {
    if (
      !isRecord(line) ||
      typeof line.title !== "string" ||
      !isNonNegativeInteger(line.quantity) ||
      !Array.isArray(line.modifiers) ||
      !line.modifiers.every((modifier) => typeof modifier === "string")
    )
      return null;
    lines.push({
      title: line.title,
      quantity: line.quantity,
      modifiers: line.modifiers as string[],
      image: orderLineImage(line.image),
    });
  }
  return {
    fulfillmentId: raw.fulfillmentId,
    orderId: raw.orderId,
    code: raw.code,
    channel: raw.channel,
    stage: raw.stage,
    since: raw.since,
    placedAt: raw.placedAt,
    expectedBy: raw.expectedBy,
    pickupChosen: raw.pickupChosen,
    preparation: raw.preparation as OrderQueuePreparation,
    lines,
    gift: parseOrderGiftView(raw.gift),
  };
}

export function parseMenuScreenPickup(value: unknown): MenuScreenPickup | null {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["observedAt", "preparing", "ready"]) ||
    !isNonNegativeInteger(value.observedAt) ||
    !isTextList(value.preparing) ||
    !isTextList(value.ready)
  )
    return null;
  return {
    observedAt: value.observedAt,
    preparing: value.preparing,
    ready: value.ready,
  };
}

function isTextList(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}
