// What the KOMOJU journeys share (Plan 98): a café with tea that connects its
// own KOMOJU account, buyers who start a payment with a method, staff reads,
// and KOMOJU's webhook through the Worker's own route.
import type {
  CommerceBuyerPayerV1,
  CommerceBuyerPaymentSessionV1,
  CommerceOrderV1,
  CommercePaymentV1,
  RecordCommerceProviderRefundV1,
  RefundCommerceOrderV1,
} from "@kiji-kinetics/commerce-client";
import type {
  CheckoutProfile,
  CommercePaymentMethodV1,
} from "@kiji-kinetics/commerce-contracts";

import { komojuWebhook } from "../src/worker.ts";
import { FakeKomoju } from "./fake-komoju.ts";
import {
  BASE_URL,
  Buyer,
  NOW,
  SERVICE_TOKEN,
  STOREFRONT,
  StaffDesk,
  catalogLine,
  jpy,
  merchantId,
  required,
  startBackend,
  type Quoted,
} from "./journey-support.ts";

export const PUBLISHABLE_KEY = "pk_test_cafe_komoju";
export const SECRET_KEY = "sk_test_cafe_komoju";
export const WEBHOOK_SECRET = "komoju_webhook_secret_cafe";
export const BINDING = "payment_binding_primary_online";
const TIN = "position_tea_tin_cafe";
export const SENCHA = catalogLine("variant_tea_small_sencha");
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

type Backend = Awaited<ReturnType<typeof startBackend>>;

export type KomojuCafe = Readonly<{
  backend: Backend;
  komoju: FakeKomoju;
  /** The binding of the café's KOMOJU account. */
  komojuBinding: string;
  /** Moves the journey's clock forward. */
  advance: (ms: number) => void;
  now: () => string;
}>;

export type CafeCalls = Readonly<{
  backend: Pick<Backend, "admin" | "buyer" | "fetch">;
  now: () => string;
}>;

/**
 * A café whose storefront takes KOMOJU with these methods. Staff route each
 * method to the KOMOJU binding on the Checkout page. With `testCard`, KOMOJU
 * has its own binding, the test gateway keeps `payment_binding_primary_online`
 * for cards, and staff route nothing: the journey routes the methods.
 */
export async function startKomojuCafe(
  methods: readonly CommercePaymentMethodV1[],
  offlinePaymentDays = 3,
  options: Readonly<{ testCard?: true }> = {},
): Promise<KomojuCafe> {
  let clock = Date.parse(NOW);
  const now = () => new Date(clock).toISOString();
  const komoju = new FakeKomoju(now);
  const backend = await startBackend({
    now,
    komoju: {
      fetch: komoju.fetch,
      ...(options.testCard === undefined ? {} : { testCard: true }),
    },
  });
  await new StaffDesk(backend.admin, "komoju").createTea();
  const binding = options.testCard === undefined ? BINDING : KOMOJU_BINDING;
  const linked = await admin(backend, "PUT", "payment-accounts/komoju", {
    paymentProviderBindingId: binding,
    publishableKey: PUBLISHABLE_KEY,
    secretKey: SECRET_KEY,
    webhookSecret: WEBHOOK_SECRET,
    methods,
    offlinePaymentDays,
  });
  if (linked.status !== 200)
    throw new Error(`KOMOJU link failed: ${JSON.stringify(linked.body)}`);
  const cafe: KomojuCafe = {
    backend,
    komoju,
    komojuBinding: binding,
    advance: (ms) => {
      clock += ms;
    },
    now,
  };
  if (options.testCard === undefined) {
    const routed = await routeMethods(
      cafe,
      "komoju",
      methods.map((method) => ({ method, paymentProviderBindingId: BINDING })),
    );
    if (routed.activated?.status !== 200)
      throw new Error(`KOMOJU routes failed: ${JSON.stringify(routed)}`);
  }
  return cafe;
}

/** KOMOJU's binding when the test gateway keeps the template's binding. */
export const KOMOJU_BINDING = "payment_binding_komoju";

type Answer = Readonly<{ status: number; body: unknown }>;

/**
 * Staff route each method to a binding on the Checkout page: a new profile
 * from the active one, published, then active on the storefront when the
 * publication passes.
 */
export function routeMethods(
  cafe: CafeCalls,
  name: string,
  routes: readonly Readonly<{
    method: CommercePaymentMethodV1;
    paymentProviderBindingId: string;
  }>[],
  storefrontId: string = STOREFRONT,
): Promise<Readonly<{ published: Answer; activated: Answer | undefined }>> {
  return publishPaymentPolicy(
    cafe,
    name,
    {
      kind: "method_routes",
      routes: [...routes],
    },
    storefrontId,
  );
}

