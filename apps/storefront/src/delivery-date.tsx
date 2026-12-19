// The delivery date and the time slot that a buyer chooses for a parcel
// (Plan 190 phase 1). The engine decides which dates are free; this file only
// shows them, and the words for a date that the engine refused.
import React from "react";
import {
  deliverySlotHours,
  type CommerceBuyerOrderV1,
  type CommerceClientError,
  type CommerceDeliveryDatesV1,
  type DeliveryChoice,
  type DeliverySlot,
} from "@kiji-kinetics/commerce-client";
import type { Language } from "@kiji-kinetics/std/language";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import { CHECKOUT_PAGE_COPY } from "./checkout-copy.ts";
import { formatDateRange } from "./order-presentation.ts";
import type { BuyerBasket, ShippingCountryCode } from "./storefront-types.ts";

type DeliveryDateCopy = Readonly<{
  time: string;
  asSoonAsPossible: string;
  /** `{date}`: the last day that the first parcel needs. */
  soonest: string;
  anyTime: string;
  morning: string;
  full: string;
  allFull: string;
  slotNote: string;
  dateFull: string;
  dateRefused: string;
  slotRefused: string;
}>;

const DELIVERY_DATE_COPY: Readonly<Record<Language, DeliveryDateCopy>> = {
  en: {
    time: "Delivery time",
    asSoonAsPossible: "As soon as possible",
    soonest: "The parcel arrives by {date}.",
    anyTime: "Any time",
    morning: "Morning",
    full: "Full",
    allFull: "Every delivery day is full now. Try again later.",
    slotNote: "The carrier tries to come at this time, but cannot promise it.",
    dateFull: "That delivery date is full now. Choose another date.",
    dateRefused: "We cannot deliver on that date now. Choose another date.",
    slotRefused:
      "The carrier does not deliver at that time. Choose another time.",
  },
  ja: {
    time: "お届け時間帯",
    asSoonAsPossible: "最短でお届け",
    soonest: "{date}までにお届けします。",
    anyTime: "指定なし",
    morning: "午前中",
    full: "受付終了",
    allFull:
      "現在、すべてのお届け日が受付終了です。しばらくしてから、もう一度お試しください。",
    slotNote:
      "時間帯は配送会社へのご希望です。交通事情などにより、前後する場合があります。",
    dateFull: "そのお届け日は受付を終了しました。別の日をお選びください。",
    dateRefused: "その日にはお届けできなくなりました。別の日をお選びください。",
    slotRefused: "その時間帯にはお届けできません。別の時間帯をお選びください。",
  },
};

export type CarrierService = Readonly<{
  countryCode: string;
  serviceCode: string;
}>;

/** The carrier service that the dates belong to; undefined: none is chosen. */
export function deliveryService(
  basket: BuyerBasket,
): CarrierService | undefined {
  return basket.kind === "shipping" && basket.shippingServiceCode !== undefined
    ? {
        countryCode: basket.address.countryCode,
        serviceCode: basket.shippingServiceCode,
      }
    : undefined;
}

export function sameCarrierService(
  left: CarrierService | undefined,
  right: CarrierService | undefined,
): boolean {
  return (
    left?.countryCode === right?.countryCode &&
    left?.serviceCode === right?.serviceCode
  );
}

/**
 * The choice that an order asks for: the buyer's date and slot while the shop
 * still offers them, else as soon as possible (undefined). With no answer from
 * the shop yet, the choice stays, and the engine checks it.
 */
export function heldDeliveryChoice(
  dates: CommerceDeliveryDatesV1 | undefined,
  choice: DeliveryChoice | undefined,
): DeliveryChoice | undefined {
  if (dates === undefined || choice === undefined) return choice;
  const { date, slot } = choice;
  if (!dates.days.some((day) => day.date === date && day.state === "open"))
    return undefined;
  return slot === null || dates.slots.includes(slot)
    ? choice
    : { date, slot: null };
}

/** No ship day has a free place, with a date or without one. */
export function deliveryIsFull(
  dates: CommerceDeliveryDatesV1 | undefined,
): boolean {
  return dates !== undefined && dates.state !== "off" && dates.soonest === null;
}

