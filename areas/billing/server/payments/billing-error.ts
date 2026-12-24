import type { StripeBillingError } from "@kiji-kinetics/area-billing-contract/server/stripe-account";
import type { Result } from "@kiji-kinetics/kernel/result";

/** Why no Stripe page opened. */
export type BillingSetupError = Readonly<{
  code:
    /** This deployment does not sell this through Stripe. */
    | "billing_closed"
    | "billing_organisation_not_found"
    /** Payment is set up. "Manage payment" changes the card. */
    | "billing_payment_already_set_up"
    /** The shop has a plan. "Manage payment" changes it. */
    | "billing_plan_active"
    /** Stripe keeps one currency for a customer, from the first payment. */
    | "billing_currency_fixed"
    /** Payment setup never started, so there is nothing to manage. */
    | "billing_account_missing"
    | "billing_provider_unavailable"
    | "billing_provider_refused";
}>;

export function billingFailure(
  code: BillingSetupError["code"],
): Result<never, BillingSetupError> {
  return { ok: false, error: { code } };
}

export function providerFailure(
  error: StripeBillingError,
): Result<never, BillingSetupError> {
  return billingFailure(
    error.code === "stripe_billing_refused"
      ? "billing_provider_refused"
      : "billing_provider_unavailable",
  );
}
