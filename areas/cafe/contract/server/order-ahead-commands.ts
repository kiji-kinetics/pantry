import type {
  CommerceAdminClient,
  CommercePickupAheadPolicyV1,
  CommercePickupQueueEntryV2,
} from "@kiji-kinetics/commerce-client";

import { CAFE_MENU_ID, CAFE_STOREFRONT_ID } from "./menu-publication";

/**
 * Order ahead (Plan 104): the rule of the café for a pickup time that the
 * buyer chooses. The Menu items sheet and the Portal chat agent run these
 * commands, so the two cannot differ. Commerce owns the rule and refuses a
 * policy that makes no sense; this module reads it, changes a part of it and
 * counts the orders that wait for a chosen time.
 */
type OrderAheadContext = Readonly<{
  client: CommerceAdminClient;
  merchantId: string;
}>;

/** The settings as the Menu items sheet shows them. */
export type OrderAheadSettings = Readonly<{
  /** 0: the shop never set a policy. */
  revision: number;
  policy: CommercePickupAheadPolicyV1;
  /**
   * The time zone of the menu's serving hours. Null: the menu has no hours,
   * so the order page offers no later time.
   */
  timeZone: string | null;
}>;

/** The orders of one day that wait for a time that the buyer chose. */
type OrderAheadDay = Readonly<{
  /** The date on the shop's clock, `2026-12-05`. */
  date: string;
  orders: number;
  /** The total of each product, for the bake plan. */
  items: readonly Readonly<{ title: string; quantity: number }>[];
  times: readonly Readonly<{ at: string; orders: number }>[];
}>;

export type OrderAheadToolRead = OrderAheadSettings &
  Readonly<{ days: readonly OrderAheadDay[] }>;

/** The parts of the policy that a change names; the others stay. */
export type OrderAheadPatch = Readonly<{
  state?: CommercePickupAheadPolicyV1["state"];
  daysAhead?: number;
  slotMinutes?: number;
  /** Null: no limit. */
  slotCapacity?: number | null;
  /** Null: the orders for the next day stay open. */
  cutoff?: string | null;
  /** `today`: no order ahead until the shop's next midnight. */
  pause?: "today" | "none";
}>;

/**
 * The change that a request names, with the revision that its page showed.
 * The shape only: Commerce refuses values that make no sense. Null: the
 * request names no part, or a part has the wrong type.
 */
export function parseOrderAheadChange(
  body: Readonly<Record<string, unknown>>,
): Readonly<{ patch: OrderAheadPatch; expectedRevision?: number }> | null {
  const { state, daysAhead, slotMinutes, slotCapacity, cutoff, pause } = body;
  const { expectedRevision } = body;
  if (
    (state !== undefined && state !== "on" && state !== "off") ||
    (daysAhead !== undefined && !Number.isSafeInteger(daysAhead)) ||
    (slotMinutes !== undefined && !Number.isSafeInteger(slotMinutes)) ||
    (slotCapacity !== undefined &&
      slotCapacity !== null &&
      !Number.isSafeInteger(slotCapacity)) ||
    (cutoff !== undefined && cutoff !== null && typeof cutoff !== "string") ||
    (pause !== undefined && pause !== "today" && pause !== "none") ||
    (expectedRevision !== undefined && !Number.isSafeInteger(expectedRevision))
  )
    return null;
  const patch: OrderAheadPatch = {
    ...(state === undefined ? {} : { state }),
    ...(typeof daysAhead === "number" ? { daysAhead } : {}),
    ...(typeof slotMinutes === "number" ? { slotMinutes } : {}),
    ...(slotCapacity === null || typeof slotCapacity === "number"
      ? { slotCapacity }
      : {}),
    ...(cutoff === null || typeof cutoff === "string" ? { cutoff } : {}),
    ...(pause === undefined ? {} : { pause }),
  };
  if (Object.keys(patch).length === 0) return null;
  return {
    patch,
    ...(typeof expectedRevision === "number" ? { expectedRevision } : {}),
  };
}

/**
 * The role that a change needs. A pause is a step of the day, as "sold out
 * today" is, so staff can do it. A change of the policy is a setting.
 */
