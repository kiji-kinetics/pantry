import type { StripeBillingCall } from "@kiji-kinetics/area-billing-contract/server/stripe-account";
import {
  isAiCurrency,
  type AiCurrency,
} from "@kiji-kinetics/control-api/portal/ai-balance";
import type { Env } from "@kiji-kinetics/kernel/env";
import { isRecord } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { microOfMinor } from "../prices/charge";
import { CREDIT_DAYS } from "../prices/products";
import { applyToWallet, syncPlan } from "./plan-payment";
import { PRODUCT_KEY } from "./stripe-client";

const DAY_MS = 24 * 3_600_000;

/** What a Stripe event says about a plan or about credits. */
export type PurchaseEvent =
  | Readonly<{ kind: "plan"; customerId: string; subscriptionId: string }>
  | Readonly<{
      kind: "credits_paid";
      customerId: string;
      amountId: string;
      currency: AiCurrency;
      amountMinor: number;
      paidAt: number;
    }>
  /** The money of a payment went back, or its bank asks for it. */
  | (Readonly<{ kind: "payment_returned"; amountId: string }> &
      (Readonly<{ customerId: string }> | Readonly<{ chargeId: string }>));

/**
 * The plan or the credits that an event is about, or null when the event is
 * about Jev. `other`: it is about a purchase, and it changes nothing.
 */
export function parsePurchaseEvent(
  type: string,
  created: number,
  object: Readonly<Record<string, unknown>>,
): PurchaseEvent | "other" | null {
  switch (type) {
    case "charge.refunded":
      // A part that goes back does not end the credits. Kiji returns all of it.
      return object.refunded === true &&
        typeof object.payment_intent === "string" &&
        typeof object.customer === "string"
        ? {
            kind: "payment_returned",
            amountId: creditsId(object.payment_intent),
            customerId: object.customer,
          }
        : "other";
    case "charge.dispute.created":
      return typeof object.payment_intent === "string" &&
        typeof object.charge === "string"
        ? {
            kind: "payment_returned",
            amountId: creditsId(object.payment_intent),
            chargeId: object.charge,
          }
        : "other";
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return checkoutPurchase(created, object);
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return productOf(object.metadata) === "plan"
        ? planEvent(object.customer, object.id)
        : null;
    case "invoice.paid":
    case "invoice.payment_failed": {
      if (productOf(object.metadata) === "credits") return "other";
      const details = isRecord(object.parent)
        ? object.parent.subscription_details
        : null;
      return isRecord(details) && productOf(details.metadata) === "plan"
        ? planEvent(object.customer, details.subscription)
        : null;
    }
    default:
      return null;
  }
}

/** Gives the shop what the event says. It throws when a store does not answer. */
export async function applyPurchaseEvent(
  input: Readonly<{
    env: Env;
    call: StripeBillingCall;
    scope: OrganisationExecutionScope;
    event: PurchaseEvent;
    now: number;
  }>,
): Promise<"changed" | "unchanged"> {
  const { env, scope, event } = input;
  switch (event.kind) {
    case "plan":
      return syncPlan({ ...input, subscriptionId: event.subscriptionId });
    case "credits_paid":
      await applyToWallet(env, scope, {
        kind: "amount_paid",
        amount: {
          amountId: event.amountId,
          currency: event.currency,
          amountMicro: microOfMinor(event.amountMinor, event.currency),
          endsAt: event.paidAt + CREDIT_DAYS * DAY_MS,
        },
      });
      return "changed";
    case "payment_returned":
      await applyToWallet(env, scope, {
        kind: "amount_returned",
        amountId: event.amountId,
      });
      return "changed";
  }
}

function checkoutPurchase(
  created: number,
  object: Readonly<Record<string, unknown>>,
): PurchaseEvent | "other" | null {
  const product = productOf(object.metadata);
  if (product === "plan")
    return planEvent(object.customer, object.subscription);
  if (product !== "credits" || !isRecord(object.metadata)) return null;
  const { credits_currency: currency, credits_minor: minor } = object.metadata;
  const amountMinor = Number(minor);
  // A payment that takes days is `unpaid` first, and has its own event later.
  return object.payment_status === "paid" &&
    typeof object.customer === "string" &&
    typeof object.payment_intent === "string" &&
    isAiCurrency(currency) &&
    Number.isSafeInteger(amountMinor) &&
    amountMinor > 0
    ? {
        kind: "credits_paid",
        customerId: object.customer,
        amountId: creditsId(object.payment_intent),
        currency,
        amountMinor,
        paidAt: created * 1_000,
      }
    : "other";
}

function planEvent(
  customerId: unknown,
  subscriptionId: unknown,
): PurchaseEvent | "other" {
  return typeof customerId === "string" && typeof subscriptionId === "string"
    ? { kind: "plan", customerId, subscriptionId }
    : "other";
}

/** The id of the amount in the wallet that this payment bought. */
function creditsId(paymentIntent: string): string {
  return `credits_${paymentIntent}`;
}

function productOf(metadata: unknown): unknown {
  return isRecord(metadata) ? metadata[PRODUCT_KEY] : undefined;
}
