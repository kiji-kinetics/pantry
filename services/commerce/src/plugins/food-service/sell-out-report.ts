import type {
  CommerceFoodServiceResourcesV1,
  CommerceOrderCurveV1,
  CommerceProductCurveV1,
  CommerceResourcesV1,
  CommerceSellOutDayV1,
  CommerceSellOutPeriodV1,
  CommerceSellOutReportV1,
} from "@kiji-kinetics/commerce-client";

import { listConsumptionPlansForVariant } from "../../checkout-persistence.ts";
import { consumptionPlanAppliesToLocation } from "../../commerce-authority/checkout-planning.ts";
import {
  fulfillmentLocations,
  isKnownTimeZone,
  localClockReader,
  orderBelongsToLocation,
  orderLines,
  type LocalClock,
  type LocationOrderRow,
} from "../../commerce-authority/local-order-window.ts";
import { scanNewestFirst } from "../../commerce-authority/newest-first-scan.ts";
import { ORDER_PLACED_AT_SQL } from "../../commerce-authority/order-times.ts";
import type { CommerceDatabase } from "../../database.ts";
import { menuIsAtLocation } from "./menus.ts";
import { readSellOutAsks } from "./sell-out-asks.ts";
import { readSoldOutMarkPeriods } from "./sold-out-marks.ts";

const DAY_MS = 24 * 60 * 60_000;
const CURVE_WEEKS = 8;
const MAX_WINDOW_MS = (CURVE_WEEKS * 7 + 1) * DAY_MS;
const ORDER_SCAN_LIMIT = 60_000;
const MOVEMENT_SCAN_LIMIT = 100_000;

export type SellOutQuery = Readonly<{
  locationId: string;
  timeZone: string;
  start: string;
  end: string;
  productCurves: boolean;
}>;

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
    productCurves: params.get("productCurves") === "1",
  };
}

type OrderRow = LocationOrderRow & Readonly<{ lines: string }>;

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

type OrderLine = ReturnType<typeof orderLines>[number];

type CurveOrder = Readonly<{ local: LocalClock; lines: readonly OrderLine[] }>;

