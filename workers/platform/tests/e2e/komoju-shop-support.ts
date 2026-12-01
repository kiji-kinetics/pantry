// The café of the KOMOJU Orders journeys (Plan 98 Slice 3): the Slack
// fixture's organisation with Commerce's demo café, its own KOMOJU account
// for konbini and its card binding for cards. Buyers pay vouchers through
// Commerce's buyer API, and KOMOJU is the fake of `network.ts`.
import { env } from "cloudflare:workers";
import { expect } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import {
  CommerceStorefrontClient,
  type CommercePaymentV1,
} from "@kiji-kinetics/commerce-client";
import { paymentPolicyBindingId } from "@kiji-kinetics/commerce-contracts";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { googleConfig } from "@kiji-kinetics/control/worker/google-oidc-config";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { publishCafeMenu, required } from "./cafe-order-support";
import { completeCommerceApprovalFixture } from "./commerce-approval-fixture";
import { commerceClient } from "./commerce-support";
import { trustShopDeliveries } from "./commerce-journey-support";
import { FakeKomoju, network } from "./network";
import { organisationDatabase } from "./organisation-database";
import {
  MERCHANT,
  OWNER,
  installEffectAuthority,
  postControl,
  providerClient,
} from "./pi-sdk-effect-support";
import {
  ORGANISATION_ID,
  installSlackActorFixture,
  slackSimulator,
} from "./slack-journey-support";

const ENGINE = `http://commerce.test/v1/admin/merchants/${MERCHANT}`;
const OPERATOR_TOKEN = "Bearer commerce-e2e-token";
const KOMOJU_BINDING = "payment_binding_komoju";
const WEBHOOK_SECRET = "komoju_webhook_secret_e2e";

export type KomojuShop = Readonly<{
  komoju: FakeKomoju;
  owner: IssuedControlSession;
  operator: IssuedControlSession;
  viewer: IssuedControlSession;
}>;

/**
 * The café of the Slack fixture with its own KOMOJU account: cards go to the
 * café's test binding and konbini to KOMOJU. An operator and a viewer work
 * there too.
 */
export async function openKomojuShop(): Promise<KomojuShop> {
  const komoju = new FakeKomoju();
  const fixture = await installSlackActorFixture();
  network.use(slackSimulator().handler, komoju.handler());
  const owner = await installEffectAuthority(
    fixture.selectedIntegrationAccountId,
    "plugin",
  );
  const provisioned = await providerClient().provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: ORGANISATION_ID,
    merchantId: MERCHANT,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  if (!provisioned.ok) throw new Error(JSON.stringify(provisioned.error));
  await trustShopDeliveries(MERCHANT);
  await publishCafeMenu(MERCHANT);
  const linked = await engine("PUT", "payment-accounts/komoju", {
    paymentProviderBindingId: KOMOJU_BINDING,
    publishableKey: "pk_test_cafe_e2e",
    secretKey: "sk_test_cafe_e2e",
    webhookSecret: WEBHOOK_SECRET,
    methods: ["konbini"],
    offlinePaymentDays: 3,
  });
  expect(linked.status, JSON.stringify(linked.body)).toBe(200);
  await routeKonbiniToKomoju();
  const operator = await member("operator");
  const viewer = await member("viewer");
  return { komoju, owner, operator, viewer };
}

/** The storefront's checkout: cards as before, konbini to KOMOJU. */
async function routeKonbiniToKomoju(): Promise<void> {
  const active = await engine(
    "GET",
    `storefronts/${CAFE_STOREFRONT_ID}/checkout-profile-activation`,
  );
  const profile = record(record(active.body).profile);
  const configuration = record(profile.configuration);
  const card = paymentPolicyBindingId(
    configuration.paymentPolicy as Parameters<typeof paymentPolicyBindingId>[0],
    "card",
  );
  if (card === null) throw new Error("The café takes no card");
  const checkoutProfileId = "checkout_profile_komoju_e2e";
  const now = new Date().toISOString();
  const created = await engine("POST", "checkout-profiles", {
    schemaVersion: "commerce.create-checkout-profile-draft.v1",
    merchantId: MERCHANT,
    checkoutProfileId,
    name: "Card and konbini",
    configuration: {
      ...configuration,
      paymentPolicy: {
        kind: "method_routes",
        routes: [
          { method: "card", paymentProviderBindingId: card },
          { method: "konbini", paymentProviderBindingId: KOMOJU_BINDING },
        ],
      },
    },
    createdAt: now,
  });
  expect(created.status, JSON.stringify(created.body)).toBe(200);
  const published = await engine(
    "POST",
    `checkout-profiles/${checkoutProfileId}/publication`,
    {
      schemaVersion: "commerce.publish-checkout-profile.v1",
      merchantId: MERCHANT,
      checkoutProfileId,
      expectedRevision: 1,
      publishedAt: now,
      publishedBy: "staff_checkout_page",
    },
  );
  expect(published.status, JSON.stringify(published.body)).toBe(200);
  const activated = await engine(
    "PUT",
    `storefronts/${CAFE_STOREFRONT_ID}/checkout-profile-activation`,
    {
      schemaVersion: "commerce.activate-checkout-profile.v1",
      merchantId: MERCHANT,
      storefrontId: CAFE_STOREFRONT_ID,
      checkoutProfileId,
      checkoutProfileRevision: 1,
      activatedAt: now,
      activatedBy: "staff_checkout_page",
    },
  );
  expect(activated.status, JSON.stringify(activated.body)).toBe(200);
}

