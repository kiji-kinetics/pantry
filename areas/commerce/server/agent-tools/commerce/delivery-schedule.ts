import {
  COMMERCE_DELIVERY_SCHEDULE_DEFAULT,
  parseCommerceDeliverySchedulePolicyV1,
} from "@kiji-kinetics/commerce-contracts/records/api-delivery-schedule";
import { noArguments } from "@kiji-kinetics/agent-tools/define-tool";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type } from "typebox";

import type { DeliverySchedulePatch } from "../../delivery-schedule";
import { defineCommerceTool } from "./services";

/**
 * The delivery schedule of the shop (Plan 190 phase 1). The agent reads it,
 * and changes it as an admin does on the Orders page.
 */
export const deliveryScheduleRead = defineCommerceTool({
  name: "delivery_schedule_read",
  description:
    "Read the days that the shop ships parcels and the delivery dates that a buyer can choose. schedule is null when the shop does not ship. " +
    "policy: state (on or off), preparationDays (days between the order and the first ship day), cutoff (an order from this time on counts as one of the next day; null is never), shipWeekdays (0 is Monday; null is each day that the shop is open), daysAhead (the last delivery date, counted from today), shipDayCapacity (orders that ship on one day; null is no limit) and timeSlots (a buyer can also choose the carrier's time slot). " +
    "For the orders that ship on a day, read the order entities: each has ship_on, delivery_date and delivery_slot.",
  input: noArguments(),
  decode: () => null,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "delivery schedule read is unavailable",
  handler: ({ readDeliverySchedule }) =>
    readDeliverySchedule === undefined
      ? undefined
      : () => readDeliverySchedule(),
});

const nullable = <T>(schema: object) => Type.Unsafe<T | null>(schema);
const count = (minimum: number, maximum: number) =>
  nullable<number>({ type: ["integer", "null"], minimum, maximum });

export const deliveryScheduleSet = defineCommerceTool({
  name: "delivery_schedule_set",
  description:
    "Change the days that the shop ships and the delivery dates that a buyer can choose, as an admin does on the Orders page. Set each field that must not change to null. " +
    "state: on or off. preparationDays: 0 to 14. cutoff: a time on the shop's clock such as 12:00, or none. shipWeekdays: the weekdays that the shop ships, 0 is Monday, or an empty list for each day that the shop is open. daysAhead: 1 to 60. shipDayCapacity: 1 to 500 orders, or 0 for no limit. timeSlots: true or false. " +
    "The checkout page shows the change at once. Orders that buyers already placed keep their ship day.",
  input: Type.Object(
    {
      state: nullable<"on" | "off">({
        type: ["string", "null"],
        enum: ["on", "off", null],
      }),
      preparationDays: count(0, 14),
      cutoff: nullable<string>(
        textLimit({ type: ["string", "null"], maxLength: 5 }),
      ),
      shipWeekdays: nullable<readonly number[]>({
        type: ["array", "null"],
        items: { type: "integer", minimum: 0, maximum: 6 },
        maxItems: 7,
      }),
      daysAhead: count(1, 60),
      shipDayCapacity: count(0, 500),
      timeSlots: nullable<boolean>({ type: ["boolean", "null"] }),
    },
    { additionalProperties: false },
  ),
  decode: (input): DeliverySchedulePatch => {
    const { state, preparationDays, daysAhead, timeSlots } = input;
    const patch: DeliverySchedulePatch = {
      ...(state === null ? {} : { state }),
      ...(preparationDays === null ? {} : { preparationDays }),
      ...(input.cutoff === null
        ? {}
        : { cutoff: input.cutoff === "none" ? null : input.cutoff }),
      ...(input.shipWeekdays === null
        ? {}
        : {
            shipWeekdays:
              input.shipWeekdays.length === 0 ? null : input.shipWeekdays,
          }),
      ...(daysAhead === null ? {} : { daysAhead }),
      ...(input.shipDayCapacity === null
        ? {}
        : {
            shipDayCapacity:
              input.shipDayCapacity === 0 ? null : input.shipDayCapacity,
          }),
      ...(timeSlots === null ? {} : { timeSlots }),
    };
    if (Object.keys(patch).length === 0)
      throw new ProposalArgumentError(
        "delivery_schedule_set needs one field that is not null.",
      );
    if (
      !parseCommerceDeliverySchedulePolicyV1({
        ...COMMERCE_DELIVERY_SCHEDULE_DEFAULT,
        ...patch,
      }).ok
    )
      throw new ProposalArgumentError(
        "delivery_schedule_set has a wrong value. cutoff is a time such as 12:00, or none, and shipWeekdays names each weekday one time.",
      );
    return patch;
  },
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason:
      "The same receipt answers a repeated change, and a schedule that stands has the same result.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceDeliveryScheduleManage,
  },
  unavailable: "delivery schedule change is unavailable",
  prepare: ({ setDeliverySchedule }) =>
    setDeliverySchedule === undefined
      ? undefined
      : (patch, call) => setDeliverySchedule(patch, call.operationId),
});
