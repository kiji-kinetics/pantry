import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type } from "typebox";
import type { OrderAheadPatch } from "@kiji-kinetics/area-cafe-contract/server/order-ahead-commands";
import { noArguments } from "@kiji-kinetics/agent-tools/define-tool";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";

import { defineCafeTool } from "./order-queue";

/**
 * Order ahead (Plan 104): a buyer chooses a pickup time on the order page.
 * The agent reads the settings and the orders that wait, and changes the
 * settings as the person who asked may on the Menu items sheet.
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

const nullable = <T>(schema: object) => Type.Unsafe<T | null>(schema);

export const orderAheadSet = defineCafeTool({
  name: "order_ahead_set",
  description:
    "Change the shop's order-ahead settings, as a person does on the Menu items sheet. Set each field that must not change to null. " +
    "state: on or off. daysAhead: 0 (only today) to 14. slotMinutes: 5, 10, 15, 20, 30 or 60. slotCapacity: 1 to 500 orders in one slot, or 0 for no limit. cutoff: a time on the shop's clock such as 18:00, when the orders for the next day close, or none. " +
    "pause: today stops every order for a chosen time until the shop's next midnight; resume ends the pause. Staff can pause and resume; the other fields need an admin. " +
    "The order page shows the change at once. Orders that buyers already placed do not change.",
  input: Type.Object(
    {
      state: nullable<"on" | "off">({
        type: ["string", "null"],
        enum: ["on", "off", null],
      }),
      daysAhead: nullable<number>({
        type: ["integer", "null"],
        minimum: 0,
        maximum: 14,
      }),
      slotMinutes: nullable<number>({
        type: ["integer", "null"],
        enum: [5, 10, 15, 20, 30, 60, null],
      }),
      slotCapacity: nullable<number>({
        type: ["integer", "null"],
        minimum: 0,
        maximum: 500,
      }),
      cutoff: nullable<string>(
        textLimit({ type: ["string", "null"], maxLength: 5 }),
      ),
      pause: nullable<"today" | "resume">({
        type: ["string", "null"],
        enum: ["today", "resume", null],
      }),
    },
    { additionalProperties: false },
  ),
  decode: (input): OrderAheadPatch => {
    if (
      input.cutoff !== null &&
      input.cutoff !== "none" &&
      !/^([01]\d|2[0-3]):[0-5]\d$/u.test(input.cutoff)
    ) {
      throw new ProposalArgumentError(
        "order_ahead_set cutoff is a time such as 18:00, or none.",
      );
    }
    const patch: OrderAheadPatch = {
      ...(input.state === null ? {} : { state: input.state }),
      ...(input.daysAhead === null ? {} : { daysAhead: input.daysAhead }),
      ...(input.slotMinutes === null ? {} : { slotMinutes: input.slotMinutes }),
      ...(input.slotCapacity === null
        ? {}
        : {
            slotCapacity: input.slotCapacity === 0 ? null : input.slotCapacity,
          }),
      ...(input.cutoff === null
        ? {}
        : { cutoff: input.cutoff === "none" ? null : input.cutoff }),
      ...(input.pause === null
        ? {}
        : { pause: input.pause === "today" ? "today" : "none" }),
    };
    if (Object.keys(patch).length === 0) {
      throw new ProposalArgumentError(
        "order_ahead_set needs one field that is not null.",
      );
    }
    return patch;
  },
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason:
      "The same receipt answers a repeated change, and settings that stand have the same result.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceOrderAheadManage,
  },
  unavailable: "order ahead change is unavailable",
  prepare: ({ setOrderAhead }) =>
    setOrderAhead === undefined
      ? undefined
      : (patch, call) => setOrderAhead(patch, call.operationId),
});
