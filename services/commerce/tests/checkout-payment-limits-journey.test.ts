// Plan 98: a payment that is due comes to an end, whatever its provider
// answers, and no stock goes back while somebody can still pay. KOMOJU and
// Square only record calls and answer them.
//
// A café whose cards KOMOJU takes:
// 1. Aya's start gets no answer. Her second press gets the same payment, and
//    she pays. Ben's start gets no answer too, and he leaves: at the quote's
//    end his tin goes back, and he reads that the order expired.
// 2. Cho's page says that she paid, but she did not: KOMOJU ends the card
//    session before her tin goes back. For Dai, KOMOJU does not answer the
//    end, so his tin stays until it does. Emi's bank approves in that moment:
//    her order is placed.
// 3. Fay leaves her bank's check. An hour after the quote it ends, after a
//    few questions to KOMOJU.
//
// A café whose cards Square takes, which sends no notification:
// 6. Jun's payment waits at Square after her quote ended. Square takes it, and
//    she asks: her order is there at once. Ken does not ask: his is there a few
//    minutes later.
// 7. Square takes Lea's money, and the answer is lost. Then the café's access
//    is revoked: the payment is no decline, and her order is there when the
//    access is back. Mio's card is refused, and his tin goes back.
// 8. Another try of Neo's card runs (409): that is no decline. Oda's answer is
//    lost, and Square refuses the card when she asks after her quote's end.
// 9. Square refuses Pia's card in one question and takes it in another one:
//    the order is gone, so staff get the money.
import { expect, it } from "vitest";

import {
  buyerCheckout,
  readPayment,
  refreshPayment,
  startCheckoutCafe,
  startMethod,
  startedMethod,
  type CheckoutCafe,
} from "./checkout-desk.ts";
import { STOREFRONT, merchantId, required } from "./journey-support.ts";
import { DAY, HOUR, MINUTE, available, later, sales } from "./komoju-desk.ts";

type Checkout = Awaited<ReturnType<typeof buyerCheckout>>;

/** The page sends the card, or says that the provider's page took it. */
async function saysPaid(
  cafe: CheckoutCafe,
  checkout: Checkout,
  sourceToken?: string,
) {
  const payment = await readPayment(cafe, checkout);
  if (payment.state !== "paying") throw new Error(payment.state);
  return required(
    cafe.backend.buyer.reconcilePayment(
      merchantId,
      STOREFRONT,
      checkout.checkoutId,
      checkout.token,
      {
        schemaVersion: "commerce.reconcile-buyer-payment.v1",
        idempotencyKey: `frame_${payment.checkoutRevision}_card`,
        checkoutRevision: payment.checkoutRevision,
        quoteDigest: payment.quoteDigest,
        confirmation:
          sourceToken === undefined
            ? { kind: "provider_ui_completed" }
            : { kind: "square_source_token", sourceToken },
      },
    ),
  );
}

/**
 * Runs the alarm at each time that it asks for, until `isOver`. How long that
 * took and how often KOMOJU was asked.
 */
async function runAlarms(
  cafe: CheckoutCafe,
  isOver: () => Promise<boolean> | boolean,
): Promise<Readonly<{ ms: number; calls: number }>> {
  const from = Date.parse(cafe.now());
  const calls = cafe.komoju.calls.length;
  for (let pass = 0; pass < 200; pass += 1) {
    const next = await cafe.backend.runDueWork();
    if (await isOver())
      return {
        ms: Date.parse(cafe.now()) - from,
        calls: cafe.komoju.calls.length - calls,
      };
    if (next === null) throw new Error("No payment is due");
    cafe.advance(Math.max(0, Date.parse(next) - Date.parse(cafe.now())));
  }
  throw new Error("The payment has no end");
}

