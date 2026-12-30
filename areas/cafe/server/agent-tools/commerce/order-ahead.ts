import { noArguments } from "@kiji-kinetics/agent-tools/define-tool";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";

import { defineCafeTool } from "./order-queue";

/**
 * Order ahead (Plan 104): a buyer chooses a pickup time on the order page.
 * The agent reads the settings and the orders that wait. It changes them
 * with the operations `order_ahead.set` and `order_ahead.pause` (FND-12).
 */
export const orderAheadRead = defineCafeTool({
  name: "order_ahead_read",
  description:
    "Read the shop's order-ahead settings and the open orders for a pickup time that the buyer chose. " +
    "policy: state (on or off), daysAhead (how many days after today a buyer can choose), slotMinutes, slotCapacity (orders in one slot; null is no limit), cutoff (the orders for the next day close at this time; null is never) and pausedUntil. " +
    "timeZone is the shop's time zone from the menu's serving hours; null means that the menu has no serving hours, and then the order page offers no later time. " +
    "days: for each date on the shop's clock, the number of orders, the total of each product (use it for the bake plan of that day) and the orders at each time. It names no buyer.",
  input: noArguments(),
  decode: () => null,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "order ahead read is unavailable",
  handler: ({ readOrderAhead }) =>
    readOrderAhead === undefined ? undefined : () => readOrderAhead(),
});
