import {
  COMMERCE_DELIVERY_SCHEDULE_DEFAULT,
  parseCommerceStorefrontDeliveryScheduleV1,
  type CommerceDeliveryDatesV1,
  type CommerceDeliverySchedulePolicyV1,
  type CommerceStorefrontDeliveryScheduleChangeV1,
  type CommerceStorefrontDeliveryScheduleV1,
  type SetCommerceStorefrontDeliveryScheduleV1,
} from "@kiji-kinetics/commerce-contracts/records/api-delivery-schedule";
import type {
  DeliveryChoice,
  DeliveryPlan,
  DeliverySlot,
} from "@kiji-kinetics/commerce-contracts/records/delivery-plan";
import type { EstimatedDeliverySnapshot } from "@kiji-kinetics/commerce-contracts";
import {
  addShopDays,
  isShopDate,
  shopHoursOn,
  shopLocalTime,
  shopWeekday,
  type ShopHours,
} from "@kiji-kinetics/contract-schema/shop-hours";
import { localMidnight } from "@kiji-kinetics/contract-schema/time-zone";

import type { CommerceDatabase } from "./database.ts";
import { clockMinutes, shopHoursOf } from "./plugins/food-service/index.ts";
import { pluginActive } from "./plugins/plugin-state.ts";
import {
  readStorefrontPolicy,
  setStorefrontPolicy,
} from "./storefront-policy.ts";

const DAY = 86_400_000;
const SHIP_DAY_SEARCH = 90;

export type CarrierDelivery = Readonly<{
  transitDays: number;
  dates?: Readonly<{
    slots: readonly DeliverySlot[];
    daysAfterShipping: number;
  }>;
}>;

export type DeliveryShop = Readonly<{
  database: CommerceDatabase;
  merchantId: string;
  storefrontId: string;
  hours: ShopHours | undefined;
  timeZone: string;
  now: string;
}>;

export function deliveryShop(
  input: Pick<
    DeliveryShop,
    "database" | "merchantId" | "storefrontId" | "now"
  > &
    Readonly<{ carrierTimeZone: string }>,
): DeliveryShop {
  const { carrierTimeZone, ...shop } = input;
  const hours = pluginActive(shop.database, shop.merchantId, "food_service")
    ? shopHoursOf(shop.database, shop.merchantId, shop.now)
    : undefined;
  return { ...shop, hours, timeZone: hours?.timeZone ?? carrierTimeZone };
}

export function readDeliverySchedule(
  database: CommerceDatabase,
  merchantId: string,
  storefrontId: string,
): CommerceStorefrontDeliveryScheduleV1 {
  const read = parseCommerceStorefrontDeliveryScheduleV1({
    schemaVersion: "commerce.storefront-delivery-schedule.v1",
    ...readStorefrontPolicy(
      database,
      "storefront_delivery_schedule",
      merchantId,
      storefrontId,
      COMMERCE_DELIVERY_SCHEDULE_DEFAULT,
    ),
  });
  if (!read.ok) throw new Error("Stored delivery schedule is not valid");
  return read.value;
}

export function setDeliverySchedule(
  database: CommerceDatabase,
  merchantId: string,
  storefrontId: string,
  input: SetCommerceStorefrontDeliveryScheduleV1,
  now: string,
): CommerceStorefrontDeliveryScheduleChangeV1 {
  const schemaVersion = "commerce.storefront-delivery-schedule-change.v1";
  const change = setStorefrontPolicy(
    database,
    "storefront_delivery_schedule",
    () => readDeliverySchedule(database, merchantId, storefrontId),
    input,
    now,
  );
  return change.outcome === "stale"
    ? { schemaVersion, ...change }
    : { schemaVersion, outcome: "set", deliverySchedule: change.stored };
}

type OpenSchedule = Readonly<{
  policy: CommerceDeliverySchedulePolicyV1;
  today: string;
  firstShipDay: string | undefined;
  ships: (date: string) => boolean;
  isFull: (date: string) => boolean;
}>;

function openSchedule(shop: DeliveryShop): OpenSchedule | undefined {
  const { policy } = readDeliverySchedule(
    shop.database,
    shop.merchantId,
    shop.storefrontId,
  );
  if (policy.state === "off") return undefined;
  const clock = shopLocalTime(shop.timeZone, Date.parse(shop.now));
  const late =
    policy.cutoff !== null && clock.minute >= clockMinutes(policy.cutoff);
  const ships = (date: string): boolean => {
    const day =
      shop.hours === undefined ? undefined : shopHoursOn(shop.hours, date);
    return policy.shipWeekdays === null
      ? day?.closed !== true
      : policy.shipWeekdays.includes(shopWeekday(date)) &&
          !(day?.special === true && day.closed);
  };
  const orders =
    policy.shipDayCapacity === null
      ? undefined
      : shipDayOrders(shop, clock.date);
  return {
    policy,
    today: clock.date,
    firstShipDay: nextDay(
      addShopDays(clock.date, policy.preparationDays + (late ? 1 : 0)),
      1,
      ships,
    ),
    ships,
    isFull: (date) =>
      policy.shipDayCapacity !== null &&
      (orders?.get(date) ?? 0) >= policy.shipDayCapacity,
  };
}

function nextDay(
  start: string,
  step: 1 | -1,
  fits: (date: string) => boolean,
): string | undefined {
  for (let days = 0; days <= SHIP_DAY_SEARCH; days += 1) {
    const date = addShopDays(start, days * step);
    if (fits(date)) return date;
  }
  return undefined;
}

