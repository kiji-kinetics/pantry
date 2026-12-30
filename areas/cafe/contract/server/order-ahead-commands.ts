import type {
  CommerceAdminClient,
  CommercePickupAheadPolicyV1,
  CommercePickupQueueEntryV2,
} from "@kiji-kinetics/commerce-client";

import { CAFE_MENU_ID, CAFE_STOREFRONT_ID } from "./menu-publication";
import {
  localDate,
  nextLocalMidnight,
} from "@kiji-kinetics/contract-schema/time-zone";

type OrderAheadContext = Readonly<{
  client: CommerceAdminClient;
  merchantId: string;
}>;

type OrderAheadSettings = Readonly<{
  revision: number;
  policy: CommercePickupAheadPolicyV1;
  timeZone: string | null;
}>;

type OrderAheadDay = Readonly<{
  date: string;
  orders: number;
  items: readonly Readonly<{ title: string; quantity: number }>[];
  times: readonly Readonly<{ at: string; orders: number }>[];
}>;

export type OrderAheadToolRead = OrderAheadSettings &
  Readonly<{ days: readonly OrderAheadDay[] }>;

export type OrderAheadPatch = Readonly<{
  state?: CommercePickupAheadPolicyV1["state"];
  daysAhead?: number;
  slotMinutes?: number;
  slotCapacity?: number | null;
  cutoff?: string | null;
  pause?: "today" | "none";
}>;

export type OrderAheadChangeResult =
  | Readonly<{
      ok: true;
      settings: OrderAheadSettings;
      before: CommercePickupAheadPolicyV1;
      changed: boolean;
    }>
  | Readonly<{
      ok: false;
      code:
        | "commerce_unavailable"
        | "order_ahead_changed"
        | "order_ahead_invalid"
        | "order_ahead_no_hours"
        | "order_ahead_busy";
    }>;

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
    const before = current.policy;
    if (samePolicy(policy, before))
      return {
        ok: true,
        settings: settings(current.revision),
        before,
        changed: false,
      };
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
        before,
        changed: true,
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

export function orderAheadIsPaused(
  policy: CommercePickupAheadPolicyV1,
  now: number,
): boolean {
  return pauseThatStands(policy.pausedUntil, now) !== null;
}
