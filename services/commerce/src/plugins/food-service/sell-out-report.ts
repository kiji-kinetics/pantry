// Sell-outs and the demand after them (Plan 106, spec section 21). For one
// location and a window of local days, the read gives each product's sales,
// its periods off sale, the customers who still asked for it and the pieces
// that left as waste. A period off sale comes from a "sold out today" mark
// or from a sale that took the counted stock to zero; the stock periods come
// from the stock movements, so the engine writes nothing more when stock runs
// out. The read also gives the shop's orders for each local half hour of each
// weekday, so that a reader can tell what share of the customers came after
// a sell-out. It writes nothing.
import type {
  CommerceFoodServiceResourcesV1,
  CommerceOrderCurveV1,
  CommerceResourcesV1,
  CommerceSellOutDayV1,
  CommerceSellOutPeriodV1,
  CommerceSellOutReportV1,
} from "@kiji-kinetics/commerce-client";

import { listConsumptionPlansForVariant } from "../../checkout-persistence.ts";
import { consumptionPlanAppliesToLocation } from "../../commerce-authority/checkout-planning.ts";
import { scanNewestFirst } from "../../commerce-authority/newest-first-scan.ts";
import { ORDER_PLACED_AT_SQL } from "../../commerce-authority/order-times.ts";
import type { CommerceDatabase } from "../../database.ts";
import { isKnownTimeZone } from "./menu-schedule.ts";
import { menuIsAtLocation } from "./menus.ts";
import { readSellOutAsks } from "./sell-out-asks.ts";
import { readSoldOutMarkPeriods } from "./sold-out-marks.ts";

const DAY_MS = 24 * 60 * 60_000;
const HOUR_MS = 60 * 60_000;
/** The curves come from the orders of the 8 weeks that end at `end`. */
const CURVE_WEEKS = 8;
/** The longest window: 8 weeks and a day for a clock change. */
const MAX_WINDOW_MS = (CURVE_WEEKS * 7 + 1) * DAY_MS;
/** The rows that one scan looks at, the most recent first. */
const ORDER_SCAN_LIMIT = 60_000;
const MOVEMENT_SCAN_LIMIT = 100_000;

export type SellOutQuery = Readonly<{
  locationId: string;
  timeZone: string;
  start: string;
  end: string;
}>;

/** The query of `GET …/food-service/reports/sell-outs`, or null when it is not valid. */
export function parseSellOutQuery(
  params: URLSearchParams,
): SellOutQuery | null {
  const locationId = params.get("locationId") ?? "";
  const timeZone = params.get("timeZone") ?? "";
  const start = Date.parse(params.get("start") ?? "");
  const end = Date.parse(params.get("end") ?? "");
  if (
    locationId.length === 0 ||
    !isKnownTimeZone(timeZone) ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start >= end ||
    end - start > MAX_WINDOW_MS
  )
    return null;
  return {
    locationId,
    timeZone,
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
  };
}

type OrderRow = Readonly<{
  orderId: string;
  placedAt: string;
  state: string;
  originKind: string;
  originLocationId: string | null;
}>;

type LineRow = OrderRow & Readonly<{ lines: string }>;

type MovementRow = Readonly<{
  itemId: string;
  locationId: string;
  direction: "increase" | "decrease";
  amount: number;
  scale: number;
  reason: string;
  occurredAt: string;
}>;

type Sale = Readonly<{ at: number; pieces: number }>;

type PlacedLine = Readonly<{
  variantId: string;
  pieces: number;
  at: number;
  placedAt: string;
}>;

/** A counted item's variant, and the pieces of the item that one piece of it takes. */
type CountedPiece = Readonly<{ variantId: string; itemPieces: number }>;

type DayDraft = {
  localDate: string;
  variantId: string;
  soldPieces: number;
  sales: Sale[];
  periods: CommerceSellOutPeriodV1[];
  asks: number;
  wastePieces: number;
};

