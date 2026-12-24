import type { StripeBillingCall } from "@kiji-kinetics/area-billing-contract/server/stripe-account";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationQuerySource } from "@kiji-kinetics/tenancy/data/query-source";
import {
  createBillingAccount,
  readBillingAccount,
  readOrganisationBillingProfile,
  type BillingAccount,
} from "../account/billing-account";
import type { BillingSetupError } from "./billing-error";
import { billingFailure, providerFailure } from "./billing-error";
import { createStripeBillingCustomer } from "./stripe-client";

/**
 * The billing account of an Organisation. The first payment page makes the
 * Stripe customer and the row; a later page keeps both.
 */
export async function ensureBillingAccount(
  call: StripeBillingCall,
  input: Readonly<{
    db: OrganisationQuerySource;
    organisationId: OrganisationId;
    now: number;
  }>,
): Promise<Result<BillingAccount, BillingSetupError>> {
  const { db, organisationId } = input;
  const present = await readBillingAccount(db, organisationId);
  if (present !== null) return { ok: true, value: present };
  const profile = await readOrganisationBillingProfile(db, organisationId);
  if (profile === null) return billingFailure("billing_organisation_not_found");
  const customer = await createStripeBillingCustomer(call, {
    organisationId,
    name: profile.name,
  });
  if (!customer.ok) return providerFailure(customer.error);
  await createBillingAccount(db, {
    organisationId,
    stripeCustomerId: customer.value,
    now: input.now,
  });
  const account = await readBillingAccount(db, organisationId);
  return account === null
    ? billingFailure("billing_provider_unavailable")
    : { ok: true, value: account };
}