export type Voucher = Readonly<{
  buyer: CommerceStorefrontClient;
  token: string;
  checkoutId: string;
  paymentAttemptId: string;
  komojuPaymentId: string;
}>;

/** A buyer quotes a cookie for pickup in three days and gets a voucher. */
async function konbiniVoucher(
  komoju: FakeKomoju,
  name: string,
): Promise<Voucher> {
  const buyer = new CommerceStorefrontClient({
    baseUrl: "http://commerce.test",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
  const session = await required(
    buyer.createSession(MERCHANT, CAFE_STOREFRONT_ID, {
      schemaVersion: "commerce.create-buyer-session.v1",
      buyer: { kind: "guest" },
    }),
  );
  const cart = await required(
    buyer.createCart(MERCHANT, CAFE_STOREFRONT_ID, session.token, {
      schemaVersion: "commerce.create-buyer-cart.v1",
      idempotencyKey: `cart-${name}`,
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
    buyer.createPickupCheckout(MERCHANT, CAFE_STOREFRONT_ID, session.token, {
      schemaVersion: "commerce.create-buyer-pickup-checkout.v1",
      idempotencyKey: `checkout-${name}`,
      cartId: cart.cartId,
      cartRevision: cart.revision,
      buyer: {
        kind: "guest",
        contact: { kind: "email", email: `${name}@example.test` },
      },
      pickupAt: pickupInThreeDays(),
    }),
  );
  const started = await required(
    buyer.createPaymentSession(
      MERCHANT,
      CAFE_STOREFRONT_ID,
      checkout.checkoutId,
      session.token,
      {
        schemaVersion: "commerce.create-buyer-payment-session.v1",
        idempotencyKey: `payment-${name}`,
        checkoutRevision: checkout.revision,
        quoteDigest: checkout.quote.quoteDigest,
        returnUrl: "https://commerce.test/return",
        method: "konbini",
        payer: { konbiniStore: "lawson", email: `${name}@example.test` },
      },
    ),
  );
  if (started.state !== "ready")
    throw new Error(`No voucher: ${JSON.stringify(started)}`);
  return {
    buyer,
    token: session.token,
    checkoutId: checkout.checkoutId,
    paymentAttemptId: started.paymentAttemptId,
    komojuPaymentId: komoju.lastPayment().id,
  };
}

/** A paid konbini order: the buyer pays at the store, and KOMOJU says so. */
export async function payKonbini(
  komoju: FakeKomoju,
  name: string,
): Promise<Readonly<{ orderId: string }>> {
  const before = new Set(
    (await snapshot()).resources.orders.map((order) => order.id),
  );
  const voucher = await konbiniVoucher(komoju, name);
  komoju.capture(voucher.komojuPaymentId);
  expect(await notify(komoju, voucher.komojuPaymentId)).toEqual({
    received: true,
    state: "placed",
  });
  const order = (await snapshot()).resources.orders.find(
    (candidate) => !before.has(candidate.id),
  );
  if (order === undefined) throw new Error("The konbini order was not placed");
  return { orderId: order.id };
}

/**
 * The buyer changes the method of a voucher, KOMOJU finds no payment to
 * cancel, and the buyer pays the voucher later: the money has no order.
 */
export async function latePaidVoucher(
  komoju: FakeKomoju,
  name: string,
): Promise<Voucher> {
  const voucher = await konbiniVoucher(komoju, name);
  komoju.cancelFindsNothing = true;
  const cancelled = await required(
    voucher.buyer.cancelPayment(
      MERCHANT,
      CAFE_STOREFRONT_ID,
      voucher.checkoutId,
      voucher.token,
      {
        schemaVersion: "commerce.cancel-buyer-payment.v1",
        paymentAttemptId: voucher.paymentAttemptId,
      },
    ),
  );
  expect(cancelled.state).toBe("cancelled");
  komoju.capture(voucher.komojuPaymentId);
  expect(await notify(komoju, voucher.komojuPaymentId)).toEqual({
    received: true,
    state: "unplaced",
  });
  return voucher;
}

/** KOMOJU's signed webhook of a captured payment, to the café's binding. */
async function notify(komoju: FakeKomoju, paymentId: string): Promise<unknown> {
  const event = await komoju.webhook(
    "payment.captured",
    paymentId,
    WEBHOOK_SECRET,
  );
  const response = await env.COMMERCE.fetch(
    `http://commerce.test/v1/providers/komoju/webhooks/${MERCHANT}/${KOMOJU_BINDING}`,
    {
      method: "POST",
      headers: { "x-komoju-signature": event.signature },
      body: event.body,
    },
  );
  return response.json();
}

/** Noon in Japan three days from now: a pickup that a voucher can wait for. */
function pickupInThreeDays(): string {
  const day = new Date(Date.now() + 3 * 86_400_000);
  return `${day.toISOString().slice(0, 10)}T03:00:00.000Z`;
}

/** The owner's step-up approval of one waiting action. */
export async function approve(
  session: IssuedControlSession,
  nonce: string,
  name: string,
): Promise<void> {
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: ORGANISATION_ID,
    now: Date.now(),
  });
  const action = await organisation.getAction({
    organisationId: ORGANISATION_ID,
    nonce,
    now: Date.now(),
  });
  if (!action.ok) throw new Error(action.error.code);
  const config = googleConfig(env);
  if (config === null) throw new Error("Missing approval configuration");
  const grant = await completeCommerceApprovalFixture({
    db: env.DB,
    config,
    action: action.value.action,
    userId: OWNER,
    subject: "e2e-slack-actor",
    email: "e2e-slack-actor@example.invalid",
    stepUpId: `${name}-step-up`,
  });
  const approved = await postControl(
    session,
    `/${nonce}/approval`,
    {},
    `${name}-approve`,
    grant,
  );
  expect(approved.status, await approved.clone().text()).toBe(200);
}

export async function openCapture(paymentAttemptId: string) {
  const captures = await required(
    providerClient().listUnplacedCaptures(MERCHANT),
  );
  return captures.captures.find(
    (capture) => capture.paymentAttemptId === paymentAttemptId,
  );
}

export function snapshot() {
  return required(providerClient().readSnapshot(MERCHANT));
}

export async function paymentOf(orderId: string): Promise<CommercePaymentV1> {
  const payment = (await snapshot()).resources.payments.find(
    (candidate) => candidate.orderId === orderId,
  );
  if (payment === undefined) throw new Error("No payment");
  return payment;
}

/** A person of the café's organisation with one role, signed in. */
async function member(
  role: "operator" | "viewer",
): Promise<IssuedControlSession> {
  const person = await commerceClient(`review-${role}-${crypto.randomUUID()}`);
  const db = organisationDatabase(ORGANISATION_ID);
  const personId = `person_review_${role}`;
  await db.batch([
    db
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, ?, ?)",
      )
      .bind(ORGANISATION_ID, personId, role),
    db
      .prepare(
        "INSERT INTO service_role_grant (organisation_id, user_id, person_id, role, status, created_at, revoked_at) VALUES (?, ?, ?, ?, 'active', ?, NULL)",
      )
      .bind(
        ORGANISATION_ID,
        person.identity.userId,
        personId,
        role,
        Date.now(),
      ),
  ]);
  return person.session;
}

async function engine(
  method: string,
  path: string,
  body?: unknown,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await env.COMMERCE.fetch(`${ENGINE}/${path}`, {
    method,
    headers: {
      authorization: OPERATOR_TOKEN,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`Not a record: ${String(value)}`);
  return value;
}

export function actionNonce(value: unknown): string {
  if (!isRecord(value) || !isRecord(value.action))
    throw new Error("No action in the proposal");
  const nonce = value.action.nonce;
  const text = isRecord(nonce) ? nonce.value : nonce;
  if (typeof text !== "string") throw new Error("No action nonce");
  return text;
}
