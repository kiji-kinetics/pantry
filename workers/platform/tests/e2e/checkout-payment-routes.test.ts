// Plan 98 Slice 3, item 3: the Checkout page sends each payment method to
// its own payment account. An admin routes a card to the shop's Stripe
// account and konbini to its KOMOJU account, publishes and activates the
// profile, and the buyer's checkout then offers the two methods. A route to
// an account that does not take its method is refused with words that name
// the method and the account; a new draft of the old one-account kind is
// refused; an operator cannot publish; a viewer reads the routes. Stripe is a
// fake that only answers; no call goes to KOMOJU.
import { env, exports } from "cloudflare:workers";
import { HttpResponse, http } from "msw";
import { expect, it } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import {
  CommerceAdminClient,
  CommerceStorefrontClient,
} from "@kiji-kinetics/commerce-client";
import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import { publishCafeMenu, required } from "./cafe-order-support";
import {
  commerceClient,
  commerceWorkspace,
  connectCommerceFixture,
} from "./commerce-support";
import {
  configurationHeaders,
  memberStatements,
} from "./commerce-journey-support";
import { network } from "./network";
import { organisationDatabase } from "./organisation-database";

const ORIGIN = "https://localhost";
const STRIPE_BINDING = "payment_binding_primary_online";
const KOMOJU_BINDING = "payment_binding_komoju";
const STRIPE_ACCOUNT = "acct_routescafe01";

