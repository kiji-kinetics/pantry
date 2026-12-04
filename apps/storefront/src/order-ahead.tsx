// Order ahead (Plan 104): the pickup time that the buyer chooses in the
// order drawer, and "my usual": the last order, which the phone remembers.
// The engine decides which times are open; this file only shows them.
import React from "react";
import type {
  CommerceClientError,
  CommercePickupTimesV1,
} from "@kiji-kinetics/commerce-client";
import { isRecord } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";
import { hasCafeBasketItemId, cafeItemCopy } from "./storefront-basket.tsx";
import { usualStorageKey, type StorageShop } from "./shop-storage.ts";
import type {
  BuyerContactDraft,
  CafeBasketItem,
  CafeSelection,
} from "./storefront-types.ts";

type OrderAheadCopy = Readonly<{
  pickupTime: string;
  day: string;
  time: string;
  asSoonAsPossible: string;
  today: string;
  tomorrow: string;
  full: string;
  closedNow: string;
  orderForLater: string;
  usualHeading: string;
  orderUsual: string;
  forget: string;
  timeFull: string;
  timeRefused: string;
}>;

const ORDER_AHEAD_COPY: Readonly<Record<Language, OrderAheadCopy>> = {
  en: {
    pickupTime: "Pickup time",
    day: "Day",
    time: "Time",
    asSoonAsPossible: "As soon as possible",
    today: "Today",
    tomorrow: "Tomorrow",
    full: "Full",
    closedNow: "The shop is closed now. Choose a pickup time.",
    orderForLater: "Closed now. Order for later.",
    usualHeading: "Your usual",
    orderUsual: "Order my usual",
    forget: "Forget me on this phone",
    timeFull: "That pickup time is full now. Choose another time.",
    timeRefused: "The shop takes no order for that time. Choose another time.",
  },
  ja: {
    pickupTime: "受け取り時間",
    day: "日付",
    time: "時間",
    asSoonAsPossible: "できるだけ早く",
    today: "今日",
    tomorrow: "明日",
    full: "受付終了",
    closedNow: "ただいま営業時間外です。受け取り時間をお選びください。",
    orderForLater: "ただいま営業時間外です。事前注文を受け付けています。",
    usualHeading: "いつもの注文",
    orderUsual: "いつものを注文する",
    forget: "この端末の情報を削除",
    timeFull:
      "その受け取り時間は受付を終了しました。別の時間をお選びください。",
    timeRefused:
      "その時間のご注文は受け付けていません。別の時間をお選びください。",
  },
};

type PickupDay = CommercePickupTimesV1["days"][number];

/** The status line of a shop that takes orders only for a later time. */
export function orderForLaterStatus(language: Language): string {
  return ORDER_AHEAD_COPY[language].orderForLater;
}

/** A menu serves now, so the shop can make the order at once. */
export function shopServesNow(
  menus: readonly Readonly<{ serving?: "now" | "later" }>[],
): boolean {
  return menus.some((menu) => menu.serving !== "later");
}

function firstOpenTime(day: PickupDay | undefined): string | undefined {
  return day?.slots.find((slot) => slot.state === "open")?.at;
}

/** The next free time: the first open slot of the first day that has one. */
export function nextFreePickupTime(
  times: CommercePickupTimesV1 | undefined,
): string | undefined {
  for (const day of times?.days ?? []) {
    const open = firstOpenTime(day);
    if (open !== undefined) return open;
  }
  return undefined;
}

/**
 * The choice that the page holds: the time that the buyer chose while the
 * shop still offers it, else "as soon as possible" while the shop serves,
 * else the next free time.
 */
export function heldPickupChoice(
  times: CommercePickupTimesV1 | undefined,
  choice: string | undefined,
  servingNow: boolean,
): string | undefined {
  const offered = (times?.days ?? []).some((day) =>
    day.slots.some((slot) => slot.at === choice && slot.state === "open"),
  );
  if (choice !== undefined && offered) return choice;
  return servingNow ? undefined : nextFreePickupTime(times);
}

