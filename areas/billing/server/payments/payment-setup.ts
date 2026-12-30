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

type BillingSetupInput = Readonly<{
  env: StripeBillingBindings;
  db: OrganisationQuerySource;
  organisationId: OrganisationId;
  returnUrl: string;
  now: number;
}>;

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
