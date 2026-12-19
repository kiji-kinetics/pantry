import {
  DISCOUNT_TITLE_LIMIT,
  parseShopDiscountDraft,
} from "@kiji-kinetics/control-api";
import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type } from "typebox";
import { noArguments } from "@kiji-kinetics/agent-tools/define-tool";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";

import { defineCommerceTool } from "./services";

/**
 * The shop's discounts (Plan 190 phase 3). The agent reads them, makes one and
 * turns one off, as the person who asked may on the Discounts page.
 */
export const discountsRead = defineCommerceTool({
  name: "discounts_read",
  description:
    "Read the shop's discounts, as staff see them on the Discounts page: the title, the code (null: it applies by itself), the offer (a percent, an amount in yen, or free shipping inside Japan), the products (null: the whole order), the minimum subtotal, the start and the end, the use limit, one use for each customer, the state (active, scheduled, ended or off) and how many orders used it. It names no buyer.",
  input: noArguments(),
  decode: () => null,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "discounts read is unavailable",
  handler: ({ readDiscounts }) =>
    readDiscounts === undefined ? undefined : () => readDiscounts(),
});

const nullable = <T>(schema: object) => Type.Unsafe<T | null>(schema);
const positive = { type: ["integer", "null"], minimum: 1 };

const DISCOUNT_CHANGE = {
  rerun: {
    kind: "any_caller",
    reason:
      "The operation names the discount, so a repeated call makes no second one, and a discount that is off stays off.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceDiscountManage,
  },
  unavailable: "discount change is unavailable",
} as const;

export const discountCreate = defineCommerceTool({
  name: "discount_create",
  description:
    "Make one discount, as an admin does on the Discounts page. It works at once and nobody can edit it: to change it, turn it off and make another. " +
    "Say the offer, the code, the limits and the dates to the person before you call this, and use only what the person gave. " +
    "Give exactly one of percent (1 to 100), amountMinor (yen) or freeShipping true (inside Japan only, and the shop pays the carrier). " +
    "code: 3 to 40 letters, digits, - or _; null makes a discount that applies to each order by itself. productIds: null is the whole order; free shipping needs null. " +
    "startsAt and endsAt: UTC instants such as 2026-12-20T15:00:00.000Z; null is from now, and no end. usageLimit: the uses of all buyers together; null is no limit.",
  input: Type.Object(
    {
      title: Type.String(
        textLimit({ minLength: 1, maxLength: DISCOUNT_TITLE_LIMIT }),
      ),
      code: nullable<string>(
        textLimit({ type: ["string", "null"], maxLength: 40 }),
      ),
      percent: nullable<number>({ ...positive, maximum: 100 }),
      amountMinor: nullable<number>(positive),
      freeShipping: Type.Boolean(),
      productIds: nullable<string[]>({
        type: ["array", "null"],
        items: textLimit({ type: "string", minLength: 1, maxLength: 200 }),
      }),
      minimumSubtotalMinor: nullable<number>(positive),
      startsAt: nullable<string>(
        textLimit({ type: ["string", "null"], maxLength: 30 }),
      ),
      endsAt: nullable<string>(
        textLimit({ type: ["string", "null"], maxLength: 30 }),
      ),
      usageLimit: nullable<number>(positive),
      oncePerCustomer: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  decode: ({ percent, amountMinor, freeShipping, ...input }) => {
    const offers = [
      ...(percent === null ? [] : [{ kind: "percent", percent }]),
      ...(amountMinor === null ? [] : [{ kind: "amount", amountMinor }]),
      ...(freeShipping ? [{ kind: "free_shipping" }] : []),
    ];
    const draft =
      offers.length === 1
        ? parseShopDiscountDraft({ ...input, offer: offers[0] })
        : null;
    if (draft === null)
      throw new ProposalArgumentError(
        "discount_create needs exactly one of percent, amountMinor or freeShipping true, a code of 3 to 40 letters, digits, - or _ (or null), UTC instants with milliseconds, and an end after the start. Free shipping needs productIds null. Nothing changed.",
      );
    return draft;
  },
  effect: "receipt",
  ...DISCOUNT_CHANGE,
  prepare: ({ createDiscount }) =>
    createDiscount === undefined
      ? undefined
      : (draft, call) => createDiscount(draft, call.operationId),
});

export const discountTurnOff = defineCommerceTool({
  name: "discount_turn_off",
  description:
    "Turn off one discount, as an admin does on the Discounts page. Take discountId from discounts_read. New checkouts do not get it, and orders that buyers already placed keep it. Nobody can turn it on again.",
  input: Type.Object(
    {
      discountId: Type.String(textLimit({ minLength: 1, maxLength: 200 })),
    },
    { additionalProperties: false },
  ),
  decode: (input) => input.discountId,
  effect: "receipt",
  ...DISCOUNT_CHANGE,
  prepare: ({ turnOffDiscount }) =>
    turnOffDiscount === undefined
      ? undefined
      : (discountId, call) => turnOffDiscount(discountId, call.operationId),
});
