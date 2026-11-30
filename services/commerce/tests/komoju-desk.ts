// What the KOMOJU journeys share (Plan 98): a café with tea that connects its
// own KOMOJU account, buyers who start a payment with a method, staff reads,
// and KOMOJU's webhook through the Worker's own route.
import type {
  CommerceBuyerPayerV1,
  CommerceBuyerPaymentSessionV1,
  CommerceOrderV1,
  CommercePaymentV1,
  RefundCommerceOrderV1,
} from "@purin-labs/commerce-client";
import type { CommercePaymentMethodV1 } from "@purin-labs/commerce-contracts";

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
const SENCHA = catalogLine("variant_tea_small_sencha");
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export type Backend = Awaited<ReturnType<typeof startBackend>>;

export type KomojuCafe = Readonly<{
  backend: Backend;
  komoju: FakeKomoju;
  /** Moves the journey's clock forward. */
  advance: (ms: number) => void;
  now: () => string;
}>;

/** A café whose storefront takes KOMOJU with these methods. */
export async function startKomojuCafe(
  methods: readonly CommercePaymentMethodV1[],
  offlinePaymentDays = 3,
): Promise<KomojuCafe> {
  let clock = Date.parse(NOW);
  const now = () => new Date(clock).toISOString();
  const komoju = new FakeKomoju(now);
  const backend = await startBackend({ now, komoju: { fetch: komoju.fetch } });
  await new StaffDesk(backend.admin, "komoju").createTea();
  const linked = await admin(backend, "PUT", "payment-accounts/komoju", {
    paymentProviderBindingId: BINDING,
    publishableKey: PUBLISHABLE_KEY,
    secretKey: SECRET_KEY,
    webhookSecret: WEBHOOK_SECRET,
    methods,
    offlinePaymentDays,
  });
  if (linked.status !== 200)
    throw new Error(`KOMOJU link failed: ${JSON.stringify(linked.body)}`);
  return {
    backend,
    komoju,
    advance: (ms) => {
      clock += ms;
    },
    now,
  };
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
      `${BASE_URL}/v1/providers/komoju/webhooks/${merchantId}/${BINDING}`,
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
export async function sales(cafe: KomojuCafe): Promise<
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

/** A staff refund of part of the only order's first line. */
export async function refundCommand(
  cafe: KomojuCafe,
  key: string,
  amountMinor: number,
): Promise<RefundCommerceOrderV1> {
  const current = await sales(cafe);
  const order = current.orders[0];
  const payment = current.payments.find((item) => item.orderId === order?.id);
  const line = order?.lineItems[0];
  if (order === undefined || payment === undefined || line === undefined)
    throw new Error("No paid order");
  return {
    schemaVersion: "commerce.refund-order.v1",
    merchantId,
    expectedMerchantRevision: current.merchantRevision,
    idempotencyKey: key,
    requestedAt: cafe.now(),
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

export async function admin(
  backend: Backend,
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
