// What the payment frame journeys share (Plan 98): a café whose cards go to a
// connected Stripe account, or to its own KOMOJU account, and whose other
// methods go to KOMOJU. Each request goes through the Worker's own code, on
// the API's origin or on the checkout origin, and the fake providers only
// record calls and answer them.
import type {
  CommerceBuyerCheckoutPaymentV1,
  CommerceBuyerPaymentRefreshV1,
} from "@kiji-kinetics/commerce-client";
import type { CommercePaymentMethodV1 } from "@kiji-kinetics/commerce-contracts";
import type { CommerceStorefrontSiteOriginsChangeV1 } from "@kiji-kinetics/commerce-contracts/records/api-site-origins";
import { createHmac } from "node:crypto";

import worker, { stripeWebhook, type Env } from "../src/worker.ts";
import { FakeKomoju } from "./fake-komoju.ts";
import { FakeSquare, SQUARE_LOCATION, SQUARE_OAUTH } from "./fake-square.ts";
import { FakeStripe } from "./fake-stripe.ts";
import {
  BASE_URL,
  NOW,
  SERVICE_TOKEN,
  STOREFRONT,
  StaffDesk,
  merchantId,
  required,
  startBackend,
} from "./journey-support.ts";
import {
  BINDING,
  KOMOJU_BINDING,
  LAWSON_PAYER,
  PUBLISHABLE_KEY,
  SECRET_KEY,
  SENCHA,
  WEBHOOK_SECRET,
  admin,
  notify,
  quoteTins,
  routeMethods,
  type KomojuCafe,
} from "./komoju-desk.ts";

export const CHECKOUT_ORIGIN = "https://checkout.test";
/** A site of the café: the merchant's own web page. */
export const SITE = "https://bakery.test";
/** A page of Kiji, which every storefront may be on. */
export const KIJI_PAGE = "https://shop.kiji.test";
/** A page that no storefront lists. */
export const STRANGER = "https://stranger.test";

const SQUARE_BINDING = "payment_binding_square";
const CARD_BINDINGS = {
  stripe: BINDING,
  komoju: KOMOJU_BINDING,
  square: SQUARE_BINDING,
} as const;
const STRIPE_ACCOUNT = "acct_cafeCheckout";
const STRIPE_WEBHOOK_SECRET = "whsec_checkout_journey";

type CheckoutCafe = KomojuCafe &
  Readonly<{
    stripe: FakeStripe;
    square: FakeSquare;
    /** Any request, as the Worker answers it on its two hosts. */
    worker: (request: Request) => Promise<Response>;
  }>;

export type { CheckoutCafe };

/**
 * A café that takes cards through `card`, and every other method of the list
 * through KOMOJU. The frame's built script is `script`.
 */