/**
 * The choice that a quote holds: its ready time, when that is the start of a
 * slot. A ready time "as soon as possible" is never one.
 */
export function quotedPickupChoice(
  times: CommercePickupTimesV1,
  readyAt: string,
): string | undefined {
  const instant = Date.parse(readyAt);
  for (const day of times.days) {
    const slot = day.slots.find(
      (candidate) => Date.parse(candidate.at) === instant,
    );
    if (slot !== undefined) return slot.at;
  }
  return undefined;
}

function dateOn(instant: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

function dayLabel(
  day: PickupDay,
  timeZone: string,
  language: Language,
  copy: OrderAheadCopy,
): string {
  const now = Date.now();
  if (day.date === dateOn(now, timeZone)) return copy.today;
  if (day.date === dateOn(now + 86_400_000, timeZone)) return copy.tomorrow;
  const first = day.slots[0];
  return first === undefined
    ? day.date
    : new Intl.DateTimeFormat(language === "ja" ? "ja-JP" : "en-GB", {
        timeZone,
        weekday: "short",
        day: "numeric",
        month: "short",
      }).format(new Date(first.at));
}

function timeLabel(at: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(at));
}

/** The day and the time of the pickup, in the order drawer. */
export function PickupTimeField(
  props: Readonly<{
    times: CommercePickupTimesV1 | undefined;
    /** The chosen time; undefined: as soon as possible. */
    choice: string | undefined;
    servingNow: boolean;
    language: Language;
    onChoose: (at: string | undefined) => void;
  }>,
): React.ReactNode {
  const { times, choice, language } = props;
  if (times === undefined || times.state !== "open" || times.timeZone === null)
    return null;
  const { timeZone } = times;
  const copy = ORDER_AHEAD_COPY[language];
  const chosenDay = times.days.find((day) =>
    day.slots.some((slot) => slot.at === choice),
  );
  const chooseDay = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    const day = times.days.find(
      (candidate) => candidate.date === event.currentTarget.value,
    );
    props.onChoose(firstOpenTime(day));
  };
  const chooseTime = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    props.onChoose(event.currentTarget.value);
  };
  return (
    <div
      className="field pickup-time-field"
      role="group"
      aria-labelledby="pickup-time-label"
    >
      <span id="pickup-time-label">{copy.pickupTime}</span>
      <div className="field-row">
        <select
          aria-label={copy.day}
          name="pickupDay"
          value={chosenDay?.date ?? ""}
          onChange={chooseDay}
        >
          {props.servingNow ? (
            <option value="">{copy.asSoonAsPossible}</option>
          ) : null}
          {times.days.map((day) => (
            <option
              key={day.date}
              value={day.date}
              disabled={firstOpenTime(day) === undefined}
            >
              {dayLabel(day, timeZone, language, copy)}
            </option>
          ))}
        </select>
        {chosenDay === undefined ? null : (
          <select
            aria-label={copy.time}
            name="pickupTime"
            value={choice}
            onChange={chooseTime}
          >
            {chosenDay.slots.map((slot) => (
              <option
                key={slot.at}
                value={slot.at}
                disabled={slot.state === "full"}
              >
                {timeLabel(slot.at, timeZone)}
                {slot.state === "full" ? ` · ${copy.full}` : ""}
              </option>
            ))}
          </select>
        )}
      </div>
      {props.servingNow ? null : <small>{copy.closedNow}</small>}
    </div>
  );
}

/** The text for a pickup time that the engine refused; else undefined. */
export function pickupTimeError(
  error: CommerceClientError,
  language: Language,
): string | undefined {
  if (error.kind !== "rejected" || !("field" in error.error)) return undefined;
  if (error.error.field === "checkout.pickupFull")
    return ORDER_AHEAD_COPY[language].timeFull;
  return error.error.field === "checkout.pickupAt"
    ? ORDER_AHEAD_COPY[language].timeRefused
    : undefined;
}

