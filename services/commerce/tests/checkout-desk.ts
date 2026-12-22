// What the payment frame journeys share (Plan 98): a café whose cards go to
// its own KOMOJU account or to a Square location, and whose other methods go
// to KOMOJU. Each request goes through the Worker's own code, on
// the API's origin or on the checkout origin, and the fake providers only
// record calls and answer them.
import type {
  CommerceBuyerCheckoutPaymentV1,
  CommerceBuyerPaymentRefreshV1,
} from "@kiji-kinetics/commerce-client";
import type { CommercePaymentMethodV1 } from "@kiji-kinetics/commerce-contracts";
import worker, { type Env } from "../src/worker.ts";
import { FakeKomoju } from "./fake-komoju.ts";
import { FakeSquare, SQUARE_LOCATION, SQUARE_OAUTH } from "./fake-square.ts";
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
import { postalCodesFromDisk } from "./postal-codes.ts";

export const CHECKOUT_ORIGIN = "https://checkout.test";
/** A page of Kiji, which every storefront may be on. */
export const KIJI_PAGE = "https://shop.kiji.test";
/** A page that is not Kiji's. */
export const STRANGER = "https://stranger.test";

const SQUARE_BINDING = "payment_binding_square";
const CARD_BINDINGS = {
  komoju: KOMOJU_BINDING,
  square: SQUARE_BINDING,
} as const;

type CheckoutCafe = KomojuCafe &
  Readonly<{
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
    card?: "komoju" | "square";
    methods?: readonly Exclude<CommercePaymentMethodV1, "card">[];
    script?: string;
    shopMapKey?: string;
  }> = {},
): Promise<CheckoutCafe> {
  let clock = Date.parse(NOW);
  const now = () => new Date(clock).toISOString();
  const komoju = new FakeKomoju(now);
  const square = new FakeSquare(() => clock);
  const card = options.card ?? "komoju";
  const methods = options.methods ?? ["konbini", "bank_transfer", "paypay"];
  const backend = await startBackend({
    now,
    komoju: { fetch: komoju.fetch },
    square: { fetch: square.fetch, oauth: SQUARE_OAUTH },
    firstPartyOrigins: [KIJI_PAGE],
    ...(options.shopMapKey === undefined
      ? {}
      : { shopMapKey: options.shopMapKey }),
  });
  await new StaffDesk(backend.admin, "checkout").createTea();
  const env = {
    COMMERCE_SERVICE_TOKEN: SERVICE_TOKEN,
    COMMERCE_BUYER_SESSION_SECRET: "catalog_editing_buyer_session_secret",
    CHECKOUT_ORIGIN,
    CHECKOUT_ASSETS: {
      fetch: async (request: Request) => {
        const prefix = /^\/postal\/jp\/(\d{3})\.json$/u.exec(
          new URL(request.url).pathname,
        )?.[1];
        if (prefix !== undefined) {
          const file = await postalCodesFromDisk(prefix);
          return file === null
            ? new Response(null, { status: 404 })
            : Response.json(file);
        }
        return new Response(options.script ?? "", {
          headers: { "content-type": "text/javascript" },
        });
      },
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
    square,
    komojuBinding: KOMOJU_BINDING,
    advance: (ms) => {
      clock += ms;
    },
    now,
    worker: (request) => worker.fetch(request, env),
  };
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
  return cafe;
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
