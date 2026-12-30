import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import type { CheckoutProfileConfiguration } from "@kiji-kinetics/commerce-contracts";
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
import { operate } from "./operation-support";
import { organisationDatabase } from "./organisation-database";

const ORIGIN = "https://localhost";
const KOMOJU_BINDING = "payment_binding_komoju";

it(
  "routes a card and konbini to KOMOJU, refuses a route that the account does not take, and the buyer's checkout offers the two methods",
  { timeout: 180_000 },
  async (): Promise<void> => {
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
    const komoju = await mutate(
      admin.session,
      `/v1/control/organisations/${organisationId}/commerce/payment-accounts/komoju`,
      "PUT",
      {
        publishableKey: "pk_test_routes_cafe",
        secretKey: "sk_test_routes_cafe",
        webhookSecret: "whsec_routes_cafe",
        methods: ["card", "konbini", "paypay"],
        offlinePaymentDays: 3,
      },
    );
    expect(komoju.status, JSON.stringify(komoju.body)).toBe(200);

    const read = await profiles(organisationId, viewer.session);
    expect(read.status).toBe(200);
    const bindings = list(record(read.body).paymentBindings);
    expect(bindings).toEqual(
      expect.arrayContaining([
        {
          paymentProviderBindingId: KOMOJU_BINDING,
          provider: "komoju",
          active: true,
          methods: ["card", "konbini", "paypay"],
          environment: "development",
        },
      ]),
    );
    expect(JSON.stringify(read.body)).not.toContain("sk_test_routes_cafe");
    const live = activeProfile(read.body, CAFE_STOREFRONT_ID);
    const base = record(live.configuration);

    const change = (
      person: Readonly<{ session: IssuedControlSession }>,
      operation: string,
      input: unknown,
    ) =>
      operate(
        { organisationId },
        person,
        `checkout_profile.${operation}`,
        input,
      );
    const edit = (changes: readonly unknown[]) =>
      change(admin, "edit", {
        checkoutProfileId: "checkout_routes_cafe",
        expectedRevision: null,
        changes,
      });

    const created = await change(admin, "create", {
      checkoutProfileId: "checkout_routes_cafe",
      name: "Card and konbini",
      sourceCheckoutProfileId: live.checkoutProfileId,
      design: null,
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    expect(created.body).toMatchObject({
      outcome: {
        checkoutProfileId: "checkout_routes_cafe",
        revision: 1,
        created: true,
      },
    });
    const oldKind = await edit([
      {
        field: "configuration",
        name: "Old kind",
        configuration: {
          ...base,
          paymentPolicy: {
            kind: "external_provider",
            paymentProviderBindingId: KOMOJU_BINDING,
          },
        },
      },
    ]);
    expect(oldKind.status).toBe(422);

    const wrongRoute = await edit([
      {
        field: "payment_routes",
        routes: [
          { method: "card", paymentProviderBindingId: KOMOJU_BINDING },
          { method: "bank_transfer", paymentProviderBindingId: KOMOJU_BINDING },
        ],
      },
    ]);
    const wrongDetail = `Bank transfer goes to ${KOMOJU_BINDING}, but that payment account does not take Bank transfer.`;
    expect(wrongRoute.status).toBe(409);
    expect(wrongRoute.body).toMatchObject({
      error: "checkout_payment_route_invalid",
      detail: { reason: wrongDetail },
    });
    // A draft from before this rule can hold such a route. It stays a draft.
    await required(
      engine.createCheckoutProfileDraft({
        schemaVersion: "commerce.create-checkout-profile-draft.v1",
        merchantId,
        checkoutProfileId: "checkout_routes_wrong",
        name: "Wrong route",
        configuration: {
          ...(base as CheckoutProfileConfiguration),
          paymentPolicy: {
            kind: "method_routes",
            routes: [
              { method: "card", paymentProviderBindingId: KOMOJU_BINDING },
              {
                method: "bank_transfer",
                paymentProviderBindingId: KOMOJU_BINDING,
              },
            ],
          },
        },
        createdAt: new Date().toISOString(),
      }),
    );
    const wrongPublish = await change(admin, "publish", {
      checkoutProfileId: "checkout_routes_wrong",
      expectedRevision: 1,
    });
    expect(wrongPublish.status).toBe(409);
    expect(wrongPublish.body).toMatchObject({
      error: "checkout_payment_route_invalid",
      detail: { reason: wrongDetail },
    });

    const replaced = await edit([
      {
        field: "payment_routes",
        routes: [
          { method: "card", paymentProviderBindingId: KOMOJU_BINDING },
          { method: "konbini", paymentProviderBindingId: KOMOJU_BINDING },
        ],
      },
    ]);
    expect(replaced.status, JSON.stringify(replaced.body)).toBe(200);
    expect(replaced.body).toMatchObject({
      outcome: { revision: 2, replacedRevision: 1, changed: true },
    });
    const publication = {
      checkoutProfileId: "checkout_routes_cafe",
      expectedRevision: 2,
    };
    const operatorPublish = await change(operator, "publish", publication);
    expect(operatorPublish.status).toBe(404);
    expect(operatorPublish.body).toMatchObject({
      error: "organisation_role_insufficient",
    });

    const published = await change(admin, "publish", publication);
    expect(published.status, JSON.stringify(published.body)).toBe(200);
    const lateEdit = await edit([{ field: "name", value: "Too late" }]);
    expect(lateEdit.body).toMatchObject({
      error: "checkout_profile_not_draft",
    });
    const activated = await change(admin, "activate", {
      storefrontId: CAFE_STOREFRONT_ID,
      checkoutProfileId: "checkout_routes_cafe",
      checkoutProfileRevision: 2,
    });
    expect(activated.status, JSON.stringify(activated.body)).toBe(200);
    expect(activated.body).toMatchObject({
      outcome: {
        replacedCheckoutProfileId: live.checkoutProfileId,
        changed: true,
      },
    });
    const after = activeProfile(
      (await profiles(organisationId, viewer.session)).body,
      CAFE_STOREFRONT_ID,
    );
    expect(record(after).checkoutProfileId).toBe("checkout_routes_cafe");

    const offered = await buyerMethods(merchantId);
    expect(offered).toEqual(["card", "konbini"]);

    await writeArtifact({
      bindings: bindings.map((binding) => ({
        binding: record(binding).paymentProviderBindingId,
        methods: record(binding).methods,
        active: record(binding).active,
      })),
      oldKindDraft: oldKind.status,
      wrongRoute: wrongRoute.body,
      wrongPublish: wrongPublish.body,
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
