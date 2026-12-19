// Order ahead (Plan 104): the pickup times that a buyer can choose. The
// policy is beside the storefront record, so a change does not end the
// sessions of the buyers who are in the shop. The serving hours of the
// shop's menus are its pickup hours, and they give the shop its clock.
import type { Menu, Storefront } from "@kiji-kinetics/commerce-contracts";
import {
  COMMERCE_PICKUP_AHEAD_DEFAULT,
  parseCommerceStorefrontPickupAheadV1,
  type CommercePickupAheadPolicyV1,
  type CommercePickupTimesV1,
  type CommerceStorefrontPickupAheadChangeV1,
  type CommerceStorefrontPickupAheadV1,
  type SetCommerceStorefrontPickupAheadV1,
} from "@kiji-kinetics/commerce-contracts/records/api-pickup-ahead";
import type { Variant } from "@kiji-kinetics/type-utils";

import type { CommerceDatabase } from "./database.ts";
import {
  clockMinutes,
  localDate,
  localDayStart,
  localInstant,
  menuScheduleIsOpen,
  menuScheduleSlotsOn,
  nextLocalMidnight,
  shopHoursOf,
} from "./plugins/food-service/index.ts";
import {
  isKnownTimeZone,
  isShopOpenAt,
} from "@kiji-kinetics/contract-schema/shop-hours";
import {
  readStorefrontPolicy,
  setStorefrontPolicy,
} from "./storefront-policy.ts";

type PickupStorefront = Storefront &
  Readonly<{ fulfillment: Variant<Storefront["fulfillment"], "pickup"> }>;
type MenuSchedule = Variant<Menu["validity"], "schedule">;

const MINUTE = 60_000;
const HALF_DAY = 12 * 60 * MINUTE;

export function readPickupAhead(
  database: CommerceDatabase,
  merchantId: string,
  storefrontId: string,
): CommerceStorefrontPickupAheadV1 {
  const read = parseCommerceStorefrontPickupAheadV1({
    schemaVersion: "commerce.storefront-pickup-ahead.v1",
    ...readStorefrontPolicy(
      database,
      "storefront_pickup_ahead",
      merchantId,
      storefrontId,
      COMMERCE_PICKUP_AHEAD_DEFAULT,
    ),
  });
  if (!read.ok) throw new Error("Stored pickup policy is not valid");
  return read.value;
}

export function setPickupAhead(
  database: CommerceDatabase,
  merchantId: string,
  storefrontId: string,
  input: SetCommerceStorefrontPickupAheadV1,
  now: string,
): CommerceStorefrontPickupAheadChangeV1 {
  const schemaVersion = "commerce.storefront-pickup-ahead-change.v1";
  const change = setStorefrontPolicy(
    database,
    "storefront_pickup_ahead",
    () => readPickupAhead(database, merchantId, storefrontId),
    input,
    now,
  );
  return change.outcome === "stale"
    ? { schemaVersion, ...change }
    : { schemaVersion, outcome: "set", pickupAhead: change.stored };
}

/** The serving hours of the storefront's menus: the pickup hours of the shop. */
function pickupSchedules(
  storefront: PickupStorefront,
  menus: readonly Menu[],
): readonly MenuSchedule[] {
  const locationId = storefront.fulfillment.locationId;
  const schedules: MenuSchedule[] = [];
  for (const menu of menus) {
    if (
      menu.lifecycle.state !== "published" ||
      menu.salesChannelId !== storefront.salesChannelId ||
      (menu.scope.kind === "location" &&
        menu.scope.locationId !== locationId) ||
      (menu.scope.kind === "location_group" &&
        !menu.scope.locationIds.includes(locationId)) ||
      menu.validity.kind !== "schedule" ||
      !isKnownTimeZone(menu.validity.timeZone)
    )
      continue;
    schedules.push(menu.validity);
  }
  return schedules;
}

/** Whether a storefront with this policy keeps a menu that serves later. */
export function pickupAheadIsOn(
  database: CommerceDatabase,
  merchantId: string,
  storefrontId: string,
): boolean {
  return (
    readPickupAhead(database, merchantId, storefrontId).policy.state === "on"
  );
}

type OpenPolicy = Readonly<{
  policy: CommercePickupAheadPolicyV1;
  schedules: readonly MenuSchedule[];
  /** The clock of the shop: the time zone of its first serving hours. */
  timeZone: string;
}>;

function openPolicy(
  database: CommerceDatabase,
  merchantId: string,
  storefront: PickupStorefront,
  menus: readonly Menu[],
  now: number,
): OpenPolicy | CommercePickupTimesV1["state"] {
  const { policy } = readPickupAhead(
    database,
    merchantId,
    storefront.storefrontId,
  );
  if (policy.state === "off") return "off";
  if (policy.pausedUntil !== null && Date.parse(policy.pausedUntil) > now)
    return "paused";
  const schedules = pickupSchedules(storefront, menus);
  const first = schedules[0];
  if (first === undefined) return "unscheduled";
  return { policy, schedules, timeZone: first.timeZone };
}

/** The days that the policy offers: the start of each, on the shop's clock. */
function offeredDays(open: OpenPolicy, now: number): readonly number[] {
  const days = [localDayStart(now, open.timeZone)];
  for (let day = 1; day <= open.policy.daysAhead; day += 1) {
    const before = days[days.length - 1];
    if (before === undefined) break;
    days.push(nextLocalMidnight(before, open.timeZone));
  }
  // The orders for tomorrow close at the cut-off time of today.
  const today = days[0];
  if (
    open.policy.cutoff !== null &&
    today !== undefined &&
    now >= localInstant(today, clockMinutes(open.policy.cutoff), open.timeZone)
  )
    days.splice(1, 1);
  return days;
}