export function readSellOutReport(
  input: Readonly<{
    database: CommerceDatabase;
    merchantId: string;
    merchantRevision: number;
    resources: Pick<
      CommerceResourcesV1,
      "locations" | "offers" | "variants" | "products"
    >;
    foodService: CommerceFoodServiceResourcesV1;
    query: SellOutQuery;
  }>,
): CommerceSellOutReportV1 | undefined {
  const { database, merchantId, resources, query } = input;
  if (!resources.locations.some((location) => location.id === query.locationId))
    return undefined;
  const clock = localClockReader(query.timeZone);
  const start = Date.parse(query.start);
  const end = Date.parse(query.end);
  // A Register sale names its location. Another order, such as a QR pickup
  // order, belongs to the location of its fulfillment, or to the only
  // location of the merchant.
  const onlyLocation = resources.locations.length === 1;
  const fulfilledAt = fulfillmentLocations(
    database,
    merchantId,
    Math.min(start, end - CURVE_WEEKS * 7 * DAY_MS),
  );
  const atLocation = (row: OrderRow): boolean =>
    row.originKind === "point_of_sale"
      ? row.originLocationId === query.locationId
      : onlyLocation ||
        (fulfilledAt.get(row.orderId)?.has(query.locationId) ?? false);
  const orderColumns = `o.resource_id AS orderId, ${ORDER_PLACED_AT_SQL} AS placedAt,
    o.lifecycle_state AS state, o.origin_kind AS originKind,
    json_extract(o.order_snapshot_json, '$.origin.locationId') AS originLocationId`;

  const curveScan = scanNewestFirst<OrderRow>(
    database,
    { table: "commerce_order", alias: "o", columns: orderColumns, merchantId },
    { start: end - CURVE_WEEKS * 7 * DAY_MS, end },
    (row) => Date.parse(row.placedAt),
    ORDER_SCAN_LIMIT,
  );
  const orderCurves = buildOrderCurves(
    curveScan.rows.filter(
      (row) => row.state !== "cancelled" && atLocation(row),
    ),
    clock,
  );

  const days = new Map<string, DayDraft>();
  const day = (localDate: string, variantId: string): DayDraft => {
    const key = `${localDate} ${variantId}`;
    let draft = days.get(key);
    if (draft === undefined) {
      draft = {
        localDate,
        variantId,
        soldPieces: 0,
        sales: [],
        periods: [],
        asks: 0,
        wastePieces: 0,
      };
      days.set(key, draft);
    }
    return draft;
  };

  // The lines of the orders since `start`, also those after `end`: the
  // counted stock walks back from its count now (readCountedStock).
  const lineScan = scanNewestFirst<LineRow>(
    database,
    {
      table: "commerce_order",
      alias: "o",
      columns: `${orderColumns},
        json_extract(o.order_snapshot_json, '$.lineItems') AS lines`,
      merchantId,
    },
    { start, end: Number.MAX_SAFE_INTEGER },
    (row) => Date.parse(row.placedAt),
    ORDER_SCAN_LIMIT,
  );
  const placed: PlacedLine[] = [];
  let ordersWithoutLocation = 0;
  for (const row of lineScan.rows) {
    if (row.state === "cancelled") continue;
    const at = Date.parse(row.placedAt);
    const inWindow = at < end;
    if (
      inWindow &&
      row.originKind !== "point_of_sale" &&
      !onlyLocation &&
      !fulfilledAt.has(row.orderId)
    )
      ordersWithoutLocation += 1;
    if (!atLocation(row)) continue;
    const localDate = clock(at).date;
    for (const line of orderLines(row.lines)) {
      placed.push({ ...line, at, placedAt: row.placedAt });
      if (!inWindow) continue;
      const draft = day(localDate, line.variantId);
      draft.soldPieces += line.pieces;
      draft.sales.push({ at, pieces: line.pieces });
    }
  }

  const window = { start: query.start, end: query.end };
  for (const period of readSoldOutMarkPeriods(
    database,
    merchantId,
    query.locationId,
    window,
  )) {
    const at = Date.parse(period.markedAt);
    if (at < start) continue;
    const localDate = clock(at).date;
    const backAt =
      period.cleared && clock(Date.parse(period.endedAt)).date === localDate
        ? period.endedAt
        : null;
    day(localDate, period.variantId).periods.push({
      at: period.markedAt,
      backAt,
      source: "mark",
    });
  }

  for (const ask of readSellOutAsks(
    database,
    merchantId,
    query.locationId,
    window,
  ))
    day(clock(Date.parse(ask.askedAt)).date, ask.variantId).asks += 1;

  const counted = countedItems(input);
  const movementScan = readCountedStock(
    database,
    merchantId,
    query.locationId,
    counted,
    placed,
    start,
  );
  for (const event of movementScan.events) {
    const at = Date.parse(event.at);
    if (at < start || at >= end) continue;
    const localDate = clock(at).date;
    const draft = day(localDate, event.variantId);
    if (event.kind === "waste") draft.wastePieces += event.pieces;
    else
      draft.periods.push({
        at: event.at,
        backAt:
          event.backAt !== null &&
          clock(Date.parse(event.backAt)).date === localDate
            ? event.backAt
            : null,
        source: "stock",
      });
  }

  const variantItem = new Map(
    [...counted].map(([itemId, piece]) => [piece.variantId, itemId]),
  );
  const rows: CommerceSellOutDayV1[] = [];
  for (const draft of days.values()) {
    const variant = resources.variants.find(
      (candidate) => candidate.id === draft.variantId,
    );
    const product = resources.products.find(
      (candidate) => candidate.id === variant?.productId,
    );
    if (variant === undefined || product === undefined) continue;
    const soldOut = mergePeriods(draft.periods);
    const firstAt = soldOut[0]?.at;
    rows.push({
      localDate: draft.localDate,
      variantId: draft.variantId,
      productId: product.id,
      title: product.title,
      inventoryItemId: variantItem.get(draft.variantId) ?? null,
      soldPieces: draft.soldPieces,
      soldOut,
      soldBeforePieces:
        firstAt === undefined
          ? draft.soldPieces
          : draft.sales
              .filter((sale) => sale.at <= Date.parse(firstAt))
              .reduce((total, sale) => total + sale.pieces, 0),
      asks: draft.asks,
      wastePieces: draft.wastePieces,
    });
  }
  rows.sort(
    (first, second) =>
      first.localDate.localeCompare(second.localDate) ||
      first.title.localeCompare(second.title) ||
      first.variantId.localeCompare(second.variantId),
  );
  return {
    schemaVersion: "commerce.sell-out-report.v1",
    merchantId,
    merchantRevision: input.merchantRevision,
    locationId: query.locationId,
    timeZone: query.timeZone,
    start: query.start,
    end: query.end,
    curveWeeks: CURVE_WEEKS,
    truncated:
      curveScan.truncated || lineScan.truncated || movementScan.truncated,
    ordersWithoutLocation,
    orderCurves,
    days: rows,
  };
}

