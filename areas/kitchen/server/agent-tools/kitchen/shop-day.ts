import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import {
  defineKitchenTool,
  type ShopDayCloseProposeRequest,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";

/**
 * Plan 110 phase 2: the Close the day sheet for the Portal chat agent and
 * Slack. The agent reads the shop's day and proposes its close with the cash
 * that the person counted; the person who asked confirms the card. The agent
 * closes nothing itself.
 */

export const shopDayRead = defineKitchenTool({
  name: "shop_day_read",
  description:
    "Read the shop's day, as the Close the day sheet shows it. state open: the day that is open now. summary has businessDate, the window, sales by channel and tax rate (amount and tax with tax included; export true is a sale shipped out of Japan, free of consumption tax), charges (shipping, duty, the foreign tax of an export, …), refunds, tenders (each way of payment), cash (openingFloat, sales and refunds in cash), exceptions (the orders that wait for a payment or a refund), disputes (chargebacks that opened, were won or were lost) and unplacedCaptures (payments with no order that opened, were refunded or became an order by hand). expectedBeforePaidOutMinor is the cash that the drawer should hold before the cash paid from it. firstClose true means the shop never closed a day: the person gives the float that the drawer started with. state closed: the shop closed today already; close has the counted cash, the expected cash and the difference (below zero: short). state shop_hours_not_set: the shop needs its hours on the Hours & roster page first. state not_connected: the shop has no commerce connection. " +
    "Each amount is in the minor unit of the currency. To close the day, use shop_day_close_propose.",
  input: jsonSchema({
    type: "object",
    properties: {},
    required: [],
    additionalProperties: false,
  }),
  decode: () => null,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: { kind: "capability", capability: CAPABILITY_KEYS.shopDayRead },
  unavailable: "shop day read is unavailable",
  handler: ({ readShopDay }) =>
    readShopDay === undefined ? undefined : () => readShopDay(),
});

const MINOR = { type: "integer", minimum: 0, maximum: 1_000_000_000_000 };

export const shopDayClosePropose = defineKitchenTool({
  name: "shop_day_close_propose",
  description:
    "Propose the close of the shop's open day, for the person who asked to confirm on a card in this chat. Nothing closes until they confirm; then the day closes one time, and the books post it. Give the cash that the person counted in the drawer (countedCashMinor), the cash paid from the drawer during the day (cashPaidOutMinor) and the cash that stays in the drawer as the float for tomorrow (nextFloatMinor). Give openingFloatMinor, the float that the drawer started with, only when shop_day_read says firstClose true; else null. Each amount is in the minor unit of the currency. Do not guess a count: ask the person. " +
    "The card shows the cash that the drawer should hold and the difference. A sale or a refund before the confirmation refuses the card: read the day again and propose a new card with a new count.",
  input: jsonSchema({
    type: "object",
    properties: {
      countedCashMinor: MINOR,
      cashPaidOutMinor: MINOR,
      nextFloatMinor: MINOR,
      openingFloatMinor: { ...MINOR, type: ["integer", "null"] },
    },
    required: [
      "countedCashMinor",
      "cashPaidOutMinor",
      "nextFloatMinor",
      "openingFloatMinor",
    ],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseShopDayCloseArgs,
  // The person who asked confirms the close on a card; the tool closes
  // nothing.
  effect: "proposal",
  rerun: { kind: "none" },
  selection: { kind: "capability", capability: CAPABILITY_KEYS.shopDayClose },
  unavailable: "shop day close proposal is unavailable",
  handler: ({ proposeShopDayClose }) =>
    proposeShopDayClose === undefined
      ? undefined
      : (request) => proposeShopDayClose(request),
});

const KEYS = [
  "countedCashMinor",
  "cashPaidOutMinor",
  "nextFloatMinor",
  "openingFloatMinor",
] as const;

function parseShopDayCloseArgs(input: unknown): ShopDayCloseProposeRequest {
  const amount = (value: unknown): value is number =>
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 1_000_000_000_000;
  if (
    !isRecord(input) ||
    !hasExactKeys(input, KEYS) ||
    !amount(input.countedCashMinor) ||
    !amount(input.cashPaidOutMinor) ||
    !amount(input.nextFloatMinor) ||
    !(input.openingFloatMinor === null || amount(input.openingFloatMinor))
  )
    throw new ProposalArgumentError(
      "Give countedCashMinor, cashPaidOutMinor and nextFloatMinor as whole amounts from 0 in the minor unit of the currency, and openingFloatMinor as one, or null when it is not the shop's first close.",
    );
  return {
    countedCashMinor: input.countedCashMinor,
    cashPaidOutMinor: input.cashPaidOutMinor,
    nextFloatMinor: input.nextFloatMinor,
    openingFloatMinor: input.openingFloatMinor,
  };
}
