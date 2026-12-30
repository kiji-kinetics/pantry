#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { STRIPE_API_VERSION } from "../../areas/billing/contract/server/stripe-account.ts";
import {
  PAID_PLANS,
  PLAN_KEY,
  PORTAL_CONFIGURATION_KEY,
  planPriceKey,
} from "../../areas/billing/server/prices/products.ts";

const { values: options } = parseArgs({
  options: {
    origin: { type: "string" },
    "secret-file": { type: "string" },
    apply: { type: "boolean", default: false },
  },
});
const key = process.env.PANTRY_STRIPE_BILLING_SECRET_KEY ?? "";
if (!/^(sk|rk)_(test|live)_/u.test(key))
  throw new Error("Set PANTRY_STRIPE_BILLING_SECRET_KEY.");
if (!options.origin?.startsWith("https://"))
  throw new Error("Give --origin with https://.");
const webhookUrl = new URL("/webhooks/stripe-billing", options.origin).href;

const WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
  "charge.refunded",
  "charge.dispute.created",
];

console.log(
  `Stripe ${key.includes("_live_") ? "LIVE" : "test"} mode, ${options.apply ? "apply" : "read only"}`,
);
const products = [];
for (const [plan, { price }] of Object.entries(PAID_PLANS))
  for (const [currency, amount] of Object.entries(price))
    products.push(await ensurePlanPrice(plan, currency, amount));
await ensurePortal(products);
await ensureWebhook();

async function ensurePlanPrice(plan, currency, amount) {
  const id = planPriceKey(plan, currency);
  const name = `Kiji Pantry ${plan[0].toUpperCase()}${plan.slice(1)}`;
  if ((await read(`/v1/products/${id}`)) === null)
    await change(`product ${id}`, "/v1/products", { id, name });
  const found = await read(
    `/v1/prices?active=true&lookup_keys[]=${encodeURIComponent(id)}`,
  );
  const present = found.data[0];
  if (present?.unit_amount === amount) return { id, price: present.id };
  const made = await change(
    `price ${id} of ${amount} ${currency} each month`,
    "/v1/prices",
    {
      product: id,
      currency: currency.toLowerCase(),
      unit_amount: String(amount),
      "recurring[interval]": "month",
      tax_behavior: "exclusive",
      lookup_key: id,
      transfer_lookup_key: "true",
      [`metadata[${PLAN_KEY}]`]: plan,
    },
  );
  return { id, price: made?.id ?? "(new)" };
}

async function ensurePortal(plans) {
  const configurations = await read(
    "/v1/billing_portal/configurations?active=true&limit=100",
  );
  const present = configurations.data.find(
    ({ metadata }) => metadata?.[PORTAL_CONFIGURATION_KEY] === "true",
  );
  await change(
    `Customer Portal (${present === undefined ? "new" : "same settings again"})`,
    `/v1/billing_portal/configurations${present === undefined ? "" : `/${present.id}`}`,
    {
      [`metadata[${PORTAL_CONFIGURATION_KEY}]`]: "true",
      "features[customer_update][enabled]": "true",
      "features[customer_update][allowed_updates][0]": "email",
      "features[customer_update][allowed_updates][1]": "address",
      "features[customer_update][allowed_updates][2]": "tax_id",
      "features[invoice_history][enabled]": "true",
      "features[payment_method_update][enabled]": "true",
      "features[subscription_cancel][enabled]": "true",
      "features[subscription_cancel][mode]": "at_period_end",
      "features[subscription_update][enabled]": "true",
      "features[subscription_update][default_allowed_updates][0]": "price",
      "features[subscription_update][proration_behavior]": "always_invoice",
      "features[subscription_update][schedule_at_period_end][conditions][0][type]":
        "decreasing_item_amount",
      ...Object.fromEntries(
        plans.flatMap(({ id, price }, at) => {
          const field = `features[subscription_update][products][${at}]`;
          return [
            [`${field}[product]`, id],
            [`${field}[prices][0]`, price],
          ];
        }),
      ),
    },
  );
}

async function ensureWebhook() {
  const events = Object.fromEntries(
    WEBHOOK_EVENTS.map((event, at) => [`enabled_events[${at}]`, event]),
  );
  const endpoints = await read("/v1/webhook_endpoints?limit=100");
  const present = endpoints.data.find(({ url }) => url === webhookUrl);
  if (present !== undefined) {
    if (present.api_version !== STRIPE_API_VERSION)
      console.log(
        `! The webhook has the API version ${present.api_version}, not ${STRIPE_API_VERSION}.`,
      );
    if (WEBHOOK_EVENTS.some((event) => !present.enabled_events.includes(event)))
      await change(
        `events of the webhook ${webhookUrl}`,
        `/v1/webhook_endpoints/${present.id}`,
        events,
      );
    return;
  }
  const file = options["secret-file"];
  if (options.apply && file === undefined)
    throw new Error("Give --secret-file for the secret of the new webhook.");
  const made = await change(`webhook ${webhookUrl}`, "/v1/webhook_endpoints", {
    url: webhookUrl,
    api_version: STRIPE_API_VERSION,
    ...events,
  });
  if (made === null) return;
  writeFileSync(file, made.secret, { mode: 0o600, flag: "wx" });
  console.log(`  The signing secret is in ${file}`);
}

async function read(path) {
  const response = await stripe(path, {});
  if (response.status === 404) return null;
  return body(path, response);
}

async function change(what, path, form) {
  console.log(`${options.apply ? "+" : "would make:"} ${what}`);
  if (!options.apply) return null;
  return body(
    path,
    await stripe(path, { method: "POST", body: new URLSearchParams(form) }),
  );
}

function stripe(path, init) {
  return fetch(new URL(path, "https://api.stripe.com"), {
    ...init,
    headers: {
      authorization: `Bearer ${key}`,
      "stripe-version": STRIPE_API_VERSION,
    },
  });
}

async function body(path, response) {
  const value = await response.json();
  if (!response.ok)
    throw new Error(
      `Stripe refused ${path.split("?")[0]}: ${value.error?.message ?? response.status}`,
    );
  return value;
}