type LocalClock = Readonly<{ date: string; weekday: number; halfHour: number }>;

/**
 * The local date, weekday and half hour of an instant in one time zone. The
 * offset is read once for each UTC hour, so a read of weeks of orders calls
 * `Intl` a few hundred times, not once for each order.
 */
function localClockReader(timeZone: string): (instant: number) => LocalClock {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const offsets = new Map<number, number>();
  return (instant) => {
    const hour = Math.floor(instant / HOUR_MS);
    let offset = offsets.get(hour);
    if (offset === undefined) {
      const parts = format.formatToParts(hour * HOUR_MS);
      const part = (type: Intl.DateTimeFormatPartTypes): number =>
        Number(parts.find((candidate) => candidate.type === type)?.value);
      offset =
        Date.UTC(
          part("year"),
          part("month") - 1,
          part("day"),
          part("hour"),
          part("minute"),
        ) -
        hour * HOUR_MS;
      offsets.set(hour, offset);
    }
    const local = new Date(instant + offset);
    return {
      date: local.toISOString().slice(0, 10),
      weekday: local.getUTCDay(),
      halfHour: local.getUTCHours() * 2 + (local.getUTCMinutes() >= 30 ? 1 : 0),
    };
  };
}

function buildOrderCurves(
  rows: readonly OrderRow[],
  clock: (instant: number) => LocalClock,
): readonly CommerceOrderCurveV1[] {
  const curves = Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    dates: new Set<string>(),
    halfHourOrders: Array.from({ length: 48 }, () => 0),
  }));
  for (const row of rows) {
    const local = clock(Date.parse(row.placedAt));
    const curve = curves[local.weekday];
    if (curve === undefined) continue;
    curve.dates.add(local.date);
    curve.halfHourOrders[local.halfHour] =
      (curve.halfHourOrders[local.halfHour] ?? 0) + 1;
  }
  return curves.map((curve) => ({
    weekday: curve.weekday,
    days: curve.dates.size,
    halfHourOrders: curve.halfHourOrders,
  }));
}

