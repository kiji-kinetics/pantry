import { OpenObject } from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";

import { ReadonlyStrictObject, wireRecordParser } from "./wire-objects.ts";

export const calendarDateSchema = Type.String({
  pattern: "^\\d{4}-\\d{2}-\\d{2}$",
});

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

export const deliveryChoiceSchema = ReadonlyStrictObject({
  date: calendarDateSchema,
  slot: Type.Union([deliverySlotSchema, Type.Null()]),
});
export type DeliveryChoice = Static<typeof deliveryChoiceSchema>;
export const parseDeliveryChoice = wireRecordParser(deliveryChoiceSchema);

export const deliveryPlanSchema = OpenObject({
  shipOn: calendarDateSchema,
  date: Type.Union([calendarDateSchema, Type.Null()]),
  slot: Type.Union([deliverySlotSchema, Type.Null()]),
});
export type DeliveryPlan = Readonly<Static<typeof deliveryPlanSchema>>;

export function deliverySlotHours(slot: DeliverySlot): string {
  return slot === "morning" ? "8-12" : slot.replace("_", "-");
}