/** A new profile from the active one with this payment policy. */
export function publishPaymentPolicy(
  cafe: CafeCalls,
  name: string,
  paymentPolicy: CheckoutProfile["configuration"]["paymentPolicy"],
  storefrontId: string = STOREFRONT,
): Promise<Readonly<{ published: Answer; activated: Answer | undefined }>> {
  return publishProfile(cafe, name, { paymentPolicy }, storefrontId);
}

/**
 * A new profile from the active one with this change, published, then active
 * on the storefront when the publication passes.
 */
export async function publishProfile(
  cafe: CafeCalls,
  name: string,
  change: Partial<CheckoutProfile["configuration"]>,
  storefrontId: string = STOREFRONT,
): Promise<Readonly<{ published: Answer; activated: Answer | undefined }>> {
  const { backend } = cafe;
  const active = await admin(
    backend,
    "GET",
    `storefronts/${storefrontId}/checkout-profile-activation`,
  );
  const profile = (active.body as { profile: CheckoutProfile }).profile;
  const checkoutProfileId = `checkout_profile_${name}`;
  const created = await admin(backend, "POST", "checkout-profiles", {
    schemaVersion: "commerce.create-checkout-profile-draft.v1",
    merchantId,
    checkoutProfileId,
    name,
    configuration: { ...profile.configuration, ...change },
    createdAt: cafe.now(),
  });
  if (created.status !== 200)
    throw new Error(`Profile draft failed: ${JSON.stringify(created.body)}`);
  const published = await admin(
    backend,
    "POST",
    `checkout-profiles/${checkoutProfileId}/publication`,
    {
      schemaVersion: "commerce.publish-checkout-profile.v1",
      merchantId,
      checkoutProfileId,
      expectedRevision: 1,
      publishedAt: cafe.now(),
      publishedBy: "staff_checkout_page",
    },
  );
  if (published.status !== 200) return { published, activated: undefined };
  const activated = await admin(
    backend,
    "PUT",
    `storefronts/${storefrontId}/checkout-profile-activation`,
    {
      schemaVersion: "commerce.activate-checkout-profile.v1",
      merchantId,
      storefrontId,
      checkoutProfileId,
      checkoutProfileRevision: 1,
      activatedAt: cafe.now(),
      activatedBy: "staff_checkout_page",
    },
  );
  return { published, activated };
}

/** The journey's time `ms` from now. */
export function later(cafe: Pick<KomojuCafe, "now">, ms: number): string {
  return new Date(Date.parse(cafe.now()) + ms).toISOString();
}

/** A buyer's pickup checkout of sencha tins, ready at `pickupAt` if given. */
export async function quoteTins(
  cafe: KomojuCafe,
  name: string,
  quantity: number,
  pickupAt?: string,
): Promise<Readonly<{ buyer: Buyer; checkout: Quoted }>> {
  const buyer = await Buyer.start(cafe.backend.buyer, name);
  if (pickupAt !== undefined) buyer.pickupAt = pickupAt;
  const checkout = await buyer.quote([{ ...SENCHA, quantity }]);
  return { buyer, checkout };
}

/** The buyer ends a payment that is not paid, to pay another way. */
export function cancelPayment(
  cafe: KomojuCafe,
  buyer: Buyer,
  checkout: Quoted,
  paymentAttemptId: string,
) {
  return cafe.backend.buyer.cancelPayment(
    merchantId,
    STOREFRONT,
    checkout.checkoutId,
    buyer.token,
    { schemaVersion: "commerce.cancel-buyer-payment.v1", paymentAttemptId },
  );
}

export function startPayment(
  cafe: KomojuCafe,
  buyer: Buyer,
  checkout: Quoted,
  idempotencyKey: string,
  method?: CommercePaymentMethodV1,
  payer?: CommerceBuyerPayerV1,
) {
  return cafe.backend.buyer.createPaymentSession(
    merchantId,
    STOREFRONT,
    checkout.checkoutId,
    buyer.token,
    {
      schemaVersion: "commerce.create-buyer-payment-session.v1",
      idempotencyKey,
      checkoutRevision: checkout.revision,
      quoteDigest: checkout.quote.quoteDigest,
      returnUrl: `${BASE_URL}/store/cafe`,
      ...(method === undefined ? {} : { method }),
      ...(payer === undefined ? {} : { payer }),
    },
  );
}

/** The ready session of a payment start, or an error. */
export async function readySession(
  pending: ReturnType<typeof startPayment>,
): Promise<Extract<CommerceBuyerPaymentSessionV1, { state: "ready" }>> {
  const session = await required(pending);
  if (session.state !== "ready")
    throw new Error(`Payment session is ${session.state}`);
  return session;
}