it(
  "routes a card to Stripe and konbini to KOMOJU, refuses a route that the account does not take, and the buyer's checkout offers the two methods",
  { timeout: 180_000 },
  async (): Promise<void> => {
    network.use(
      http.get(`https://api.stripe.com/v1/accounts/${STRIPE_ACCOUNT}`, () =>
        HttpResponse.json({
          object: "account",
          id: STRIPE_ACCOUNT,
          country: "JP",
          default_currency: "jpy",
          charges_enabled: true,
          details_submitted: true,
          capabilities: { card_payments: "active" },
          business_profile: { name: "Routes café" },
        }),
      ),
    );
    const owner = await commerceClient(`routes-owner-${crypto.randomUUID()}`);
    const admin = await commerceClient(`routes-admin-${crypto.randomUUID()}`);
    const operator = await commerceClient(
      `routes-operator-${crypto.randomUUID()}`,
    );
    const viewer = await commerceClient(`routes-viewer-${crypto.randomUUID()}`);
    const organisationId = await commerceWorkspace(owner, "Routes café");
    await ensureCreatedOrganisationActor({
      env,
      organisationId,
      now: Date.now(),
    });
    const merchantId = `merchant_routes_${crypto.randomUUID().replaceAll("-", "")}`;
    await connectCommerceFixture(
      organisationId,
      owner.identity.userId,
      merchantId,
    );
    await organisationDatabase(organisationId).batch([
      ...memberStatements(organisationId, admin.identity.userId, "admin"),
      ...memberStatements(organisationId, operator.identity.userId, "operator"),
      ...memberStatements(organisationId, viewer.identity.userId, "viewer"),
    ]);
    const engine = new CommerceAdminClient({
      baseUrl: "http://commerce.test",
      serviceToken: "commerce-e2e-token",
      fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
    });
    await required(
      engine.provisionDemo({
        schemaVersion: "commerce.provision-demo.v2",
        externalReference: organisationId,
        merchantId,
        profile: "cafe_patisserie",
        createdAt: new Date().toISOString(),
      }),
    );
    await publishCafeMenu(merchantId);
    // The shop's Stripe account takes cards; its KOMOJU account takes
    // konbini, bank transfer and PayPay.
    const stripe = await required(
      engine.linkStripeAccount(merchantId, {
        paymentProviderBindingId: STRIPE_BINDING,
        accountId: STRIPE_ACCOUNT,
      }),
    );
    expect(stripe.state).toBe("active");
    const komoju = await mutate(
      admin.session,
      `/v1/control/organisations/${organisationId}/commerce/payment-accounts/komoju`,
      "PUT",
      {
        publishableKey: "pk_test_routes_cafe",
        secretKey: "sk_test_routes_cafe",
        webhookSecret: "whsec_routes_cafe",
        methods: ["konbini", "bank_transfer", "paypay"],
        offlinePaymentDays: 3,
      },
    );
    expect(komoju.status, JSON.stringify(komoju.body)).toBe(200);

    // 1. A viewer reads the profiles and the bindings that a route can name,
    //    with the methods of each.
    const read = await profiles(organisationId, viewer.session);
    expect(read.status).toBe(200);
    const bindings = list(record(read.body).paymentBindings);
    expect(bindings).toEqual(
      expect.arrayContaining([
        {
          paymentProviderBindingId: STRIPE_BINDING,
          provider: "stripe",
          active: true,
          methods: ["card"],
          environment: "development",
        },
        {
          paymentProviderBindingId: KOMOJU_BINDING,
          provider: "komoju",
          active: true,
          methods: ["konbini", "bank_transfer", "paypay"],
          environment: "development",
        },
      ]),
    );
    expect(JSON.stringify(read.body)).not.toContain("sk_test_routes_cafe");
    const live = activeProfile(read.body, CAFE_STOREFRONT_ID);
    const base = record(live.configuration);

    // 2. A new draft of the old one-account kind is refused.
    const oldKind = await mutate(
      admin.session,
      `/v1/control/organisations/${organisationId}/commerce/checkout-profiles`,
      "POST",
      {
        checkoutProfileId: "checkout_routes_old_kind",
        name: "Old kind",
        configuration: {
          ...base,
          paymentPolicy: {
            kind: "external_provider",
            paymentProviderBindingId: STRIPE_BINDING,
          },
        },
      },
    );
    expect(oldKind.status).toBe(422);

    // 3. A draft that sends konbini to Stripe saves, and its publication is
    //    refused with words that name the method and the account.
    const created = await mutate(
      admin.session,
      `/v1/control/organisations/${organisationId}/commerce/checkout-profiles`,
      "POST",
      {
        checkoutProfileId: "checkout_routes_cafe",
        name: "Card and konbini",
        configuration: {
          ...base,
          paymentPolicy: {
            kind: "method_routes",
            routes: [
              { method: "card", paymentProviderBindingId: STRIPE_BINDING },
              { method: "konbini", paymentProviderBindingId: STRIPE_BINDING },
            ],
          },
        },
      },
    );
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const wrongPublish = await mutate(
      admin.session,
      `/v1/control/organisations/${organisationId}/commerce/checkout-profiles/checkout_routes_cafe/publication`,
      "POST",
      { expectedRevision: 1 },
    );
    expect(wrongPublish.status).toBe(409);
    expect(wrongPublish.body).toEqual({
      ok: false,
      error: "checkout_payment_route_invalid",
      detail: `Konbini goes to ${STRIPE_BINDING}, but that payment account does not take Konbini.`,
    });

    // 4. The admin routes konbini to KOMOJU. An operator cannot publish it.
    const replaced = await mutate(
      admin.session,
      `/v1/control/organisations/${organisationId}/commerce/checkout-profiles/checkout_routes_cafe/draft`,
      "PUT",
      {
        expectedRevision: 1,
        name: "Card and konbini",
        configuration: {
          ...base,
          paymentPolicy: {
            kind: "method_routes",
            routes: [
              { method: "card", paymentProviderBindingId: STRIPE_BINDING },
              { method: "konbini", paymentProviderBindingId: KOMOJU_BINDING },
            ],
          },
        },
      },
    );
    expect(replaced.status, JSON.stringify(replaced.body)).toBe(200);
    const operatorPublish = await mutate(
      operator.session,
      `/v1/control/organisations/${organisationId}/commerce/checkout-profiles/checkout_routes_cafe/publication`,
      "POST",
      { expectedRevision: 2 },
    );
    expect(operatorPublish.status).toBe(404);
    expect(operatorPublish.body).toMatchObject({
      error: "organisation_role_insufficient",
    });

    // 5. The admin publishes and activates it on the café's storefront.
    const published = await mutate(
      admin.session,
      `/v1/control/organisations/${organisationId}/commerce/checkout-profiles/checkout_routes_cafe/publication`,
      "POST",
      { expectedRevision: 2 },
    );
    expect(published.status, JSON.stringify(published.body)).toBe(200);
    const activated = await mutate(
      admin.session,
      `/v1/control/organisations/${organisationId}/commerce/storefronts/${CAFE_STOREFRONT_ID}/checkout-profile-activation`,
      "PUT",
      { checkoutProfileId: "checkout_routes_cafe", checkoutProfileRevision: 2 },
    );
    expect(activated.status, JSON.stringify(activated.body)).toBe(200);
    const after = activeProfile(
      (await profiles(organisationId, viewer.session)).body,
      CAFE_STOREFRONT_ID,
    );
    expect(record(after).checkoutProfileId).toBe("checkout_routes_cafe");

    // 6. A buyer's checkout for a pickup in three days offers a card and
    //    konbini: a voucher can be due before that pickup.
    const offered = await buyerMethods(merchantId);
    expect(offered).toEqual(["card", "konbini"]);

    await writeArtifact({
      bindings: bindings.map((binding) => ({
        binding: record(binding).paymentProviderBindingId,
        methods: record(binding).methods,
        active: record(binding).active,
      })),
      oldKindDraft: oldKind.status,
      wrongRoute: wrongPublish.body,
      operatorPublish: operatorPublish.status,
      published: published.status,
      activated: {
        storefront: CAFE_STOREFRONT_ID,
        profile: "checkout_routes_cafe",
        revision: 2,
      },
      buyerMethods: offered,
    });
  },
);

