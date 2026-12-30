import type {
  CommerceAdminClient,
  CommerceBuyerPaymentResultV1,
  CommercePaymentClientConfirmationV1,
} from "@kiji-kinetics/commerce-client";
import { isRecord } from "@kiji-kinetics/std";
import { expect, it } from "vitest";

import { SquareApi } from "../src/payments/square/square-api.ts";
import {
  BASE_URL,
  Buyer,
  NOW,
  STOREFRONT,
  catalogLine,
  installApp,
  merchantId,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
  type Quoted,
} from "./journey-support.ts";
import { SquareCounterDesk } from "./square-counter-desk.ts";

const TOKEN = process.env.COMMERCE_SQUARE_SANDBOX_TOKEN ?? "";
const APPLICATION_ID =
  process.env.COMMERCE_SQUARE_SANDBOX_APPLICATION_ID ?? "";
const SANDBOX_APPLICATION = {
  clientId: APPLICATION_ID,
  clientSecret: "not-used-by-this-journey",
};
const BINDING = "payment_binding_primary_online";
const RUN = Date.now();
const SMALL = "variant_tea_small_sencha";

type Backend = Awaited<ReturnType<typeof startBackend>>;

it.skipIf(TOKEN.length < 16 || APPLICATION_ID.length === 0)(
  "takes and partly refunds a Square sandbox payment with Platform stopped, across a lost answer",
  { timeout: 180_000 },
  async () => {
    const startedAt = new Date(Date.now() - 60_000).toISOString();
    let lose = true;
    const squareFetch: typeof fetch = async (input, init) => {
      const response = await fetch(input, init);
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (lose && init?.method === "POST" && url.pathname === "/v2/payments") {
        lose = false;
        await response.arrayBuffer();
        throw new TypeError("The connection was lost");
      }
      return response;
    };
    let clock = Date.parse(NOW);
    const later = () => {
      clock += 2 * 60_000;
    };
    const backend = await startBackend({
      square: { fetch: squareFetch, oauth: SANDBOX_APPLICATION },
      now: () => new Date(clock).toISOString(),
    });
    const square = new SquareApi({ fetch });
    try {
      const evidence: Evidence = {};
      const location = await sandboxLocation(square);
      const staff = new SquareDesk(backend.admin);
      await staff.createTea();
      expect(await staff.createAustralia(location.currency)).toMatchObject({
        outcome: "applied",
      });

      const partnerKey = await installApp(backend.admin, "partner", [
        "settings:read",
        "settings:write",
      ]);
      const connect = (accessToken: string) =>
        call(backend, partnerKey, "PUT", "square/connection", {
          environment: "development",
          grant: { kind: "tokens", accessToken },
        });
      const refused = await connect("EAAAnot-a-real-square-token-0000");
      expect(refused.status).toBe(409);
      expect((await connect(TOKEN)).status).toBe(200);
      const linked = await call(
        backend,
        partnerKey,
        "PUT",
        "payment-accounts/square",
        { paymentProviderBindingId: BINDING, locationId: location.id },
      );
      expect(linked.status).toBe(200);
      expect(linked.body).toMatchObject({
        provider: "square",
        locationId: location.id,
        currency: location.currency,
        state: "active",
      });

      const kai = await Buyer.start(backend.buyer, `square_kai_${RUN}`);
      kai.marketId = "market_au";
      const quoted = await kai.quote([catalogLine(SMALL)]);
      expect(quoted.quote.totals.total.currency).toBe(location.currency);
      const session = await startPayment(backend, kai, quoted, "kai");
      expect(session.publicConfiguration).toEqual({
        provider: "square_online",
        applicationId: APPLICATION_ID,
        locationId: location.id,
        environment: "development",
      });

      const card = {
        kind: "square_source_token",
        sourceToken: "cnon:card-nonce-ok",
      } as const;
      const lost = await reconcile(backend, kai, quoted, "kai", card);
      later();
      const placed = await reconcile(backend, kai, quoted, "kai", card);
      expect(lost.state).toBe("indeterminate");
      if (placed.state !== "placed")
        throw new Error(`Kai's payment ended ${placed.state}`);
      expect(placed.total).toEqual(quoted.quote.totals.total);
      const payments = await paymentsFor(
        square,
        location.id,
        startedAt,
        session.paymentAttemptId,
      );
      expect(payments).toHaveLength(1);
      const read = await square.request(
        "development",
        TOKEN,
        "GET",
        `/v2/payments/${encodeURIComponent(String(payments[0]?.id))}`,
      );
      const squarePayment = read.kind === "ok" ? read.body.payment : undefined;
      expect(squarePayment).toMatchObject({
        status: "COMPLETED",
        amount_money: {
          amount: quoted.quote.totals.total.amountMinor,
          currency: location.currency,
        },
      });

      const snapshot = await required(backend.admin.readSnapshot(merchantId));
      const order = snapshot.resources.orders.find(
        (item) => item.id === placed.orderId,
      );
      const payment = snapshot.resources.payments.find(
        (item) => item.orderId === placed.orderId,
      );
      const line = order?.lineItems[0];
      if (order === undefined || payment === undefined || line === undefined)
        throw new Error("Kai's order is incomplete");
      const refund = await staff.refund(order, payment, line.id, {
        amountMinor: 500,
        currency: location.currency,
      });
      expect(refund.outcome).toBe("applied");
      const paymentState = async () =>
        (
          await required(backend.admin.readSnapshot(merchantId))
        ).resources.payments.find((item) => item.id === payment.id)?.lifecycle;
      let refundedPayment = await paymentState();
      for (
        let attempt = 0;
        attempt < 30 && refundedPayment?.state === "captured";
        attempt += 1
      ) {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        later();
        await backend.reconcileRefunds();
        refundedPayment = await paymentState();
      }
      expect(refundedPayment).toMatchObject({
        state: "partially_refunded",
        refundedAmount: { amountMinor: 500, currency: location.currency },
      });
      const refundedRead = await square.request(
        "development",
        TOKEN,
        "GET",
        `/v2/payments/${encodeURIComponent(String(payments[0]?.id))}`,
      );
      const refundedOnSquare =
        refundedRead.kind === "ok" &&
        isRecord(refundedRead.body.payment) &&
        isRecord(refundedRead.body.payment.refunded_money)
          ? refundedRead.body.payment.refunded_money.amount
          : 0;
      expect(refundedOnSquare).toBe(500);

      const mio = await Buyer.start(backend.buyer, `square_mio_${RUN}`);
      mio.marketId = "market_au";
      const mioQuote = await mio.quote([catalogLine(SMALL)]);
      await startPayment(backend, mio, mioQuote, "mio");
      const declined = await reconcile(backend, mio, mioQuote, "mio", {
        kind: "square_source_token",
        sourceToken: "cnon:card-nonce-declined",
      });
      expect(declined.state).toBe("declined");
      const ordersAfter = (
        await required(backend.admin.readSnapshot(merchantId))
      ).resources.orders.length;
      expect(ordersAfter).toBe(snapshot.resources.orders.length);

      Object.assign(evidence, {
        connect: {
          refused: refused.status,
          linked: linked.status,
          state: linked.body.state,
        },
        payment: {
          market: "market_au",
          currency: location.currency,
          firstAnswer: lost.state,
          retry: placed.state,
          squarePayments: payments.length,
          squareStatus: (squarePayment as Record<string, unknown>).status,
        },
        refund: {
          outcome: refund.outcome,
          refundedOnSquare,
          paymentState: refundedPayment?.state,
        },
        declinedCard: declined.state,
      });
      writeEvidence("SQUARE_ARTIFACT_DIR", "square-payments", evidence);
    } finally {
      backend.close();
    }
  },
);