export function reconcile(
  cafe: KomojuCafe,
  buyer: Buyer,
  checkout: Quoted,
  idempotencyKey: string,
) {
  return required(
    cafe.backend.buyer.reconcilePayment(
      merchantId,
      STOREFRONT,
      checkout.checkoutId,
      buyer.token,
      {
        schemaVersion: "commerce.reconcile-buyer-payment.v1",
        idempotencyKey,
        checkoutRevision: checkout.revision,
        quoteDigest: checkout.quote.quoteDigest,
        confirmation: { kind: "provider_ui_completed" },
      },
    ),
  );
}

/** KOMOJU posts a webhook to the Worker's route for the café's binding. */
export async function notify(
  cafe: KomojuCafe,
  event: Readonly<{ body: string; signature: string }>,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await komojuWebhook(
    new Request(
      `${BASE_URL}/v1/providers/komoju/webhooks/${merchantId}/${cafe.komojuBinding}`,
      {
        method: "POST",
        headers: { "x-komoju-signature": event.signature },
        body: event.body,
      },
    ),
    {
      COMMERCE_SERVICE_TOKEN: SERVICE_TOKEN,
      COMMERCE_MERCHANT: {
        getByName: () => ({
          fetch: (request: Request) => cafe.backend.fetch(request),
        }),
      } as never,
    },
  );
  return { status: response.status, body: await response.json() };
}

/** The tins that a buyer can still buy. */
export async function available(cafe: KomojuCafe): Promise<number> {
  const snapshot = await required(cafe.backend.admin.readSnapshot(merchantId));
  const position = snapshot.resources.inventoryPositions.find(
    (item) => item.id === TIN,
  );
  if (position?.balance.kind !== "accounted") throw new Error("No tins");
  return position.balance.available.amount;
}

/** The orders and payments that staff see. */
export async function sales(cafe: CafeCalls): Promise<
  Readonly<{
    orders: readonly CommerceOrderV1[];
    payments: readonly CommercePaymentV1[];
    merchantRevision: number;
  }>
> {
  const snapshot = await required(cafe.backend.admin.readSnapshot(merchantId));
  return {
    orders: snapshot.resources.orders,
    payments: snapshot.resources.payments,
    merchantRevision: snapshot.merchantRevision,
  };
}

/** A staff refund of part of an order's first line: the first order by default. */
export async function refundCommand(
  cafe: CafeCalls,
  key: string,
  amountMinor: number,
  orderId?: string,
): Promise<RefundCommerceOrderV1> {
  return refundOf(await sales(cafe), cafe.now(), key, amountMinor, orderId);
}

export function refundOf(
  current: Awaited<ReturnType<typeof sales>>,
  requestedAt: string,
  key: string,
  amountMinor: number,
  orderId?: string,
): RefundCommerceOrderV1 {
  const order =
    orderId === undefined
      ? current.orders[0]
      : current.orders.find((item) => item.id === orderId);
  const payment = current.payments.find((item) => item.orderId === order?.id);
  const line = order?.lineItems[0];
  if (order === undefined || payment === undefined || line === undefined)
    throw new Error("No paid order");
  return {
    schemaVersion: "commerce.refund-order.v1",
    merchantId,
    expectedMerchantRevision: current.merchantRevision,
    idempotencyKey: key,
    requestedAt,
    orderId: order.id,
    orderRevision: order.revision,
    paymentId: payment.id,
    paymentRevision: payment.revision,
    refundAttemptId: `refund_${key}`,
    refundPolicyId: "refund_policy_standard",
    amount: jpy(amountMinor),
    allocation: {
      lineAllocations: [{ orderLineId: line.id, amount: jpy(amountMinor) }],
      taxAllocations: [],
      dutyAllocations: [],
      shippingAllocation: jpy(0),
    },
    reason: "A tin arrived dented",
  };
}

/** Staff record a refund that they made in KOMOJU's dashboard (Plan 98). */
export async function providerRefundCommand(
  cafe: CafeCalls,
  key: string,
  amountMinor: number,
  providerRefundReference: string,
  orderId?: string,
): Promise<RecordCommerceProviderRefundV1> {
  return {
    ...(await refundCommand(cafe, key, amountMinor, orderId)),
    schemaVersion: "commerce.record-provider-refund.v1",
    providerRefundReference,
  };
}

export async function admin(
  backend: CafeCalls["backend"],
  method: string,
  path: string,
  body?: unknown,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await backend.fetch(
    `${BASE_URL}/v1/admin/merchants/${merchantId}/${path}`,
    {
      method,
      headers: {
        authorization: `Bearer ${SERVICE_TOKEN}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
  );
  return {
    status: response.status,
    body: response.status === 204 ? null : await response.json(),
  };
}

export const LAWSON_PAYER: CommerceBuyerPayerV1 = {
  konbiniStore: "lawson",
  email: "konbini@example.test",
};
