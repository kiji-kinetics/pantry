import type { Result } from "@kiji-kinetics/kernel/result";
import {
  stripeBillingRequest,
  type StripeBillingCall,
  type StripeBillingError,
} from "@kiji-kinetics/area-billing-contract/server/stripe-account";

/**
 * The customers, the Checkout and the Customer Portal of Pantry's own Stripe
 * account. Stripe shows each card form, so Pantry keeps no card data.
 */
const INVALID: Result<never, StripeBillingError> = {
  ok: false,
  error: { code: "stripe_billing_answer_invalid" },
};

/** The Stripe customer of one Organisation. Its metadata names the Organisation. */
export async function createStripeBillingCustomer(
  call: StripeBillingCall,
  input: Readonly<{ organisationId: string; name: string }>,
): Promise<Result<string, StripeBillingError>> {
  const created = await stripeBillingRequest(call, {
    path: "/v1/customers",
    form: {
      name: input.name,
      "metadata[organisation_id]": input.organisationId,
    },
    // One customer for each Organisation, also when the first answer is lost.
    idempotencyKey: `pantry-billing-customer:${input.organisationId}`,
  });
  if (!created.ok) return created;
  return typeof created.value.id === "string" &&
    /^cus_[A-Za-z0-9]+$/u.test(created.value.id)
    ? { ok: true, value: created.value.id }
    : INVALID;
}

/**
 * A Stripe Checkout session in subscription mode with the one metered price.
 * The session and its subscription name the Organisation, so that a webhook
 * event finds its billing account.
 */
export async function createStripeBillingCheckout(
  call: StripeBillingCall,
  input: Readonly<{
    organisationId: string;
    customerId: string;
    successUrl: string;
    cancelUrl: string;
  }>,
): Promise<Result<string, StripeBillingError>> {
  return sessionUrl(
    await stripeBillingRequest(call, {
      path: "/v1/checkout/sessions",
      form: {
        mode: "subscription",
        customer: input.customerId,
        client_reference_id: input.organisationId,
        "line_items[0][price]": call.config.priceId,
        "metadata[organisation_id]": input.organisationId,
        "subscription_data[metadata][organisation_id]": input.organisationId,
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
      },
    }),
  );
}

/** A Stripe Customer Portal session, for the card and the invoices. */
export async function createStripeBillingPortal(
  call: StripeBillingCall,
  input: Readonly<{ customerId: string; returnUrl: string }>,
): Promise<Result<string, StripeBillingError>> {
  return sessionUrl(
    await stripeBillingRequest(call, {
      path: "/v1/billing_portal/sessions",
      form: { customer: input.customerId, return_url: input.returnUrl },
    }),
  );
}

function sessionUrl(
  session: Result<Record<string, unknown>, StripeBillingError>,
): Result<string, StripeBillingError> {
  if (!session.ok) return session;
  return typeof session.value.url === "string" &&
    session.value.url.startsWith("https://")
    ? { ok: true, value: session.value.url }
    : INVALID;
}