function shipDayOrders(
  shop: DeliveryShop,
  today: string,
): ReadonlyMap<string, number> {
  const shipOn =
    "json_extract(fulfillment_snapshot_json, '$.binding.acceptedShippingQuote.deliveryPlan.shipOn')";
  return new Map(
    shop.database
      .prepare(
        `SELECT ${shipOn} AS shipOn, COUNT(*) AS orders
         FROM fulfillment
         WHERE merchant_id = ? AND fulfillment_kind = 'shipping'
           AND lifecycle_state <> 'cancelled' AND ${shipOn} >= ?
         GROUP BY 1`,
      )
      .all<Readonly<{ shipOn: string; orders: number }>>(shop.merchantId, today)
      .map((row) => [row.shipOn, row.orders]),
  );
}

function shipDayFor(
  open: OpenSchedule,
  delivery: CarrierDelivery,
  date: string,
): string | undefined {
  if (
    delivery.dates === undefined ||
    open.firstShipDay === undefined ||
    date > addShopDays(open.today, open.policy.daysAhead)
  )
    return undefined;
  const shipOn = nextDay(
    addShopDays(date, -delivery.transitDays),
    -1,
    open.ships,
  );
  return shipOn !== undefined &&
    shipOn >= open.firstShipDay &&
    date <= addShopDays(shipOn, delivery.dates.daysAfterShipping)
    ? shipOn
    : undefined;
}

function soonestShipDay(open: OpenSchedule): string | undefined {
  return open.firstShipDay === undefined
    ? undefined
    : nextDay(
        open.firstShipDay,
        1,
        (date) => open.ships(date) && !open.isFull(date),
      );
}

function offeredSlots(
  open: OpenSchedule,
  delivery: CarrierDelivery,
): readonly DeliverySlot[] {
  return open.policy.timeSlots ? (delivery.dates?.slots ?? []) : [];
}

export function readDeliveryDates(
  shop: DeliveryShop,
  delivery: CarrierDelivery,
): CommerceDeliveryDatesV1 {
  const schemaVersion = "commerce.delivery-dates.v1";
  const open = openSchedule(shop);
  if (open === undefined)
    return { schemaVersion, state: "off", soonest: null, slots: [], days: [] };
  const soonest = soonestShipDay(open);
  const days: CommerceDeliveryDatesV1["days"][number][] = [];
  for (let ahead = 0; ahead <= open.policy.daysAhead; ahead += 1) {
    const date = addShopDays(open.today, ahead);
    const shipOn = shipDayFor(open, delivery, date);
    if (shipOn !== undefined)
      days.push({ date, state: open.isFull(shipOn) ? "full" : "open" });
  }
  return {
    schemaVersion,
    state: delivery.dates === undefined ? "no_dates" : "open",
    soonest:
      soonest === undefined
        ? null
        : {
            shipOn: soonest,
            deliveredBy: addShopDays(soonest, delivery.transitDays),
          },
    slots: [...offeredSlots(open, delivery)],
    days,
  };
}

type DeliveryRefusal =
  "checkout.deliveryDate" | "checkout.deliverySlot" | "checkout.deliveryFull";

export function planDelivery(
  shop: DeliveryShop,
  delivery: CarrierDelivery,
  choice: DeliveryChoice | undefined,
  estimate: EstimatedDeliverySnapshot,
):
  | Readonly<{
      kind: "planned";
      deliveryPlan?: DeliveryPlan;
      estimatedDelivery: EstimatedDeliverySnapshot;
    }>
  | Readonly<{ kind: "refused"; field: DeliveryRefusal }> {
  const refused = (field: DeliveryRefusal) =>
    ({ kind: "refused", field }) as const;
  const open = openSchedule(shop);
  if (open === undefined)
    return choice === undefined
      ? { kind: "planned", estimatedDelivery: estimate }
      : refused("checkout.deliveryDate");
  if (choice === undefined) {
    const shipOn = soonestShipDay(open);
    if (shipOn === undefined) return refused("checkout.deliveryFull");
    return {
      kind: "planned",
      deliveryPlan: { shipOn, date: null, slot: null },
      estimatedDelivery: movedEstimate(
        estimate,
        daysBetween(open.today, shipOn),
      ),
    };
  }
  const { date, slot } = choice;
  const shipOn = isShopDate(date)
    ? shipDayFor(open, delivery, date)
    : undefined;
  if (shipOn === undefined) return refused("checkout.deliveryDate");
  if (slot !== null && !offeredSlots(open, delivery).includes(slot))
    return refused("checkout.deliverySlot");
  if (open.isFull(shipOn)) return refused("checkout.deliveryFull");
  return {
    kind: "planned",
    deliveryPlan: { shipOn, date, slot },
    estimatedDelivery: {
      kind: "window",
      earliest: instantOf(localMidnight(date, shop.timeZone)),
      latest: instantOf(
        localMidnight(addShopDays(date, 1), shop.timeZone) - 1_000,
      ),
    },
  };
}

function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / DAY;
}

function movedEstimate(
  estimate: EstimatedDeliverySnapshot,
  days: number,
): EstimatedDeliverySnapshot {
  if (estimate.kind !== "window") return estimate;
  const moved = (instant: string) =>
    instantOf(Date.parse(instant) + days * DAY);
  return {
    kind: "window",
    earliest: moved(estimate.earliest),
    latest: moved(estimate.latest),
  };
}

function instantOf(milliseconds: number): string {
  return new Date(milliseconds).toISOString();
}