type PlacedLine = Readonly<{
  variantId: string;
  pieces: number;
  at: number;
  placedAt: string;
}>;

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
  const curveStart = end - CURVE_WEEKS * 7 * DAY_MS;
  const readStart = Math.min(start, curveStart);
  const periodStart = query.productCurves ? readStart : start;
  const onlyLocation = resources.locations.length === 1;
  const fulfilledAt = fulfillmentLocations(database, merchantId, readStart);
  const atLocation = (row: LocationOrderRow): boolean =>
    orderBelongsToLocation(row, query.locationId, onlyLocation, fulfilledAt);
  const productById = new Map(
    resources.products.map((product) => [product.id, product]),
  );
  const productOfVariant = new Map<
    string,
    CommerceResourcesV1["products"][number]
  >();
  for (const variant of resources.variants) {
    const product = productById.get(variant.productId);
    if (product !== undefined) productOfVariant.set(variant.id, product);
  }

  const days = new Map<string, DayDraft>();
  const day = (localDate: string, variantId: string): DayDraft => {
    const key = dayKey(localDate, variantId);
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

  const orderScan = scanNewestFirst<OrderRow>(
    database,
    {
      table: "commerce_order",
      alias: "o",
      columns: `o.resource_id AS orderId, ${ORDER_PLACED_AT_SQL} AS placedAt,
        o.lifecycle_state AS state, o.origin_kind AS originKind,
        json_extract(o.order_snapshot_json, '$.origin.locationId') AS originLocationId,
        json_extract(o.order_snapshot_json, '$.lineItems') AS lines`,
      merchantId,
    },
    { start: readStart, end: Number.MAX_SAFE_INTEGER },
    (row) => Date.parse(row.placedAt),
    ORDER_SCAN_LIMIT,
  );
  const placed: PlacedLine[] = [];
  const curveOrders: CurveOrder[] = [];
  let ordersWithoutLocation = 0;
  for (const row of orderScan.rows) {
    if (row.state === "cancelled") continue;
    const at = Date.parse(row.placedAt);
    const inWindow = at >= start && at < end;
    if (
      inWindow &&
      row.originKind !== "point_of_sale" &&
      !onlyLocation &&
      !fulfilledAt.has(row.orderId)
    )
      ordersWithoutLocation += 1;
    if (!atLocation(row)) continue;
    const local = clock(at);
    const lines = orderLines(row.lines);
    if (at >= curveStart && at < end) curveOrders.push({ local, lines });
    for (const line of lines) {
      if (at >= periodStart)
        placed.push({ ...line, at, placedAt: row.placedAt });
      if (!inWindow) continue;
      const draft = day(local.date, line.variantId);
      draft.soldPieces += line.pieces;
      draft.sales.push({ at, pieces: line.pieces });
    }
  }

  const soldOutDays = new Set<string>();
  for (const period of readSoldOutMarkPeriods(
    database,
    merchantId,
    query.locationId,
    { start: new Date(periodStart).toISOString(), end: query.end },
  )) {
    const at = Date.parse(period.markedAt);
    const localDate = clock(at).date;
    soldOutDays.add(dayKey(localDate, period.variantId));
    if (at < start) continue;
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

  for (const ask of readSellOutAsks(database, merchantId, query.locationId, {
    start: query.start,
    end: query.end,
  }))
    day(clock(Date.parse(ask.askedAt)).date, ask.variantId).asks += 1;

  const counted = countedItems(input);
  const movementScan = readCountedStock(
    database,
    merchantId,
    query.locationId,
    counted,
    placed,
    periodStart,
  );
  for (const event of movementScan.events) {
    const at = Date.parse(event.at);
    const localDate = clock(at).date;
    if (event.kind === "sold_out")
      soldOutDays.add(dayKey(localDate, event.variantId));
    if (at < start || at >= end) continue;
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
    const product = productOfVariant.get(draft.variantId);
    if (product === undefined) continue;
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
    truncated: orderScan.truncated || movementScan.truncated,
    ordersWithoutLocation,
    orderCurves: buildOrderCurves(curveOrders),
    ...(query.productCurves
      ? {
          productCurves: buildProductCurves(
            curveOrders,
            soldOutDays,
            (variantId) => productOfVariant.has(variantId),
          ),
        }
      : {}),
    days: rows,
  };
}

function dayKey(localDate: string, variantId: string): string {
  return `${localDate} ${variantId}`;
}

function halfHourCounts(): number[] {
  return Array.from({ length: 48 }, () => 0);
}

function buildOrderCurves(
  orders: readonly CurveOrder[],
): readonly CommerceOrderCurveV1[] {
  const curves = Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    dates: new Set<string>(),
    halfHourOrders: halfHourCounts(),
  }));
  for (const { local } of orders) {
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

function buildProductCurves(
  orders: readonly CurveOrder[],
  soldOutDays: ReadonlySet<string>,
  isKnown: (variantId: string) => boolean,
): readonly CommerceProductCurveV1[] {
  const curves = new Map<
    string,
    {
      variantId: string;
      weekday: number;
      dates: Set<string>;
      soldPieces: number;
      halfHourPieces: number[];
    }
  >();
  for (const { local, lines } of orders)
    for (const { variantId, pieces } of lines) {
      if (
        pieces <= 0 ||
        soldOutDays.has(dayKey(local.date, variantId)) ||
        !isKnown(variantId)
      )
        continue;
      const key = `${variantId} ${local.weekday}`;
      let curve = curves.get(key);
      if (curve === undefined) {
        curve = {
          variantId,
          weekday: local.weekday,
          dates: new Set(),
          soldPieces: 0,
          halfHourPieces: halfHourCounts(),
        };
        curves.set(key, curve);
      }
      curve.dates.add(local.date);
      curve.soldPieces += pieces;
      curve.halfHourPieces[local.halfHour] =
        (curve.halfHourPieces[local.halfHour] ?? 0) + pieces;
    }
  return [...curves.values()]
    .map((curve) => ({
      variantId: curve.variantId,
      weekday: curve.weekday,
      days: curve.dates.size,
      soldPieces: curve.soldPieces,
      halfHourPieces: curve.halfHourPieces,
    }))
    .sort(
      (first, second) =>
        first.variantId.localeCompare(second.variantId) ||
        first.weekday - second.weekday,
    );
}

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
