import type { Result } from "@kiji-kinetics/kernel/result";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import { isRecord } from "@kiji-kinetics/std";

export type StripeBillingBindings = Readonly<{
  PANTRY_DEPLOYMENT_PROFILE?: string;
  PANTRY_STRIPE_BILLING_SECRET_KEY?: string;
  PANTRY_STRIPE_BILLING_WEBHOOK_SECRET?: string;
  PANTRY_STRIPE_BILLING_PRICE_ID?: string;
  PANTRY_KIJI_AI_SALES_FROM?: string;
}>;

type StripeBillingConfig = Readonly<{
  secretKey: string;
  webhookSecret: string;
  jevPriceId: string | null;
  salesFrom: number | null;
}>;

export const STRIPE_API_VERSION = "2026-12-16.endive";

const STRIPE_JEV_METER_EVENT_NAME = "pantry_jev_input_tokens";

export function stripeBillingConfig(
  env: StripeBillingBindings,
): StripeBillingConfig | null {
  const secretKey = env.PANTRY_STRIPE_BILLING_SECRET_KEY;
  const webhookSecret = env.PANTRY_STRIPE_BILLING_WEBHOOK_SECRET;
  const priceId = env.PANTRY_STRIPE_BILLING_PRICE_ID;
  if (
    secretKey === undefined ||
    !/^(?:sk|rk)_(?:test|live)_[A-Za-z0-9_]+$/u.test(secretKey) ||
    webhookSecret === undefined ||
    !/^whsec_[A-Za-z0-9_]+$/u.test(webhookSecret)
  )
    return null;
  if (
    env.PANTRY_DEPLOYMENT_PROFILE === "production" &&
    !/^(?:sk|rk)_live_/u.test(secretKey)
  )
    return null;
  const salesFrom = Date.parse(env.PANTRY_KIJI_AI_SALES_FROM ?? "");
  return {
    secretKey,
    webhookSecret,
    jevPriceId:
      priceId !== undefined && /^price_[A-Za-z0-9_]+$/u.test(priceId)
        ? priceId
        : null,
    salesFrom: Number.isNaN(salesFrom) ? null : salesFrom,
  };
}

export function jevStripeConfig(
  env: StripeBillingBindings,
): StripeBillingConfig | null {
  const config = stripeBillingConfig(env);
  return config?.jevPriceId == null ? null : config;
}

export type StripeBillingError =
  | Readonly<{ code: "stripe_billing_unavailable" }>
  | Readonly<{ code: "stripe_billing_refused"; status: number }>
  | Readonly<{ code: "stripe_billing_answer_invalid" }>;

export type StripeBillingCall = Readonly<{
  config: StripeBillingConfig;
  fetcher?: typeof fetch;
}>;

export async function stripeBillingRequest(
  call: StripeBillingCall,
  request: Readonly<{
    path: string;
    form?: Readonly<Record<string, string>>;
    method?: "DELETE";
    idempotencyKey?: string;
  }>,
): Promise<Result<Record<string, unknown>, StripeBillingError>> {
  const fetcher = call.fetcher ?? runtimeFetch;
  let response: Response;
  try {
    response = await fetcher(`https://api.stripe.com${request.path}`, {
      method: request.method ?? (request.form === undefined ? "GET" : "POST"),
      headers: {
        authorization: `Bearer ${call.config.secretKey}`,
        "stripe-version": STRIPE_API_VERSION,
        ...(request.form === undefined
          ? {}
          : { "content-type": "application/x-www-form-urlencoded" }),
        ...(request.idempotencyKey === undefined
          ? {}
          : { "idempotency-key": request.idempotencyKey }),
      },
      ...(request.form === undefined
        ? {}
        : { body: new URLSearchParams(request.form).toString() }),
    });
  } catch {
    return { ok: false, error: { code: "stripe_billing_unavailable" } };
  }
  if (response.status === 429 || response.status >= 500)
    return { ok: false, error: { code: "stripe_billing_unavailable" } };
  if (!response.ok)
    return {
      ok: false,
      error: { code: "stripe_billing_refused", status: response.status },
    };
  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    return { ok: false, error: { code: "stripe_billing_answer_invalid" } };
  }
  return isRecord(raw)
    ? { ok: true, value: raw }
    : { ok: false, error: { code: "stripe_billing_answer_invalid" } };
}

export async function sendStripeJevMeterEvent(
  call: StripeBillingCall,
  input: Readonly<{
    customerId: string;
    value: number;
    identifier: string;
    timestamp: number;
  }>,
): Promise<Result<null, StripeBillingError>> {
  const sent = await stripeBillingRequest(call, {
    path: "/v1/billing/meter_events",
    form: {
      event_name: STRIPE_JEV_METER_EVENT_NAME,
      identifier: input.identifier,
      timestamp: String(input.timestamp),
      "payload[stripe_customer_id]": input.customerId,
      "payload[value]": String(input.value),
    },
    idempotencyKey: input.identifier,
  });
  return sent.ok ? { ok: true, value: null } : sent;
}