class SquareDesk extends SquareCounterDesk {
  constructor(admin: CommerceAdminClient) {
    super(admin, RUN);
  }

  createAustralia(currency: string) {
    return this.edit(
      this.admin.createMarket({
        ...this.editBase("create_market_au"),
        marketId: "market_au",
        name: "Australia",
        countries: ["AU"],
        currency,
        storefrontIds: [STOREFRONT],
        pricing: {
          kind: "converted",
          rate: { value: "0.0102", setAt: NOW, source: "staff" },
          roundingIncrement: 5,
        },
      }),
    );
  }

}

async function startPayment(
  backend: Backend,
  buyer: Buyer,
  checkout: Quoted,
  name: string,
) {
  const session = await required(
    backend.buyer.createPaymentSession(
      merchantId,
      STOREFRONT,
      checkout.checkoutId,
      buyer.token,
      {
        schemaVersion: "commerce.create-buyer-payment-session.v1",
        idempotencyKey: `square_payment_${name}_${RUN}`,
        checkoutRevision: checkout.revision,
        quoteDigest: checkout.quote.quoteDigest,
        returnUrl: `${BASE_URL}/store/cafe`,
      },
    ),
  );
  if (
    session.state !== "ready" ||
    session.session.kind !== "embedded_public_session"
  )
    throw new Error(`The payment session is ${session.state}`);
  return {
    paymentAttemptId: session.session.providerSessionReference,
    publicConfiguration: session.session.publicConfiguration,
  };
}