it(
  "ends each due payment, and gives no stock back while somebody can pay",
  { timeout: 60_000 },
  async () => {
    const cafe = await startCheckoutCafe();
    const { komoju, backend } = cafe;
    const status = (session: string) => komoju.sessionStatus(session);
    const orders = async () => (await sales(cafe)).orders.length;
    const pickup = later(cafe, 12 * DAY);
    try {
      // 1. Aya and Ben.
      const stock = await available(cafe);
      const aya = await buyerCheckout(cafe, "aya", 1, pickup);
      komoju.loseNextAnswerOf = "/sessions";
      expect(await startMethod(cafe, aya, "card")).toMatchObject({
        value: { state: "unavailable" },
      });
      const waiting = await readPayment(cafe, aya);
      if (waiting.state !== "paying") throw new Error(waiting.state);
      expect(
        await refreshPayment(cafe, aya, waiting.paymentAttemptId),
      ).toMatchObject({ payment: { state: "paying" } });
      const ayaCard = await startedMethod(cafe, aya, "card");
      expect(ayaCard.reference).toBe("sess_fake_1");
      komoju.cardPayment(ayaCard.reference, "captured");
      await refreshPayment(cafe, aya, ayaCard.paymentAttemptId);
      expect(await orders()).toBe(1);

      const ben = await buyerCheckout(cafe, "ben", 1, pickup);
      komoju.loseNextAnswerOf = "/sessions";
      await startMethod(cafe, ben, "card");
      cafe.advance(20 * MINUTE);
      await backend.runDueWork();
      expect(await available(cafe)).toBe(stock - 1);
      expect(await readPayment(cafe, ben)).toMatchObject({
        state: "ended",
        reason: "expired",
      });

      // 2. Cho, Dai and Emi.
      const cho = await buyerCheckout(cafe, "cho", 1, pickup);
      const choCard = await startedMethod(cafe, cho, "card");
      expect(await saysPaid(cafe, cho)).toMatchObject({ state: "declined" });
      expect(status(choCard.reference)).toBe("cancelled");
      expect(await available(cafe)).toBe(stock - 1);

      const dai = await buyerCheckout(cafe, "dai", 1, pickup);
      const daiCard = await startedMethod(cafe, dai, "card");
      komoju.sessionCancelDown = true;
      expect(await saysPaid(cafe, dai)).toMatchObject({
        state: "indeterminate",
      });
      expect(status(daiCard.reference)).toBe("pending");
      expect(await available(cafe)).toBe(stock - 2);
      komoju.sessionCancelDown = false;
      cafe.advance(20 * MINUTE);
      await backend.runDueWork();
      expect(status(daiCard.reference)).toBe("cancelled");
      expect(await available(cafe)).toBe(stock - 1);

      const emi = await buyerCheckout(cafe, "emi", 1, pickup);
      const emiCard = await startedMethod(cafe, emi, "card");
      komoju.beforeSessionCancel = () =>
        komoju.cardPayment(emiCard.reference, "captured");
      expect(await saysPaid(cafe, emi)).toMatchObject({ state: "placed" });
      expect(await orders()).toBe(2);
      expect(await available(cafe)).toBe(stock - 2);

      // 3. Fay.
      const fay = await buyerCheckout(cafe, "fay", 1, pickup);
      const fayCard = await startedMethod(cafe, fay, "card");
      komoju.cardPayment(fayCard.reference, "pending");
      const run = await runAlarms(
        cafe,
        async () => (await available(cafe)) === stock - 2,
      );
      expect(status(fayCard.reference)).toBe("cancelled");
      expect(run.ms).toBeGreaterThanOrEqual(HOUR);
      expect(run.ms).toBeLessThanOrEqual(HOUR + 12 * MINUTE);
      expect(run.calls).toBeLessThan(12);
    } finally {
      backend.close();
    }
  },
);