export async function startCheckoutCafe(
  options: Readonly<{
    card?: "stripe" | "komoju" | "square";
    methods?: readonly Exclude<CommercePaymentMethodV1, "card">[];
    sites?: readonly string[];
    script?: string;
  }> = {},
): Promise<CheckoutCafe> {
  let clock = Date.parse(NOW);
  const now = () => new Date(clock).toISOString();
  const stripe = new FakeStripe();
  stripe.connect(STRIPE_ACCOUNT);
  const komoju = new FakeKomoju(now);
  const square = new FakeSquare(() => clock);
  const card = options.card ?? "stripe";
  const methods = options.methods ?? ["konbini", "bank_transfer", "paypay"];
  const backend = await startBackend({
    now,
    stripe: {
      secretKey: "sk_test_fake_platform",
      publishableKey: "pk_test_fake_platform",
      fetch: stripe.fetch,
    },
    komoju: { fetch: komoju.fetch },
    square: { fetch: square.fetch, oauth: SQUARE_OAUTH },
    firstPartyOrigins: [KIJI_PAGE],
  });
  await new StaffDesk(backend.admin, "checkout").createTea();
  const env = {
    COMMERCE_SERVICE_TOKEN: SERVICE_TOKEN,
    COMMERCE_BUYER_SESSION_SECRET: "catalog_editing_buyer_session_secret",
    CHECKOUT_ORIGIN,
    CHECKOUT_ASSETS: {
      fetch: async () =>
        new Response(options.script ?? "", {
          headers: { "content-type": "text/javascript" },
        }),
    },
    COMMERCE_MERCHANT: {
      getByName: () => ({
        fetch: (request: Request) => backend.fetch(request),
      }),
    },
  } as unknown as Env;
  const cafe: CheckoutCafe = {
    backend,
    komoju,
    stripe,
    square,
    komojuBinding: KOMOJU_BINDING,
    advance: (ms) => {
      clock += ms;
    },
    now,
    worker: (request) => worker.fetch(request, env),
  };
  await expectOk(
    admin(backend, "PUT", "payment-accounts/stripe", {
      paymentProviderBindingId: BINDING,
      accountId: STRIPE_ACCOUNT,
    }),
  );
  await expectOk(
    admin(backend, "PUT", "payment-accounts/komoju", {
      paymentProviderBindingId: KOMOJU_BINDING,
      publishableKey: PUBLISHABLE_KEY,
      secretKey: SECRET_KEY,
      webhookSecret: WEBHOOK_SECRET,
      methods: [...(card === "komoju" ? ["card"] : []), ...methods],
      offlinePaymentDays: 3,
    }),
  );
  if (card === "square") {
    await expectOk(
      admin(backend, "PUT", "square/connection", {
        environment: "production",
        grant: {
          kind: "authorization_code",
          code: "code-of-the-cafe",
          redirectUri: "https://pantry.example/callback",
        },
      }),
    );
    await expectOk(
      admin(backend, "PUT", "payment-accounts/square", {
        paymentProviderBindingId: SQUARE_BINDING,
        locationId: SQUARE_LOCATION,
      }),
    );
  }
  const routed = await routeMethods(cafe, "checkout", [
    { method: "card", paymentProviderBindingId: CARD_BINDINGS[card] },
    ...methods.map((method) => ({
      method,
      paymentProviderBindingId: KOMOJU_BINDING,
    })),
  ]);
  if (routed.activated?.status !== 200)
    throw new Error(`The routes failed: ${JSON.stringify(routed)}`);
  if (options.sites !== undefined) await setSites(cafe, 0, options.sites);
  return cafe;
}

/** An admin sets the sites of the café's storefront. */
export async function setSites(
  cafe: CheckoutCafe,
  expectedRevision: number,
  siteOrigins: readonly string[],
): Promise<
  Readonly<{ status: number; body: CommerceStorefrontSiteOriginsChangeV1 }>
> {
  const answer = await admin(
    cafe.backend,
    "PUT",
    `storefronts/${STOREFRONT}/site-origins`,
    { expectedRevision, siteOrigins },
  );
  return {
    status: answer.status,
    body: answer.body as CommerceStorefrontSiteOriginsChangeV1,
  };
}

/** A buyer's quoted checkout, as a site gives it to the frame. */
export async function buyerCheckout(
  cafe: CheckoutCafe,
  name: string,
  quantity = 1,
  pickupAt?: string,
): Promise<BuyerCheckout & Readonly<{ refresh: RefreshCheckout }>> {
  const { buyer, checkout } = await quoteTins(cafe, name, quantity, pickupAt);
  let quote = checkout;
  return {
    checkoutId: checkout.checkoutId,
    token: buyer.token,
    refresh: async (quantity) => {
      quote = await buyer.refresh(quote, [{ ...SENCHA, quantity }]);
    },
  };
}

/** The page, or another tab, gives the checkout another number of tins. */
type RefreshCheckout = (quantity: number) => Promise<void>;

type BuyerCheckout = Readonly<{ checkoutId: string; token: string }>;

export function readPayment(
  cafe: CheckoutCafe,
  checkout: BuyerCheckout,
): Promise<CommerceBuyerCheckoutPaymentV1> {
  return required(
    cafe.backend.buyer.readCheckoutPayment(
      merchantId,
      STOREFRONT,
      checkout.checkoutId,
      checkout.token,
    ),
  );
}

