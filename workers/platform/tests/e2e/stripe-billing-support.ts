// The Stripe account of Kiji in the billing journeys. The fake only records
// each request and answers with an id, an address or the object that the
// journey put there. An event has the signature of the billing webhook.
import { exports } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { expect } from "vitest";
import {
  parseBillingView,
  type BillingView,
} from "@kiji-kinetics/control-api/portal/billing";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { bytesToHex, isRecord } from "@kiji-kinetics/std";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import { controlFetch } from "./chat-journey-support";
import { PUBLIC_ORIGIN } from "./hibernatable-socket-support";
import { network } from "./network";

// The value of vitest.e2e.config.ts.
const WEBHOOK_SECRET = "whsec_pantrybillinge2e";

export type StripeCall = Readonly<{
  method: string;
  key: string;
  path: string;
  form: Readonly<Record<string, string>>;
  idempotencyKey: string | null;
}>;

export type FakeStripe = {
  /** Each request that changes something. */
  readonly calls: StripeCall[];
  /** The customer ids that the fake gave. */
  readonly customers: string[];
  /** The prices by lookup key, as `{ id, unit_amount, currency }`. */
  readonly prices: Map<string, Readonly<Record<string, unknown>>>;
  /** The objects that a read by id answers, by their path. */
  readonly objects: Map<string, Record<string, unknown>>;
  /** True: Stripe answers each request with a fault. */
  down: boolean;
};

export function installFakeStripe(): FakeStripe {
  const stripe: FakeStripe = {
    calls: [],
    customers: [],
    prices: new Map(),
    objects: new Map(),
    down: false,
  };
  network.use(
    http.all("https://api.stripe.com/v1/*", async ({ request }) => {
      if (stripe.down) return new Response("fault", { status: 500 });
      const { pathname: path, searchParams } = new URL(request.url);
      if (request.method === "GET")
        return stripeRead(stripe, path, searchParams);
      stripe.calls.push({
        method: request.method,
        key: (request.headers.get("authorization") ?? "").replace(
          /^Bearer /u,
          "",
        ),
        path,
        form: Object.fromEntries(new URLSearchParams(await request.text())),
        idempotencyKey: request.headers.get("idempotency-key"),
      });
      const present = stripe.objects.get(path);
      if (present !== undefined) {
        if (request.method === "DELETE") present.status = "canceled";
        else present.cancel_at_period_end = true;
        return HttpResponse.json(present);
      }
      switch (path) {
        case "/v1/customers": {
          const id = `cus_${crypto.randomUUID().replaceAll("-", "").slice(0, 14)}`;
          stripe.customers.push(id);
          return HttpResponse.json({ id, object: "customer" });
        }
        case "/v1/checkout/sessions":
          return HttpResponse.json({
            id: "cs_test_1",
            url: "https://checkout.stripe.test/session/1",
          });
        case "/v1/billing_portal/sessions":
          return HttpResponse.json({
            id: "bps_1",
            url: "https://billing.stripe.test/session/1",
          });
        case "/v1/billing/meter_events":
          return HttpResponse.json({ object: "billing.meter_event" });
        default:
          return new Response("unknown", { status: 404 });
      }
    }),
  );
  return stripe;
}

function stripeRead(
  stripe: FakeStripe,
  path: string,
  search: URLSearchParams,
): Response {
  if (path === "/v1/prices") {
    const price = stripe.prices.get(search.get("lookup_keys[]") ?? "");
    return HttpResponse.json({ data: price === undefined ? [] : [price] });
  }
  if (path === "/v1/billing_portal/configurations")
    return HttpResponse.json({
      data: [
        { id: "bpc_other", metadata: {} },
        { id: "bpc_pantry", metadata: { pantry_billing: "true" } },
      ],
    });
  const object = stripe.objects.get(path);
  return object === undefined
    ? new Response("unknown", { status: 404 })
    : HttpResponse.json(object);
}

/** One Stripe event with the signature of the billing webhook secret. */
export async function signedEvent(
  type: string,
  created: number,
  object: Readonly<Record<string, unknown>>,
): Promise<Readonly<{ body: string; timestamp: number; signature: string }>> {
  const body = JSON.stringify({
    id: `evt_${crypto.randomUUID().replaceAll("-", "")}`,
    type,
    created,
    data: { object },
  });
  const timestamp = Math.floor(Date.now() / 1_000);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(WEBHOOK_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${String(timestamp)}.${body}`),
  );
  return {
    body,
    timestamp,
    signature: `t=${String(timestamp)},v1=${bytesToHex(new Uint8Array(mac))}`,
  };
}

export function sendEvent(body: string, signature: string): Promise<Response> {
  return exports.default.fetch(`${PUBLIC_ORIGIN}/webhooks/stripe-billing`, {
    method: "POST",
    headers: { "stripe-signature": signature },
    body,
  });
}

/** Settings › Billing as this person sees it. */
export async function billing(
  organisationId: OrganisationId,
  session: IssuedControlSession,
): Promise<BillingView> {
  const response = await controlFetch(organisationId, session, "billing", null);
  const raw: unknown = await response.json();
  expect(response.status, JSON.stringify(raw)).toBe(200);
  if (!isRecord(raw)) throw new Error("Invalid billing answer");
  return parseBillingView(raw.value);
}