export function orderAheadChangeRole(
  patch: OrderAheadPatch,
): "operator" | "admin" {
  return Object.keys(patch).every((key) => key === "pause")
    ? "operator"
    : "admin";
}

export type OrderAheadChangeResult =
  | Readonly<{ ok: true; settings: OrderAheadSettings }>
  | Readonly<{
      ok: false;
      code:
        | "commerce_unavailable"
        /** Another person changed the policy since this one read it. */
        | "order_ahead_changed"
        | "order_ahead_invalid"
        /** A pause for today needs the time zone of the serving hours. */
        | "order_ahead_no_hours"
        | "order_ahead_busy";
    }>;

/** One try, and a repeat for each change of another person. */
const CHANGE_ATTEMPT_LIMIT = 3;

export async function readOrderAhead(
  context: OrderAheadContext,
): Promise<
  (OrderAheadSettings & Readonly<{ merchantRevision: number }>) | null
> {
  const [policy, stock] = await Promise.all([
    context.client.readStorefrontPickupAhead(
      context.merchantId,
      CAFE_STOREFRONT_ID,
    ),
    context.client.readStockSnapshot(context.merchantId),
  ]);
  if (!policy.ok || !stock.ok) return null;
  const validity = stock.value.foodService.resources.menus
    .filter((menu) => menu.menuId === CAFE_MENU_ID)
    .sort((left, right) => right.revision - left.revision)[0]?.validity;
  return {
    revision: policy.value.revision,
    policy: policy.value.policy,
    timeZone: validity?.kind === "schedule" ? validity.timeZone : null,
    merchantRevision: stock.value.commerce.merchantRevision,
  };
}

/** The settings, and the open orders for a chosen time by day. */
export async function readOrderAheadWithOrders(
  context: OrderAheadContext,
): Promise<
  (OrderAheadToolRead & Readonly<{ merchantRevision: number }>) | null
> {
  const [settings, queue] = await Promise.all([
    readOrderAhead(context),
    context.client.readPickupQueue(context.merchantId),
  ]);
  if (settings === null || !queue.ok) return null;
  return {
    ...settings,
    merchantRevision: Number(queue.value.merchantRevision),
    days: chosenOrderDays(queue.value.entries, settings.timeZone ?? "UTC"),
  };
}

function chosenOrderDays(
  entries: readonly CommercePickupQueueEntryV2[],
  timeZone: string,
): readonly OrderAheadDay[] {
  type Day = {
    orders: number;
    items: Map<string, number>;
    times: Map<string, number>;
  };
  const days = new Map<string, Day>();
  for (const entry of entries) {
    if (!entry.pickupChosen || entry.expectedBy === null) continue;
    const date = localDate(Date.parse(entry.expectedBy), timeZone);
    const day = days.get(date) ?? {
      orders: 0,
      items: new Map(),
      times: new Map(),
    };
    day.orders += 1;
    day.times.set(entry.expectedBy, (day.times.get(entry.expectedBy) ?? 0) + 1);
    for (const line of entry.lines)
      day.items.set(
        line.title,
        (day.items.get(line.title) ?? 0) + line.quantity,
      );
    days.set(date, day);
  }
  return [...days]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, day]) => ({
      date,
      orders: day.orders,
      items: [...day.items]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([title, quantity]) => ({ title, quantity })),
      times: [...day.times]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([at, orders]) => ({ at, orders })),
    }));
}

/**
 * Changes the named parts of the policy. `expectedRevision` is the revision
 * that a page showed: a later one refuses the change. Without it the change
 * applies to the policy as it is now, which is right for one named part.
 */