/** A date of the shop's calendar: `Thu 20 Aug`, `8月20日(木)`. */
function dayLabel(date: string, language: Language): string {
  return new Intl.DateTimeFormat(language === "ja" ? "ja-JP" : "en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date(`${date}T00:00:00Z`));
}

function slotLabel(slot: DeliverySlot, language: Language): string {
  if (slot === "morning") return DELIVERY_DATE_COPY[language].morning;
  const [from, to] = deliverySlotHours(slot).split("-");
  return language === "ja" ? `${from}〜${to}時` : `${from}:00–${to}:00`;
}

/**
 * When a parcel arrives: the day and the time that the buyer chose, else the
 * days that the carrier needs.
 */
export function deliveryTimeText(
  {
    deliveryPlan,
    estimatedDelivery,
  }: Pick<
    VariantBy<CommerceBuyerOrderV1, "fulfillment", "shipping">["shipping"],
    "deliveryPlan" | "estimatedDelivery"
  >,
  country: ShippingCountryCode,
  language: Language,
): string | undefined {
  if (deliveryPlan !== undefined && deliveryPlan.date !== null) {
    const { date, slot } = deliveryPlan;
    const day = dayLabel(date, language);
    return slot === null ? day : `${day} ${slotLabel(slot, language)}`;
  }
  return estimatedDelivery.kind === "window"
    ? formatDateRange(
        estimatedDelivery.earliest,
        estimatedDelivery.latest,
        country,
        language,
      )
    : undefined;
}

/** The delivery date and, for a chosen date, the time slot of the carrier. */
export function DeliveryDateField(
  props: Readonly<{
    dates: CommerceDeliveryDatesV1 | undefined;
    /** The chosen date; undefined: as soon as possible. */
    choice: DeliveryChoice | undefined;
    language: Language;
    onChoose: (choice: DeliveryChoice | undefined) => void;
  }>,
): React.ReactNode {
  const { dates, choice, language } = props;
  const copy = DELIVERY_DATE_COPY[language];
  if (dates === undefined || dates.state === "off") return null;
  const { soonest } = dates;
  if (soonest === null)
    return (
      <p className="checkout-note" role="status">
        {copy.allFull}
      </p>
    );
  if (dates.state === "no_dates") return null;
  const note =
    choice === undefined
      ? copy.soonest.replace("{date}", dayLabel(soonest.deliveredBy, language))
      : choice.slot === null
        ? undefined
        : copy.slotNote;
  const chooseDate = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    const day = dates.days.find(
      (candidate) => candidate.date === event.currentTarget.value,
    );
    props.onChoose(
      day === undefined
        ? undefined
        : { date: day.date, slot: choice?.slot ?? null },
    );
  };
  const chooseSlot = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    if (choice === undefined) return;
    const slot = dates.slots.find(
      (candidate) => candidate === event.currentTarget.value,
    );
    props.onChoose({ date: choice.date, slot: slot ?? null });
  };
  return (
    <>
      <div className="checkout-field-row">
        <label className="field" htmlFor="deliveryDate">
          <span>{CHECKOUT_PAGE_COPY[language].deliveryDate}</span>
          <select
            id="deliveryDate"
            name="deliveryDate"
            aria-describedby="deliveryDateNote"
            value={choice?.date ?? ""}
            onChange={chooseDate}
          >
            <option value="">{copy.asSoonAsPossible}</option>
            {dates.days.map(({ date, state }) => (
              <option key={date} value={date} disabled={state === "full"}>
                {dayLabel(date, language)}
                {state === "full" ? ` · ${copy.full}` : ""}
              </option>
            ))}
          </select>
        </label>
        {choice === undefined || dates.slots.length === 0 ? null : (
          <label className="field" htmlFor="deliverySlot">
            <span>{copy.time}</span>
            <select
              id="deliverySlot"
              name="deliverySlot"
              aria-describedby="deliveryDateNote"
              value={choice.slot ?? ""}
              onChange={chooseSlot}
            >
              <option value="">{copy.anyTime}</option>
              {dates.slots.map((slot) => (
                <option key={slot} value={slot}>
                  {slotLabel(slot, language)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {note === undefined ? null : (
        <p className="checkout-note" id="deliveryDateNote">
          {note}
        </p>
      )}
    </>
  );
}

/** The text for a delivery wish that the engine refused; else undefined. */
export function deliveryDateError(
  error: CommerceClientError,
  choice: DeliveryChoice | undefined,
  language: Language,
): string | undefined {
  if (error.kind !== "rejected" || !("field" in error.error)) return undefined;
  const copy = DELIVERY_DATE_COPY[language];
  switch (error.error.field) {
    case "checkout.deliveryFull":
      return choice === undefined ? copy.allFull : copy.dateFull;
    case "checkout.deliveryDate":
      return copy.dateRefused;
    case "checkout.deliverySlot":
      return copy.slotRefused;
    default:
      return undefined;
  }
}
