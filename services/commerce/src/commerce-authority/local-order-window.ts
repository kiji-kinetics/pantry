import type { CommerceDatabase } from "../database.ts";

const HALF_HOUR_MS = 30 * 60_000;

export type LocationOrderRow = Readonly<{
  orderId: string;
  placedAt: string;
  state: string;
  originKind: string;
  originLocationId: string | null;
}>;

export type LocalClock = Readonly<{
  date: string;
  weekday: number;
  minuteOfDay: number;
  halfHour: number;
}>;

export { isKnownTimeZone } from "@kiji-kinetics/contract-schema/shop-hours";

export function localClockReader(
  timeZone: string,
): (instant: number) => LocalClock {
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
    const slot = Math.floor(instant / HALF_HOUR_MS);
    let offset = offsets.get(slot);
    if (offset === undefined) {
      const slotInstant = slot * HALF_HOUR_MS;
      const parts = format.formatToParts(slotInstant);
      const part = (type: Intl.DateTimeFormatPartTypes): number =>
        Number(parts.find((candidate) => candidate.type === type)?.value);
      offset =
        Date.UTC(
          part("year"),
          part("month") - 1,
          part("day"),
          part("hour"),
          part("minute"),
        ) - slotInstant;
      offsets.set(slot, offset);
    }
    const local = new Date(instant + offset);
    const minuteOfDay = local.getUTCHours() * 60 + local.getUTCMinutes();
    return {
      date: local.toISOString().slice(0, 10),
      weekday: local.getUTCDay(),
      minuteOfDay,
      halfHour: Math.floor(minuteOfDay / 30),
    };
  };
}

export function fulfillmentLocations(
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

export function orderBelongsToLocation(
  row: LocationOrderRow,
  locationId: string,
  onlyLocation: boolean,
  fulfilledAt: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return row.originKind === "point_of_sale"
    ? row.originLocationId === locationId
    : onlyLocation || (fulfilledAt.get(row.orderId)?.has(locationId) ?? false);
}

export function orderLines(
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