export async function changeOrderAhead(
  context: OrderAheadContext,
  patch: OrderAheadPatch,
  now: number,
  expectedRevision?: number,
): Promise<OrderAheadChangeResult> {
  for (let attempt = 0; attempt < CHANGE_ATTEMPT_LIMIT; attempt += 1) {
    const current = await readOrderAhead(context);
    if (current === null) return { ok: false, code: "commerce_unavailable" };
    if (expectedRevision !== undefined && current.revision !== expectedRevision)
      return { ok: false, code: "order_ahead_changed" };
    if (patch.pause === "today" && current.timeZone === null)
      return { ok: false, code: "order_ahead_no_hours" };
    const policy = patchedPolicy(current, patch, now);
    if (policy === null) return { ok: false, code: "order_ahead_invalid" };
    const settings = (revision: number): OrderAheadSettings => ({
      revision,
      policy,
      timeZone: current.timeZone,
    });
    // A change that changes nothing writes nothing.
    if (samePolicy(policy, current.policy))
      return { ok: true, settings: settings(current.revision) };
    const result = await context.client.setStorefrontPickupAhead(
      context.merchantId,
      CAFE_STOREFRONT_ID,
      { expectedRevision: current.revision, policy },
    );
    if (!result.ok)
      return {
        ok: false,
        code:
          result.error.kind === "http" && result.error.status === 400
            ? "order_ahead_invalid"
            : "commerce_unavailable",
      };
    if (result.value.outcome === "set")
      return {
        ok: true,
        settings: settings(result.value.pickupAhead.revision),
      };
    if (expectedRevision !== undefined)
      return { ok: false, code: "order_ahead_changed" };
  }
  return { ok: false, code: "order_ahead_busy" };
}

function patchedPolicy(
  current: OrderAheadSettings,
  patch: OrderAheadPatch,
  now: number,
): CommercePickupAheadPolicyV1 | null {
  const slotMinutes = patch.slotMinutes ?? current.policy.slotMinutes;
  if (!isSlotMinutes(slotMinutes)) return null;
  return {
    state: patch.state ?? current.policy.state,
    daysAhead: patch.daysAhead ?? current.policy.daysAhead,
    slotMinutes,
    slotCapacity:
      patch.slotCapacity === undefined
        ? current.policy.slotCapacity
        : patch.slotCapacity,
    cutoff: patch.cutoff === undefined ? current.policy.cutoff : patch.cutoff,
    pausedUntil:
      patch.pause === "none"
        ? null
        : patch.pause === "today" && current.timeZone !== null
          ? nextLocalMidnight(now, current.timeZone)
          : pauseThatStands(current.policy.pausedUntil, now),
  };
}

/** A pause that ended is no pause, so an old one never stays in the policy. */
function pauseThatStands(pausedUntil: string | null, now: number) {
  return pausedUntil !== null && Date.parse(pausedUntil) > now
    ? pausedUntil
    : null;
}

function isSlotMinutes(
  value: number,
): value is CommercePickupAheadPolicyV1["slotMinutes"] {
  return [5, 10, 15, 20, 30, 60].includes(value);
}

function samePolicy(
  left: CommercePickupAheadPolicyV1,
  right: CommercePickupAheadPolicyV1,
): boolean {
  return (
    left.state === right.state &&
    left.daysAhead === right.daysAhead &&
    left.slotMinutes === right.slotMinutes &&
    left.slotCapacity === right.slotCapacity &&
    left.cutoff === right.cutoff &&
    left.pausedUntil === right.pausedUntil
  );
}

/** True while the shop takes no order for a chosen time. */
export function orderAheadIsPaused(
  policy: CommercePickupAheadPolicyV1,
  now: number,
): boolean {
  return pauseThatStands(policy.pausedUntil, now) !== null;
}

type LocalClock = Readonly<{ date: string; asUtc: number }>;

/** The clock of a time zone at an instant, also read as if it were UTC. */
function localClock(instant: number, timeZone: string): LocalClock {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((candidate) => candidate.type === type)?.value ?? "00";
  const date = `${part("year")}-${part("month")}-${part("day")}`;
  return {
    date,
    asUtc: Date.parse(
      `${date}T${part("hour")}:${part("minute")}:${part("second")}.000Z`,
    ),
  };
}

function localDate(instant: number, timeZone: string): string {
  return localClock(instant, timeZone).date;
}

/** The next midnight on the clock of a time zone. */
function nextLocalMidnight(now: number, timeZone: string): string {
  const second = Math.floor(now / 1000) * 1000;
  const clock = localClock(second, timeZone);
  const midnightAsUtc = Date.parse(`${clock.date}T00:00:00.000Z`) + 86_400_000;
  const first = midnightAsUtc - (clock.asUtc - second);
  // The offset of the zone at that midnight, for a night when the clock changes.
  const there = localClock(first, timeZone);
  return new Date(midnightAsUtc - (there.asUtc - first)).toISOString();
}