function reconcile(
  backend: Backend,
  buyer: Buyer,
  checkout: Quoted,
  name: string,
  confirmation: CommercePaymentClientConfirmationV1,
): Promise<CommerceBuyerPaymentResultV1> {
  return required(
    backend.buyer.reconcilePayment(
      merchantId,
      STOREFRONT,
      checkout.checkoutId,
      buyer.token,
      {
        schemaVersion: "commerce.reconcile-buyer-payment.v1",
        idempotencyKey: `square_payment_${name}_${RUN}`,
        checkoutRevision: checkout.revision,
        quoteDigest: checkout.quote.quoteDigest,
        confirmation,
      },
    ),
  );
}

async function sandboxLocation(
  square: SquareApi,
): Promise<Readonly<{ id: string; currency: string }>> {
  const listed = await square.request(
    "development",
    TOKEN,
    "GET",
    "/v2/locations",
  );
  const locations =
    listed.kind === "ok" && Array.isArray(listed.body.locations)
      ? (listed.body.locations as Record<string, unknown>[])
      : [];
  const location = locations.find(
    (item) =>
      item.status === "ACTIVE" &&
      Array.isArray(item.capabilities) &&
      item.capabilities.includes("CREDIT_CARD_PROCESSING"),
  );
  if (
    location === undefined ||
    typeof location.id !== "string" ||
    typeof location.currency !== "string"
  )
    throw new Error("The sandbox account has no location for card payments");
  return { id: location.id, currency: location.currency };
}

async function paymentsFor(
  square: SquareApi,
  locationId: string,
  since: string,
  paymentAttemptId: string,
): Promise<Record<string, unknown>[]> {
  const list = async () => {
    const listed = await square.request(
      "development",
      TOKEN,
      "GET",
      `/v2/payments?location_id=${encodeURIComponent(locationId)}&begin_time=${encodeURIComponent(since)}&limit=100`,
    );
    const payments =
      listed.kind === "ok" && Array.isArray(listed.body.payments)
        ? (listed.body.payments as Record<string, unknown>[])
        : [];
    return payments.filter(
      (item) => item.note === `Commerce ${paymentAttemptId}`,
    );
  };
  for (let attempt = 0; attempt < 15; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    if ((await list()).length > 0) break;
  }
  await new Promise((resolve) => setTimeout(resolve, 6_000));
  return list();
}