/** The start of each slot of one day, in order and with no repeat. */
function daySlots(open: OpenPolicy, dayStart: number): readonly number[] {
  const starts = new Set<number>();
  for (const schedule of open.schedules) {
    // A menu on another clock keeps its own times.
    const ownDay = localDayStart(dayStart + HALF_DAY, schedule.timeZone);
    for (const hours of menuScheduleSlotsOn(schedule, ownDay + HALF_DAY)) {
      for (
        let minutes = hours.startsAt;
        minutes < hours.endsAt;
        minutes += open.policy.slotMinutes
      )
        starts.add(localInstant(ownDay, minutes, schedule.timeZone));
    }
  }
  return [...starts].sort((first, second) => first - second);
}

/** The chosen times of the open pickup orders of the merchant. */
function chosenPickupTimes(
  database: CommerceDatabase,
  merchantId: string,
): readonly number[] {
  return database
    .prepare(
      `SELECT choice.pickup_at AS pickupAt
       FROM fulfillment
       JOIN commerce_order o
         ON o.merchant_id = fulfillment.merchant_id
        AND o.resource_id = fulfillment.order_id
       JOIN checkout_pickup_choice choice
         ON choice.merchant_id = o.merchant_id
        AND choice.checkout_id =
          json_extract(o.order_snapshot_json, '$.origin.checkoutId')
       WHERE fulfillment.merchant_id = ?
         AND fulfillment.fulfillment_kind = 'pickup'
         AND fulfillment.lifecycle_state IN ('requested', 'ready_for_pickup')`,
    )
    .all<Readonly<{ pickupAt: string }>>(merchantId)
    .map((row) => Date.parse(row.pickupAt));
}

function slotIsFull(
  policy: CommercePickupAheadPolicyV1,
  chosen: readonly number[],
  slotStart: number,
): boolean {
  if (policy.slotCapacity === null) return false;
  const slotEnd = slotStart + policy.slotMinutes * MINUTE;
  return (
    chosen.filter((time) => time >= slotStart && time < slotEnd).length >=
    policy.slotCapacity
  );
}

/** The pickup times that the order page offers now. */
export function readPickupTimes(
  database: CommerceDatabase,
  merchantId: string,
  storefront: PickupStorefront,
  menus: readonly Menu[],
  now: string,
): CommercePickupTimesV1 {
  const instant = Date.parse(now);
  const open = openPolicy(database, merchantId, storefront, menus, instant);
  if (typeof open === "string")
    return {
      schemaVersion: "commerce.pickup-times.v1",
      state: open,
      timeZone: null,
      slotMinutes: COMMERCE_PICKUP_AHEAD_DEFAULT.slotMinutes,
      days: [],
    };
  const earliest =
    instant + storefront.fulfillment.readyLeadTimeSeconds * 1_000;
  const chosen = chosenPickupTimes(database, merchantId);
  // A slot when the shop is closed, such as a holiday, is not offered (Plan 102).
  const hours = shopHoursOf(database, merchantId, now);
  const days: CommercePickupTimesV1["days"][number][] = [];
  for (const dayStart of offeredDays(open, instant)) {
    const slots = daySlots(open, dayStart)
      .filter((slot) => slot >= earliest)
      .filter((slot) => hours === undefined || isShopOpenAt(hours, slot))
      .map((slot) => ({
        at: new Date(slot).toISOString(),
        state: slotIsFull(open.policy, chosen, slot)
          ? ("full" as const)
          : ("open" as const),
      }));
    if (slots.length > 0)
      days.push({
        date: localDate(dayStart + HALF_DAY, open.timeZone),
        slots,
      });
  }
  return {
    schemaVersion: "commerce.pickup-times.v1",
    state: "open",
    timeZone: open.timeZone,
    slotMinutes: open.policy.slotMinutes,
    days,
  };
}

/**
 * Whether the shop takes an order for the chosen time. `unruled`: the policy
 * is off, and the lead time of the storefront is the only rule, as before
 * Plan 104. The caller checks the lead time in both cases.
 */
export function chosenPickupVerdict(
  database: CommerceDatabase,
  merchantId: string,
  storefront: PickupStorefront,
  menus: readonly Menu[],
  chosenAt: string,
  now: string,
): "unruled" | "accepted" | "checkout.pickupAt" | "checkout.pickupFull" {
  const instant = Date.parse(now);
  const open = openPolicy(database, merchantId, storefront, menus, instant);
  if (open === "off") return "unruled";
  if (typeof open === "string") return "checkout.pickupAt";
  const chosen = Date.parse(chosenAt);
  const day = localDayStart(chosen, open.timeZone);
  if (!offeredDays(open, instant).includes(day)) return "checkout.pickupAt";
  if (!open.schedules.some((schedule) => menuScheduleIsOpen(schedule, chosen)))
    return "checkout.pickupAt";
  // The slot that holds the chosen time: the last start at or before it.
  const slotStart = daySlots(open, day)
    .filter((slot) => slot <= chosen)
    .at(-1);
  if (slotStart === undefined) return "checkout.pickupAt";
  return slotIsFull(
    open.policy,
    chosenPickupTimes(database, merchantId),
    slotStart,
  )
    ? "checkout.pickupFull"
    : "accepted";
}
