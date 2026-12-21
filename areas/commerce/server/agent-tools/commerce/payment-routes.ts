// The tools of the online checkout: the agent reads which payment account takes
// each method of the shop's checkout (Plan 98 Slice 3) and the design of its
// page (Plan 170), and proposes a change of either. A change waits for an owner's or an admin's approval, as the
// Checkout page's publish and activate do.
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { isRecord } from "@kiji-kinetics/std";
import { textLimit } from "@kiji-kinetics/contract-schema";

import { PAYMENT_METHODS } from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";
import type { CheckoutDesignChangeRequest } from "../../checkout-design-action";
import { parseNamedStorefront } from "../../checkout-profile-change";
import {
  parseCheckoutRoutes,
  type CheckoutRoutesChangeRequest,
} from "../../checkout-routes-action";
import { COMMERCE_PROPOSAL, defineCommerceTool } from "./services";

export const paymentRoutesRead = defineCommerceTool({
  name: "commerce_payment_routes_read",
  description:
    "Read the payment methods of the shop's online checkout, as the Checkout page shows them: for each storefront, its live checkout profile and the payment account that takes each method (card, konbini, bank transfer, PayPay and others). " +
    "accounts lists the shop's payment accounts (Square, KOMOJU): each with its binding id, whether it takes payments now, and the methods that it takes. A route with a problem says why it cannot take a payment now. " +
    "design is the look of the storefront's checkout page: commerce_propose_checkout_design changes it. " +
    "It names no key and no buyer.",
  input: jsonSchema({
    type: "object",
    properties: {},
    additionalProperties: false,
  }),
  decode: (input) => {
    if (!isRecord(input) || Object.keys(input).length !== 0)
      throw new TypeError("commerce_payment_routes_read takes no arguments");
    return {};
  },
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "payment routes read is unavailable",
  handler: ({ readPaymentRoutes }) =>
    readPaymentRoutes === undefined ? undefined : () => readPaymentRoutes(),
});

export const paymentRoutesProposal = defineCommerceTool({
  name: "commerce_propose_payment_routes",
  description:
    "Propose new payment routes for a storefront's online checkout: the payment account that takes each method. " +
    "Read commerce_payment_routes_read first. routes is the whole new list: each method once, with the paymentProviderBindingId of an account that takes payments now and takes that method; a method that is not in the list is turned off. " +
    "storefrontId names the storefront; null when the shop has one. " +
    "This records a proposal for approval and changes nothing. An owner or admin approves it on its card, with a step-up sign-in; then Pantry publishes and activates a new revision of the live checkout profile with these routes. " +
    "Never say that the routes changed before the approval.",
  input: jsonSchema({
    type: "object",
    properties: {
      storefrontId: textLimit({
        type: ["string", "null"],
        minLength: 1,
        maxLength: 255,
      }),
      routes: {
        type: "array",
        minItems: 1,
        maxItems: PAYMENT_METHODS.length,
        items: {
          type: "object",
          properties: {
            method: { type: "string", enum: [...PAYMENT_METHODS] },
            paymentProviderBindingId: textLimit({
              type: "string",
              minLength: 1,
              maxLength: 255,
            }),
          },
          required: ["method", "paymentProviderBindingId"],
          additionalProperties: false,
        },
      },
    },
    required: ["storefrontId", "routes"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parsePaymentRoutesProposal(input),
  effect: "proposal",
  ...COMMERCE_PROPOSAL,
  unavailable: "payment routes proposal is unavailable",
  handler: ({ proposePaymentRoutes }) =>
    proposePaymentRoutes === undefined
      ? undefined
      : (request, call) =>
          proposePaymentRoutes(request, { toolCallId: call.callId }),
});

function parsePaymentRoutesProposal(raw: unknown): CheckoutRoutesChangeRequest {
  const named = parseNamedStorefront(raw);
  const routes = isRecord(raw) ? parseCheckoutRoutes(raw.routes) : null;
  if (
    !isRecord(raw) ||
    Object.keys(raw).length !== 2 ||
    named === null ||
    routes === null ||
    routes.length === 0
  )
    throw new TypeError(
      "commerce_propose_payment_routes arguments are invalid",
    );
  return { ...named, routes };
}

export const checkoutDesignProposal = defineCommerceTool({
  name: "commerce_propose_checkout_design",
  description:
    "Propose a new design for a storefront's online checkout page, as the Checkout sheet of the Menu Designer sets it. " +
    "Read the design now with commerce_payment_routes_read. design holds only the fields that change: accentColor (#rrggbb, dark enough for white text, or null for the shop's own colour), corners, font (serif is Mincho), orderPictures (product pictures in the order), postalCodeFill (the Japanese postal code fills the address), addressProblem (a wrong address: ignore it, warn the buyer, or block the order), trackButton (the carrier's tracking button on the order page), discountCode (a field where the buyer enters a discount code; a code from discount_create needs it) and gift (what a buyer can add to a gift order: off, message for a card message, or message_and_noshi for a card message and a noshi band with a name). " +
    "storefrontId names the storefront; null when the shop has one. " +
    "This records a proposal for approval and changes nothing. An owner or admin approves it on its card, with a step-up sign-in; then Pantry publishes and activates the design. " +
    "Never say that the design changed before the approval.",
  input: jsonSchema({
    type: "object",
    properties: {
      storefrontId: textLimit({
        type: ["string", "null"],
        minLength: 1,
        maxLength: 255,
      }),
      design: {
        type: "object",
        properties: {
          accentColor: textLimit({
            type: ["string", "null"],
            minLength: 7,
            maxLength: 7,
          }),
          corners: { type: "string", enum: ["square", "soft", "round"] },
          font: { type: "string", enum: ["sans", "serif", "rounded"] },
          orderPictures: { type: "boolean" },
          postalCodeFill: { type: "boolean" },
          addressProblem: { type: "string", enum: ["ignore", "warn", "block"] },
          trackButton: { type: "boolean" },
          discountCode: { type: "boolean" },
          gift: {
            type: "string",
            enum: ["off", "message", "message_and_noshi"],
          },
        },
        minProperties: 1,
        additionalProperties: false,
      },
    },
    required: ["storefrontId", "design"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: (input) => parseCheckoutDesignProposal(input),
  effect: "proposal",
  ...COMMERCE_PROPOSAL,
  unavailable: "checkout design proposal is unavailable",
  handler: ({ proposeCheckoutDesign }) =>
    proposeCheckoutDesign === undefined
      ? undefined
      : (request, call) =>
          proposeCheckoutDesign(request, { toolCallId: call.callId }),
});

function parseCheckoutDesignProposal(
  raw: unknown,
): CheckoutDesignChangeRequest {
  const named = parseNamedStorefront(raw);
  if (
    !isRecord(raw) ||
    Object.keys(raw).length !== 2 ||
    named === null ||
    !isRecord(raw.design)
  )
    throw new TypeError(
      "commerce_propose_checkout_design arguments are invalid",
    );
  return { ...named, change: raw.design };
}