/** The last order of this buyer in this shop, as the phone keeps it. */
export type StoredUsual = Readonly<{
  items: readonly CafeBasketItem[];
  contact: BuyerContactDraft;
}>;

const USUAL_SCHEMA = "pantry.usual.v1";

function parseUsualItem(value: unknown): CafeBasketItem | undefined {
  if (
    !isRecord(value) ||
    typeof value.menuEntryId !== "string" ||
    typeof value.quantity !== "number" ||
    !Number.isInteger(value.quantity) ||
    value.quantity < 1 ||
    value.quantity > 12 ||
    !Array.isArray(value.modifierOptionIds)
  )
    return undefined;
  const modifierOptionIds: string[] = [];
  for (const option of value.modifierOptionIds) {
    if (typeof option !== "string") return undefined;
    modifierOptionIds.push(option);
  }
  return {
    menuEntryId: value.menuEntryId,
    quantity: value.quantity,
    modifierOptionIds,
  };
}

export function readUsual(shop: StorageShop): StoredUsual | undefined {
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(usualStorageKey(shop)) ?? "null",
    );
    if (
      !isRecord(stored) ||
      stored.schemaVersion !== USUAL_SCHEMA ||
      !Array.isArray(stored.items) ||
      !isRecord(stored.contact) ||
      typeof stored.contact.email !== "string" ||
      typeof stored.contact.phone !== "string"
    )
      return undefined;
    const items: CafeBasketItem[] = [];
    for (const value of stored.items) {
      const item = parseUsualItem(value);
      if (item === undefined) return undefined;
      items.push(item);
    }
    return items.length === 0
      ? undefined
      : {
          items,
          contact: { email: stored.contact.email, phone: stored.contact.phone },
        };
  } catch {
    return undefined;
  }
}

/** A browser that refuses storage keeps no usual; the order is not affected. */
export function saveUsual(shop: StorageShop, usual: StoredUsual): void {
  try {
    window.localStorage.setItem(
      usualStorageKey(shop),
      JSON.stringify({ schemaVersion: USUAL_SCHEMA, ...usual }),
    );
  } catch {
    // Nothing to do: the next visit shows no usual.
  }
}

export function forgetUsual(shop: StorageShop): void {
  try {
    window.localStorage.removeItem(usualStorageKey(shop));
  } catch {
    // Nothing to do.
  }
}

/**
 * The usual as the menu sells it now: one text for each item. Undefined when
 * an item left the menu or is not available, so that one tap never orders
 * less than the usual.
 */
export function usualLines(
  usual: StoredUsual,
  selection: CafeSelection,
  language: Language,
): readonly string[] | undefined {
  const lines: string[] = [];
  for (const item of usual.items) {
    const product = selection.products.find((candidate) =>
      hasCafeBasketItemId(candidate.config.menuEntryId, item),
    );
    if (product === undefined || product.entry.availability !== "available")
      return undefined;
    const options = new Set(
      product.entry.modifierGroups.flatMap((group) =>
        group.options.map((option) => option.modifierOptionId),
      ),
    );
    if (!item.modifierOptionIds.every((option) => options.has(option)))
      return undefined;
    const { title } = cafeItemCopy(language, product.config);
    lines.push(item.quantity === 1 ? title : `${item.quantity} × ${title}`);
  }
  return lines;
}

/** One tap orders the last order again. */
export function UsualBar(
  props: Readonly<{
    lines: readonly string[];
    language: Language;
    onOrder: () => void;
    onForget: () => void;
  }>,
): React.ReactNode {
  const copy = ORDER_AHEAD_COPY[props.language];
  return (
    <section className="usual-bar" aria-labelledby="usual-heading">
      <div>
        <h2 id="usual-heading">{copy.usualHeading}</h2>
        <p>{props.lines.join(", ")}</p>
      </div>
      <button className="primary-button" type="button" onClick={props.onOrder}>
        {copy.orderUsual}
      </button>
      <button className="usual-forget" type="button" onClick={props.onForget}>
        {copy.forget}
      </button>
    </section>
  );
}