async function call(
  backend: Backend,
  token: string,
  method: "GET" | "POST" | "PUT",
  path: string,
  body?: unknown,
): Promise<Readonly<{ status: number; body: Record<string, unknown> }>> {
  const response = await backend.fetch(
    `${BASE_URL}/v1/admin/merchants/${merchantId}/${path}`,
    {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
  );
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

const SANDBOX_TERMINAL = "9fa747a2-25ff-48ee-b078-04381f7c828f";

it.skipIf(TOKEN.length < 16 || APPLICATION_ID.length === 0)(
  "takes and partly refunds a Square Terminal counter payment with Platform stopped",
  { timeout: 180_000 },
  async () => {
    let clock = Date.parse(NOW);
    const later = () => {
      clock += 2 * 60_000;
    };
    const backend = await startBackend({
      square: { oauth: SANDBOX_APPLICATION },
      now: () => new Date(clock).toISOString(),
    });
    const square = new SquareApi({ fetch });
    try {
      const evidence: Evidence = {};
      const location = await sandboxLocation(square);
      const counter = new SquareCounterDesk(backend.admin, RUN);
      await counter.createTea();
      expect(await counter.listTin(location.currency)).toMatchObject({
        outcome: "applied",
      });
      await counter.publishPolicy(location.currency);
      const partnerKey = await installApp(backend.admin, "partner", [
        "settings:write",
      ]);
      const connected = await call(
        backend,
        partnerKey,
        "PUT",
        "square/connection",
        { environment: "development", grant: { kind: "tokens", accessToken: TOKEN } },
      );
      expect(connected.status).toBe(200);
      const linked = await call(
        backend,
        partnerKey,
        "PUT",
        "payment-accounts/square",
        { paymentProviderBindingId: BINDING, locationId: location.id },
      );
      expect(linked.status).toBe(200);

      const checkoutId = `checkout_counter_${RUN}`;
      expect(await counter.ring(checkoutId)).toMatchObject({
        outcome: "applied",
      });
      const rung = await required(
        backend.admin.readCounterSale(merchantId, checkoutId),
      );
      const quote = rung.checkout.lifecycle.quote;
      const collected = await counter.collect(rung, {
        provider: "square_terminal",
        account: {
          integrationAccountId: "integration_square_counter",
          providerAccountId: String(linked.body.providerAccountId),
          environment: "development",
          capabilityRevision: 1,
          country: String(linked.body.country),
          currency: location.currency,
        },
        locationId: location.id,
        deviceId: SANDBOX_TERMINAL,
        transport: "server_terminal",
      });
      expect(collected).toMatchObject({
        outcome: "ready",
        session: {
          kind: "server_terminal_checkout",
          deviceId: SANDBOX_TERMINAL,
        },
      });

      let sale = rung;
      for (
        let attempt = 0;
        attempt < 15 && sale.checkout.lifecycle.state !== "accepted";
        attempt += 1
      ) {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        later();
        sale = await required(
          backend.admin.reconcileCounterSalePayment(merchantId, checkoutId),
        );
      }
      expect(sale.checkout.lifecycle.state).toBe("accepted");
      const attempt = sale.paymentAttempt?.lifecycle;
      if (attempt?.state !== "captured")
        throw new Error("The counter payment was not captured");
      const read = await square.request(
        "development",
        TOKEN,
        "GET",
        `/v2/payments/${encodeURIComponent(attempt.providerPaymentReference)}`,
      );
      const taken = read.kind === "ok" ? read.body.payment : undefined;
      expect(taken).toMatchObject({
        status: "COMPLETED",
        source_type: "CARD",
        location_id: location.id,
        amount_money: {
          amount: quote.totals.total.amountMinor,
          currency: location.currency,
        },
      });

      const snapshot = await required(backend.admin.readSnapshot(merchantId));
      const order = snapshot.resources.orders.find(
        (item) =>
          item.origin.kind === "point_of_sale" &&
          item.origin.checkoutId === checkoutId,
      );
      const payment = snapshot.resources.payments.find(
        (item) => item.orderId === order?.id,
      );
      const line = order?.lineItems[0];
      if (order === undefined || payment === undefined || line === undefined)
        throw new Error("The counter order is incomplete");
      const refund = await counter.refund(order, payment, line.id, {
        amountMinor: 500,
        currency: location.currency,
      });
      expect(refund.outcome).toBe("applied");
      const paymentState = async () =>
        (
          await required(backend.admin.readSnapshot(merchantId))
        ).resources.payments.find((item) => item.id === payment.id)?.lifecycle;
      let refunded = await paymentState();
      for (
        let round = 0;
        round < 30 && refunded?.state === "captured";
        round += 1
      ) {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        later();
        await backend.reconcileRefunds();
        refunded = await paymentState();
      }
      expect(refunded).toMatchObject({
        state: "partially_refunded",
        refundedAmount: { amountMinor: 500, currency: location.currency },
      });

      Object.assign(evidence, {
        counter: {
          currency: location.currency,
          collection: collected.outcome,
          saleState: sale.checkout.lifecycle.state,
          origin: order.origin.kind,
          squareStatus: isRecord(taken) ? taken.status : null,
          squareSource: isRecord(taken) ? taken.source_type : null,
        },
        refund: { outcome: refund.outcome, paymentState: refunded?.state },
      });
      writeEvidence("SQUARE_ARTIFACT_DIR", "square-terminal", evidence);
    } finally {
      backend.close();
    }
  },
);
