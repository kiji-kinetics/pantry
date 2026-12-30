import type { StripeBillingError } from "@kiji-kinetics/area-billing-contract/server/stripe-account";
import type { Result } from "@kiji-kinetics/kernel/result";

export type BillingSetupError = Readonly<{
  code:
    | "billing_closed"
    | "billing_organisation_not_found"
    | "billing_payment_already_set_up"
    | "billing_plan_active"
    | "billing_currency_fixed"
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
