import type { AiCurrency } from "@kiji-kinetics/control-api/portal/ai-balance";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { isRecord } from "@kiji-kinetics/std";
import { PORTAL_CONFIGURATION_KEY } from "../prices/products";
import {
  stripeBillingRequest,
  type StripeBillingCall,
  type StripeBillingError,
} from "@kiji-kinetics/area-billing-contract/server/stripe-account";

const INVALID: Result<never, StripeBillingError> = {
  ok: false,
  error: { code: "stripe_billing_answer_invalid" },
};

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
    idempotencyKey: `pantry-billing-customer:${input.organisationId}`,
  });
  if (!created.ok) return created;
  return typeof created.value.id === "string" &&
    /^cus_[A-Za-z0-9]+$/u.test(created.value.id)
    ? { ok: true, value: created.value.id }
    : INVALID;
}

export async function createStripeBillingCheckout(
  call: StripeBillingCall,
  input: Readonly<{
    organisationId: string;
    customerId: string;
    priceId: string;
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
        "line_items[0][price]": input.priceId,
        "metadata[organisation_id]": input.organisationId,
        "subscription_data[metadata][organisation_id]": input.organisationId,
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
      },
    }),
  );
}

export async function createPurchaseCheckout(
  call: StripeBillingCall,
  input: Readonly<{
    organisationId: string;
    customerId: string;
    successUrl: string;
    cancelUrl: string;
    purchase:
      | Readonly<{ kind: "plan"; priceId: string; startedBy: UserId }>
      | Readonly<{
          kind: "credits";
          currency: AiCurrency;
          priceMinor: number;
        }>;
  }>,
): Promise<Result<string, StripeBillingError>> {
  const { purchase } = input;
  const metadata = {
    organisation_id: input.organisationId,
    [PRODUCT_KEY]: purchase.kind,
  };
  return sessionUrl(
    await stripeBillingRequest(call, {
      path: "/v1/checkout/sessions",
      form: {
        customer: input.customerId,
        client_reference_id: input.organisationId,
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        "tax_id_collection[enabled]": "true",
        "customer_update[name]": "auto",
        "customer_update[address]": "auto",
        "line_items[0][quantity]": "1",
        ...(purchase.kind === "plan"
          ? {
              mode: "subscription",
              "line_items[0][price]": purchase.priceId,
              ...metadataForm("metadata", metadata),
              ...metadataForm("subscription_data[metadata]", {
                ...metadata,
                started_by: purchase.startedBy,
              }),
            }
          : {
              mode: "payment",
              "line_items[0][price_data][currency]":
                purchase.currency.toLowerCase(),
              "line_items[0][price_data][unit_amount]": String(
                purchase.priceMinor,
              ),
              "line_items[0][price_data][product_data][name]":
                "Kiji AI credits",
              ...metadataForm("metadata", {
                ...metadata,
                credits_currency: purchase.currency,
                credits_minor: String(purchase.priceMinor),
              }),
              "invoice_creation[enabled]": "true",
              ...metadataForm(
                "invoice_creation[invoice_data][metadata]",
                metadata,
              ),
            }),
      },
    }),
  );
}

export const PRODUCT_KEY = "pantry_product";

function metadataForm(
  field: string,
  values: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [`${field}[${key}]`, value]),
  );
}

export async function readPlanPrice(
  call: StripeBillingCall,
  input: Readonly<{ key: string; currency: AiCurrency; priceMinor: number }>,
): Promise<Result<string, StripeBillingError>> {
  const found = await stripeBillingRequest(call, {
    path: `/v1/prices?active=true&lookup_keys[]=${encodeURIComponent(input.key)}`,
  });
  if (!found.ok) return found;
  const prices: unknown = found.value.data;
  const price: unknown = Array.isArray(prices) ? prices[0] : null;
  return isRecord(price) &&
    typeof price.id === "string" &&
    price.unit_amount === input.priceMinor &&
    price.currency === input.currency.toLowerCase()
    ? { ok: true, value: price.id }
    : INVALID;
}

export function readStripeSubscription(
  call: StripeBillingCall,
  subscriptionId: string,
): Promise<Result<Record<string, unknown>, StripeBillingError>> {
  return stripeBillingRequest(call, {
    path: `/v1/subscriptions/${encodeURIComponent(subscriptionId)}?expand[]=latest_invoice`,
  });
}

export function endStripeSubscription(
  call: StripeBillingCall,
  subscriptionId: string,
  when: "now" | "period_end",
): Promise<Result<Record<string, unknown>, StripeBillingError>> {
  const path = `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`;
  return stripeBillingRequest(
    call,
    when === "now"
      ? { path, method: "DELETE" }
      : { path, form: { cancel_at_period_end: "true" } },
  );
}

export async function readChargeCustomer(
  call: StripeBillingCall,
  chargeId: string,
): Promise<Result<string | null, StripeBillingError>> {
  const charge = await stripeBillingRequest(call, {
    path: `/v1/charges/${encodeURIComponent(chargeId)}`,
  });
  if (!charge.ok) return charge;
  const { customer } = charge.value;
  return { ok: true, value: typeof customer === "string" ? customer : null };
}

export async function createStripeBillingPortal(
  call: StripeBillingCall,
  input: Readonly<{ customerId: string; returnUrl: string }>,
): Promise<Result<string, StripeBillingError>> {
  const configuration = await readPortalConfiguration(call);
  if (!configuration.ok) return configuration;
  return sessionUrl(
    await stripeBillingRequest(call, {
      path: "/v1/billing_portal/sessions",
      form: {
        customer: input.customerId,
        return_url: input.returnUrl,
        ...(configuration.value === null
          ? {}
          : { configuration: configuration.value }),
      },
    }),
  );
}

async function readPortalConfiguration(
  call: StripeBillingCall,
): Promise<Result<string | null, StripeBillingError>> {
  const found = await stripeBillingRequest(call, {
    path: "/v1/billing_portal/configurations?active=true&limit=100",
  });
  if (!found.ok) return found;
  const list: unknown = found.value.data;
  if (!Array.isArray(list)) return INVALID;
  for (const one of list as readonly unknown[])
    if (
      isRecord(one) &&
      typeof one.id === "string" &&
      isRecord(one.metadata) &&
      one.metadata[PORTAL_CONFIGURATION_KEY] === "true"
    )
      return { ok: true, value: one.id };
  return { ok: true, value: null };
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
