import { noArguments } from "@kiji-kinetics/agent-tools/define-tool";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";

import { defineCommerceTool } from "./services";

/**
 * The delivery schedule of the shop (Plan 190 phase 1). The agent reads it
 * here, and changes it with the operation `delivery_schedule.set` (FND-12).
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