it(
  "places what Square took, and declines only what Square did not take",
  { timeout: 60_000 },
  async () => {
    const cafe = await startCheckoutCafe({ card: "square" });
    const { square, backend } = cafe;
    const orders = async () => (await sales(cafe)).orders.length;
    const pickup = later(cafe, 5 * DAY);
    const finish = () => {
      for (const payment of square.payments.values())
        payment.status = "COMPLETED";
    };
    try {
      // 6. Jun and Ken.
      const stock = await available(cafe);
      for (const name of ["jun", "ken"] as const) {
        const before = await orders();
        const buyer = await buyerCheckout(cafe, name, 1, pickup);
        await startedMethod(cafe, buyer, "card");
        square.paymentStatus = "PENDING";
        expect(await saysPaid(cafe, buyer, "cnon:card-nonce-ok")).toMatchObject(
          { state: "processing" },
        );
        const from = Date.parse(cafe.now());
        await runAlarms(
          cafe,
          () => Date.parse(cafe.now()) - from > 25 * MINUTE,
        );
        expect(await saysPaid(cafe, buyer)).toMatchObject({
          state: "processing",
        });
        finish();
        const asked = Date.parse(cafe.now());
        if (name === "jun")
          expect(await saysPaid(cafe, buyer)).toMatchObject({
            state: "placed",
          });
        else await runAlarms(cafe, async () => (await orders()) > before);
        expect(await orders()).toBe(before + 1);
        expect(Date.parse(cafe.now()) - asked).toBeLessThanOrEqual(5 * MINUTE);
      }

      // 7. Lea and Mio.
      square.paymentStatus = "COMPLETED";
      const lea = await buyerCheckout(cafe, "lea", 1, pickup);
      await startedMethod(cafe, lea, "card");
      square.loseNextPaymentAnswer = true;
      expect(await saysPaid(cafe, lea, "cnon:card-nonce-ok")).toMatchObject({
        state: "indeterminate",
      });
      square.paymentsRevoked = true;
      cafe.advance(2 * MINUTE);
      expect(await saysPaid(cafe, lea)).toMatchObject({
        state: "indeterminate",
      });
      cafe.advance(20 * MINUTE);
      await backend.runDueWork();
      expect(await available(cafe)).toBe(stock - 3);
      expect(await orders()).toBe(2);
      square.paymentsRevoked = false;
      await runAlarms(cafe, async () => (await orders()) === 3);
      expect(square.payments.size).toBe(3);

      const mio = await buyerCheckout(cafe, "mio", 1, pickup);
      await startedMethod(cafe, mio, "card");
      expect(
        await saysPaid(cafe, mio, "cnon:card-nonce-declined"),
      ).toMatchObject({ state: "declined" });
      expect(await available(cafe)).toBe(stock - 3);
      expect(await orders()).toBe(3);

      // 8. Neo and Oda.
      const neo = await buyerCheckout(cafe, "neo", 1, pickup);
      await startedMethod(cafe, neo, "card");
      square.paymentsFail = 409;
      expect(await saysPaid(cafe, neo, "cnon:card-nonce-ok")).toMatchObject({
        state: "indeterminate",
      });
      square.paymentsFail = null;
      cafe.advance(MINUTE);
      expect(await saysPaid(cafe, neo)).toMatchObject({ state: "placed" });

      const oda = await buyerCheckout(cafe, "oda", 1, pickup);
      await startedMethod(cafe, oda, "card");
      square.paymentsFail = 503;
      await saysPaid(cafe, oda, "cnon:card-nonce-declined");
      cafe.advance(15 * MINUTE);
      await backend.runDueWork();
      cafe.advance(MINUTE);
      await backend.runDueWork();
      square.paymentsFail = null;
      expect(await saysPaid(cafe, oda)).toMatchObject({
        state: "declined",
        reasonCode: "payment_declined",
      });
      expect(await available(cafe)).toBe(stock - 4);

      // 9. Pia.
      const pia = await buyerCheckout(cafe, "pia", 1, pickup);
      const piaCard = await startedMethod(cafe, pia, "card");
      cafe.advance(15 * MINUTE);
      square.duringNextPayment = async () => {
        square.paymentsFail = 402;
        await backend.runDueWork();
        square.paymentsFail = null;
      };
      await expect(saysPaid(cafe, pia, "cnon:card-nonce-ok")).rejects.toThrow();
      expect(await orders()).toBe(4);
      expect(
        (await required(backend.admin.listUnplacedCaptures(merchantId)))
          .captures,
      ).toMatchObject([{ paymentAttemptId: piaCard.paymentAttemptId }]);
      expect(await available(cafe)).toBe(stock - 4);
    } finally {
      backend.close();
    }
  },
);