/** The variant and the whole pieces of each line of an order snapshot. */
function orderLines(
  json: string,
): readonly Readonly<{ variantId: string; pieces: number }>[] {
  const lines: unknown = JSON.parse(json);
  if (!Array.isArray(lines)) return [];
  const result: { variantId: string; pieces: number }[] = [];
  for (const line of lines as readonly unknown[]) {
    if (typeof line !== "object" || line === null) continue;
    const { source, quantity } = line as {
      source?: { variantId?: unknown };
      quantity?: { amount?: unknown; scale?: unknown };
    };
    const variantId = source?.variantId;
    const amount = quantity?.amount;
    const scale = quantity?.scale;
    if (
      typeof variantId !== "string" ||
      typeof amount !== "number" ||
      typeof scale !== "number"
    )
      continue;
    result.push({ variantId, pieces: Math.round(amount / 10 ** scale) });
  }
  return result;
}

/**
 * The locations of each order's fulfillments that changed since `since`. A
 * fulfillment starts with its order, so an order placed since then has its
 * fulfillments here. The fulfillment table has no index by order, so the read
 * takes the merchant's rows once.
 */
function fulfillmentLocations(
  database: CommerceDatabase,
  merchantId: string,
  since: number,
): ReadonlyMap<string, ReadonlySet<string>> {
  const locations = new Map<string, Set<string>>();
  for (const row of database
    .prepare(
      `SELECT order_id AS orderId, location_id AS locationId
       FROM fulfillment
       WHERE merchant_id = ? AND occurred_at >= ?`,
    )
    .all<Readonly<{ orderId: string; locationId: string }>>(
      merchantId,
      new Date(since).toISOString(),
    )) {
    const known = locations.get(row.orderId);
    if (known === undefined)
      locations.set(row.orderId, new Set([row.locationId]));
    else known.add(row.locationId);
  }
  return locations;
}

/**
 * The counted stock items of the location's menus: a variant whose plan
 * takes whole pieces of one counted item. The map goes from the item to its
 * variant; the first menu entry wins.
 */
function countedItems(
  input: Parameters<typeof readSellOutReport>[0],
): ReadonlyMap<string, CountedPiece> {
  const { database, merchantId, resources, foodService, query } = input;
  const items = new Map<string, CountedPiece>();
  const seen = new Set<string>();
  for (const menu of foodService.menus) {
    if (
      menu.lifecycle.state !== "published" ||
      !menuIsAtLocation(menu, query.locationId)
    )
      continue;
    for (const entry of menu.entries) {
      const variantId = resources.offers.find(
        (offer) => offer.id === entry.offerId,
      )?.variantId;
      if (variantId === undefined || seen.has(variantId)) continue;
      seen.add(variantId);
      for (const plan of listConsumptionPlansForVariant(
        database,
        merchantId,
        variantId,
      )) {
        if (
          !consumptionPlanAppliesToLocation(plan, query.locationId) ||
          plan.mode.kind !== "direct"
        )
          continue;
        const [component, ...others] = plan.mode.components;
        if (
          component === undefined ||
          others.length > 0 ||
          component.quantity.unit !== "each"
        )
          continue;
        if (!items.has(component.inventoryItemId))
          items.set(component.inventoryItemId, {
            variantId,
            itemPieces:
              component.quantity.amount / 10 ** component.quantity.scale,
          });
        break;
      }
    }
  }
  return items;
}

type StockEvent =
  | Readonly<{
      kind: "sold_out";
      variantId: string;
      at: string;
      backAt: string | null;
    }>
  | Readonly<{ kind: "waste"; variantId: string; at: string; pieces: number }>;

/**
 * The sell-outs and the waste of the counted items since `start`. A product
 * is off sale when its available count (on hand less what orders hold) is
 * below one piece, as the Register shows it. The read walks back from each
 * position's available count now: an order takes its pieces when it is
 * placed, and every other movement (a bake, a receipt, a count, waste) moves
 * the count when it occurs. A sale movement only turns what an order holds
 * into a piece that left, so the walk skips it. An order that takes the count
 * below one piece starts a period off sale; the next change that brings it to
 * one piece or more ends it.
 */
