import {
  stripeBillingConfig,
  type StripeBillingBindings,
} from "@kiji-kinetics/area-billing-contract/server/stripe-account";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationQuerySource } from "@kiji-kinetics/tenancy/data/query-source";
import { readBillingAccount } from "../account/billing-account";
import { ensureBillingAccount } from "./billing-customer";
import {
  billingFailure,
  providerFailure,
  type BillingSetupError,
} from "./billing-error";
import {
  createStripeBillingCheckout,
  createStripeBillingPortal,
} from "./stripe-client";

/**
 * Payment setup of paid Jev use in Pantry's own Stripe account (Plan 95 step
 * 6), and the Stripe page for the card, the plan and the invoices. Only the
 * owner starts it; the route checks the role. Pantry shows no card form and
 * keeps no card data: each function answers a Stripe address that the owner
 * opens.
 */
type BillingSetupInput = Readonly<{
  env: StripeBillingBindings;
  db: OrganisationQuerySource;
  organisationId: OrganisationId;
  /** The Portal address that Stripe returns the owner to. */
  returnUrl: string;
  now: number;
}>;

/**
 * "Set up payment": the address of a Stripe Checkout in subscription mode
 * with the one metered price of Jev.
 */
export async function startBillingPaymentSetup(
  input: BillingSetupInput,
): Promise<Result<Readonly<{ url: string }>, BillingSetupError>> {
  const config = stripeBillingConfig(input.env);
  if (config === null || config.jevPriceId === null)
    return billingFailure("billing_closed");
  const account = await ensureBillingAccount({ config }, input);
  if (!account.ok) return account;
  const { paymentState, stripeCustomerId } = account.value;
  if (paymentState === "active" || paymentState === "past_due")
    return billingFailure("billing_payment_already_set_up");
  const checkout = await createStripeBillingCheckout(
    { config },
    {
      organisationId: input.organisationId,
      customerId: stripeCustomerId,
      priceId: config.jevPriceId,
      successUrl: input.returnUrl,
      cancelUrl: input.returnUrl,
    },
  );
  return checkout.ok
    ? { ok: true, value: { url: checkout.value } }
    : providerFailure(checkout.error);
}

/** "Manage payment": the address of the Stripe Customer Portal. */
export async function openBillingPaymentPortal(
  input: BillingSetupInput,
): Promise<Result<Readonly<{ url: string }>, BillingSetupError>> {
  const config = stripeBillingConfig(input.env);
  if (config === null) return billingFailure("billing_closed");
  const account = await readBillingAccount(input.db, input.organisationId);
  if (account === null) return billingFailure("billing_account_missing");
  const portal = await createStripeBillingPortal(
    { config },
    { customerId: account.stripeCustomerId, returnUrl: input.returnUrl },
  );
  return portal.ok
    ? { ok: true, value: { url: portal.value } }
    : providerFailure(portal.error);
}
