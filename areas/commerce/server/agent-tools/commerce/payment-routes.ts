// The payment routes tools (Plan 98 Slice 3): the agent reads which payment
// account takes each method of the shop's checkout, and proposes a change of
// the routes. A change waits for an owner's or an admin's approval, as the
// Checkout page's publish and activate do.
import { CAPABILITY_KEYS } from "@purin-labs/authority/authorization/capability-catalogue";
import { jsonSchema } from "@purin-labs/agent-tools/define-tool";
import { isRecord } from "@purin-labs/std";
import { textLimit } from "@purin-labs/contract-schema";

import { PAYMENT_METHODS } from "@purin-labs/commerce-control-api/portal/checkout-payment-routes";
import {
  parseCheckoutRoutes,
  type CheckoutRoutesChangeRequest,
} from "../../checkout-routes-action";
import { defineCommerceTool } from "./services";

export const paymentRoutesRead = defineCommerceTool({
  name: "commerce_payment_routes_read",
  description:
    "Read the payment methods of the shop's online checkout, as the Checkout page shows them: for each storefront, its live checkout profile and the payment account that takes each method (card, konbini, bank transfer, PayPay and others). " +
    "accounts lists the shop's payment accounts (Stripe, Square, KOMOJU): each with its binding id, whether it takes payments now, and the methods that it takes. A route with a problem says why it cannot take a payment now. " +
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
  rerun: {
    kind: "script",
    reason:
      "A proposal has one identity for one assignment and one request, so a repeated call gets the first proposal.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceActionPropose,
  },
  unavailable: "payment routes proposal is unavailable",
  handler: ({ proposePaymentRoutes }) =>
    proposePaymentRoutes === undefined
      ? undefined
      : (request, call) =>
          proposePaymentRoutes(request, { toolCallId: call.callId }),
});

function parsePaymentRoutesProposal(raw: unknown): CheckoutRoutesChangeRequest {
  const routes = isRecord(raw) ? parseCheckoutRoutes(raw.routes) : null;
  if (
    !isRecord(raw) ||
    Object.keys(raw).length !== 2 ||
    routes === null ||
    routes.length === 0 ||
    (raw.storefrontId !== null &&
      (typeof raw.storefrontId !== "string" || raw.storefrontId.length === 0))
  )
    throw new TypeError(
      "commerce_propose_payment_routes arguments are invalid",
    );
  return { storefrontId: raw.storefrontId, routes };
}
