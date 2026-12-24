import type { BillingPaymentState } from "@kiji-kinetics/control-api/portal/billing";

/** Stripe's subscription status as a payment state. */
export function subscriptionPaymentState(
  status: unknown,
): Exclude<BillingPaymentState, "none"> | null {
  switch (status) {
    case "active":
    case "trialing":
      return "active";
    case "past_due":
    case "unpaid":
    case "incomplete":
    case "paused":
      return "past_due";
    case "canceled":
    case "incomplete_expired":
      return "canceled";
    default:
      return null;
  }
}