export function refreshPayment(
  cafe: CheckoutCafe,
  checkout: BuyerCheckout,
  paymentAttemptId: string,
): Promise<CommerceBuyerPaymentRefreshV1> {
  return required(
    cafe.backend.buyer.refreshPayment(
      merchantId,
      STOREFRONT,
      checkout.checkoutId,
      checkout.token,
      { schemaVersion: "commerce.refresh-buyer-payment.v1", paymentAttemptId },
    ),
  );
}

/** Starts a method as the frame does: on the quote that it read. */
export async function startMethod(
  cafe: CheckoutCafe,
  checkout: BuyerCheckout,
  method: "card" | "konbini" | "paypay",
) {
  const payment = await readPayment(cafe, checkout);
  if (payment.state !== "open" && payment.state !== "paying")
    throw new Error(`The payment is ${payment.state}`);
  return cafe.backend.buyer.createPaymentSession(
    merchantId,
    STOREFRONT,
    checkout.checkoutId,
    checkout.token,
    {
      schemaVersion: "commerce.create-buyer-payment-session.v1",
      idempotencyKey: `frame_${payment.checkoutRevision}_${method}`,
      checkoutRevision: payment.checkoutRevision,
      quoteDigest: payment.quoteDigest,
      returnUrl: `${BASE_URL}/return`,
      method,
      ...(method === "konbini" ? { payer: LAWSON_PAYER } : {}),
    },
  );
}

/** The payment of a method that started. */
export async function startedMethod(...args: Parameters<typeof startMethod>) {
  const session = await required(startMethod(...args));
  if (session.state !== "ready") throw new Error("The payment is not ready");
  return {
    paymentAttemptId: session.paymentAttemptId,
    reference: session.session.providerSessionReference,
  };
}

/** The buyer ends a payment to pay another way. */
export function endPayment(
  cafe: CheckoutCafe,
  checkout: BuyerCheckout,
  paymentAttemptId: string,
  token = checkout.token,
) {
  return cafe.backend.buyer.cancelPayment(
    merchantId,
    STOREFRONT,
    checkout.checkoutId,
    token,
    { schemaVersion: "commerce.cancel-buyer-payment.v1", paymentAttemptId },
  );
}

/** Stripe's signed notification that a payment succeeded. */
export async function notifyStripe(
  cafe: CheckoutCafe,
  paymentIntentId: string,
): Promise<number> {
  const body = cafe.stripe.event(
    "payment_intent.succeeded",
    STRIPE_ACCOUNT,
    cafe.stripe.intentObject(paymentIntentId),
    new Date().toISOString(),
  );
  const at = Math.floor(Date.now() / 1_000);
  const signature = createHmac("sha256", STRIPE_WEBHOOK_SECRET)
    .update(`${at}.${body}`)
    .digest("hex");
  const response = await stripeWebhook(
    new Request(`${BASE_URL}/v1/providers/stripe/webhooks`, {
      method: "POST",
      headers: { "stripe-signature": `t=${at},v1=${signature}` },
      body,
    }),
    {
      STRIPE_WEBHOOK_SECRET,
      STRIPE_SECRET_KEY: "sk_test_fake_platform",
      COMMERCE_SERVICE_TOKEN: SERVICE_TOKEN,
      COMMERCE_MERCHANT: {
        getByName: () => ({
          fetch: (request: Request) => cafe.backend.fetch(request),
        }),
      } as never,
    },
    cafe.stripe.fetch,
  );
  return response.status;
}

/** KOMOJU's signed notification that a payment was captured. */
export async function notifyKomoju(
  cafe: CheckoutCafe,
  paymentId: string,
): Promise<number> {
  return (
    await notify(
      cafe,
      cafe.komoju.webhook("payment.captured", paymentId, WEBHOOK_SECRET),
    )
  ).status;
}

async function expectOk(
  pending: Promise<Readonly<{ status: number; body: unknown }>>,
): Promise<void> {
  const answer = await pending;
  if (answer.status !== 200)
    throw new Error(`Setup failed: ${JSON.stringify(answer.body)}`);
}
