// The delivery date and the time slot that a buyer asks for (Plan 190
// phase 1), and the day that the shop ships the parcel. A slot is the same
// code for each carrier; the carrier's own value belongs to its adapter.
import { OpenObject } from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";

import { ReadonlyStrictObject, wireRecordParser } from "./wire-objects.ts";

/** A date on the shop's clock, `2026-12-24`. */
export const calendarDateSchema = Type.String({
  pattern: "^\\d{4}-\\d{2}-\\d{2}$",
});

/** The slots of the Japanese parcel carriers; `morning` is 午前中. */
export const deliverySlotSchema = Type.Union([
  Type.Literal("morning"),
  Type.Literal("12_14"),
  Type.Literal("14_16"),
  Type.Literal("16_18"),
  Type.Literal("18_20"),
  Type.Literal("18_21"),
  Type.Literal("19_21"),
]);
export type DeliverySlot = Static<typeof deliverySlotSchema>;

/** What the buyer asks for. A null slot: any time of that day. */
export const deliveryChoiceSchema = ReadonlyStrictObject({
  date: calendarDateSchema,
  slot: Type.Union([deliverySlotSchema, Type.Null()]),
});
export type DeliveryChoice = Static<typeof deliveryChoiceSchema>;
export const parseDeliveryChoice = wireRecordParser(deliveryChoiceSchema);

/**
 * The delivery of a shipping quote while the shop has a delivery schedule. A
 * null date: the buyer asked for no day, and the parcel ships on `shipOn`.
 */
export const deliveryPlanSchema = OpenObject({
  shipOn: calendarDateSchema,
  date: Type.Union([calendarDateSchema, Type.Null()]),
  slot: Type.Union([deliverySlotSchema, Type.Null()]),
});
export type DeliveryPlan = Readonly<Static<typeof deliveryPlanSchema>>;

/** The hours of a slot, the same in each language: `14-16`; `morning` is `8-12`. */
export function deliverySlotHours(slot: DeliverySlot): string {
  return slot === "morning" ? "8-12" : slot.replace("_", "-");
}