function readCountedStock(
  database: CommerceDatabase,
  merchantId: string,
  locationId: string,
  items: ReadonlyMap<string, CountedPiece>,
  placed: readonly PlacedLine[],
  start: number,
): Readonly<{ events: readonly StockEvent[]; truncated: boolean }> {
  if (items.size === 0) return { events: [], truncated: false };
  const scan = scanNewestFirst<MovementRow>(
    database,
    {
      table: "stock_movement",
      alias: "m",
      columns: `m.inventory_item_id AS itemId, m.location_id AS locationId,
        m.direction, m.quantity_amount AS amount, m.quantity_scale AS scale,
        m.reason_kind AS reason, m.occurred_at AS occurredAt`,
      merchantId,
    },
    { start, end: Number.MAX_SAFE_INTEGER },
    (row) => Date.parse(row.occurredAt),
    MOVEMENT_SCAN_LIMIT,
  );
  const events: StockEvent[] = [];
  for (const [itemId, piece] of items) {
    const position = database
      .prepare(
        `SELECT available_amount AS available, quantity_scale AS scale
         FROM inventory_position
         WHERE merchant_id = ? AND inventory_item_id = ? AND location_id = ?
           AND balance_kind = 'accounted'`,
      )
      .get<Readonly<{ available: number; scale: number }>>(
        merchantId,
        itemId,
        locationId,
      );
    if (position === undefined) continue;
    const changes: {
      at: number;
      text: string;
      change: number;
      reason: string;
    }[] = [];
    for (const row of scan.rows) {
      if (
        row.itemId !== itemId ||
        row.locationId !== locationId ||
        row.reason === "sale"
      )
        continue;
      changes.push({
        at: Date.parse(row.occurredAt),
        text: row.occurredAt,
        change:
          (row.direction === "increase" ? 1 : -1) *
          (row.amount / 10 ** row.scale),
        reason: row.reason,
      });
    }
    for (const line of placed)
      if (line.variantId === piece.variantId)
        changes.push({
          at: line.at,
          text: line.placedAt,
          change: -line.pieces * piece.itemPieces,
          reason: "order",
        });
    changes.sort((first, second) => first.at - second.at);
    let count = position.available / 10 ** position.scale;
    const counts: number[] = [];
    for (let index = changes.length - 1; index >= 0; index -= 1) {
      counts[index] = count;
      count -= changes[index]?.change ?? 0;
    }
    let before = count;
    let open: string | undefined;
    changes.forEach((change, index) => {
      const after = counts[index] ?? before;
      if (change.reason === "waste" || change.reason === "damage")
        events.push({
          kind: "waste",
          variantId: piece.variantId,
          at: change.text,
          pieces: Math.round(before - after),
        });
      if (open === undefined && change.reason === "order") {
        if (before >= 1 && after < 1) open = change.text;
      } else if (open !== undefined && before < 1 && after >= 1) {
        events.push({
          kind: "sold_out",
          variantId: piece.variantId,
          at: open,
          backAt: change.text,
        });
        open = undefined;
      }
      before = after;
    });
    if (open !== undefined)
      events.push({
        kind: "sold_out",
        variantId: piece.variantId,
        at: open,
        backAt: null,
      });
  }
  return { events, truncated: scan.truncated };
}

/**
 * The periods of a day in the order of time, with the periods that overlap
 * merged: a counted product that staff also marked is off sale once.
 */
function mergePeriods(
  periods: readonly CommerceSellOutPeriodV1[],
): readonly CommerceSellOutPeriodV1[] {
  const sorted = [...periods].sort(
    (first, second) => Date.parse(first.at) - Date.parse(second.at),
  );
  const merged: CommerceSellOutPeriodV1[] = [];
  for (const period of sorted) {
    const last = merged.at(-1);
    if (
      last !== undefined &&
      (last.backAt === null || Date.parse(period.at) <= Date.parse(last.backAt))
    ) {
      merged[merged.length - 1] = {
        ...last,
        backAt:
          last.backAt === null || period.backAt === null
            ? null
            : Date.parse(period.backAt) > Date.parse(last.backAt)
              ? period.backAt
              : last.backAt,
      };
      continue;
    }
    merged.push(period);
  }
  return merged;
}