/** The methods that a guest buyer's new pickup checkout offers. */
async function buyerMethods(merchantId: string): Promise<unknown> {
  const buyer = new CommerceStorefrontClient({
    baseUrl: "http://commerce.test",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
  const session = await required(
    buyer.createSession(merchantId, CAFE_STOREFRONT_ID, {
      schemaVersion: "commerce.create-buyer-session.v1",
      buyer: { kind: "guest" },
    }),
  );
  const cart = await required(
    buyer.createCart(merchantId, CAFE_STOREFRONT_ID, session.token, {
      schemaVersion: "commerce.create-buyer-cart.v1",
      idempotencyKey: "cart-routes",
      lines: [
        {
          kind: "menu",
          menuId: "menu_cafe_main",
          menuEntryId: "item_cookie",
          modifierOptionIds: [],
          quantity: 1,
        },
      ],
    }),
  );
  const checkout = await required(
    buyer.createPickupCheckout(merchantId, CAFE_STOREFRONT_ID, session.token, {
      schemaVersion: "commerce.create-buyer-pickup-checkout.v1",
      idempotencyKey: "checkout-routes",
      cartId: cart.cartId,
      cartRevision: cart.revision,
      buyer: {
        kind: "guest",
        contact: { kind: "email", email: "routes-buyer@example.test" },
      },
      pickupAt: inThreeDays(),
    }),
  );
  const recovered = await required(
    buyer.readCheckout(
      merchantId,
      CAFE_STOREFRONT_ID,
      checkout.checkoutId,
      session.token,
    ),
  );
  return recovered.paymentMethods;
}

/** Eleven in the morning in Japan, three days from now. */
function inThreeDays(): string {
  const day = new Date(Date.now() + 3 * 86_400_000);
  day.setUTCHours(2, 0, 0, 0);
  return day.toISOString();
}

async function profiles(
  organisationId: string,
  session: IssuedControlSession,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await exports.default.fetch(
    `${ORIGIN}/v1/control/organisations/${organisationId}/commerce/checkout-profiles`,
    {
      headers: {
        cookie: `pantry_session=${session.token}; pantry_csrf=${session.csrfToken}`,
        origin: ORIGIN,
      },
    },
  );
  return { status: response.status, body: await response.json() };
}

async function mutate(
  session: IssuedControlSession,
  path: string,
  method: "POST" | "PUT",
  body: unknown,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await exports.default.fetch(`${ORIGIN}${path}`, {
    method,
    headers: configurationHeaders(session, crypto.randomUUID()),
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

/** The profile that a storefront's activation names, from the list read. */
function activeProfile(
  body: unknown,
  storefrontId: string,
): Record<string, unknown> {
  const activation = list(record(body).activations)
    .map(record)
    .find((candidate) => candidate.storefrontId === storefrontId);
  if (activation === undefined) throw new Error("No active profile");
  const summary = list(record(body).profiles)
    .map(record)
    .find(
      (candidate) =>
        record(candidate.profile).checkoutProfileId ===
          activation.checkoutProfileId &&
        record(candidate.profile).revision ===
          activation.checkoutProfileRevision,
    );
  if (summary === undefined) throw new Error("No active profile summary");
  return record(summary.profile);
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("Not a list");
  return value;
}

function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`Not a record: ${String(value)}`);
  return value;
}

async function writeArtifact(evidence: unknown): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/plan-98/checkout-payment-routes.json",
    { method: "PUT", body: JSON.stringify(evidence, null, 2) },
  );
  expect(written.status).toBe(200);
}
