// Plan 98: a payment that is due comes to an end, whatever its provider
// answers, and no stock goes back while somebody can still pay. Stripe only
// records calls and answers them.
//
// 1. Aya's start gets no answer. Her second press gets the same payment, and
//    she pays. Ben's start gets no answer too, and he leaves: at the quote's
//    end his tin goes back, and he reads that the order expired.
// 2. Cho's page says that she paid, but she did not: Stripe ends the payment
//    before her tin goes back. For Dai, Stripe does not answer the end, so his
//    tin stays until it does. Emi's bank approves in that moment: her order is
//    placed.
// 3. Fay leaves her bank's check, and Gen leaves before it. An hour after the
//    quote both end, after a few questions to Stripe.
// 4. Hana's payment is at her bank for three days. The café asks a few times,
//    and then she gets her order.
// 5. Stripe does not end Ito's payment, then shows it at the bank, and then
//    does not end it again, more than a day later. The tin goes back.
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

/** The page says that the provider's own page took the payment. */
async function saysPaid(cafe: CheckoutCafe, checkout: Checkout) {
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
        confirmation: { kind: "provider_ui_completed" },
      },
    ),
  );
}

/**
 * Runs the alarm at each time that it asks for, until `isOver`. How long that
 * took and how often Stripe was asked.
 */
async function runAlarms(
  cafe: CheckoutCafe,
  isOver: () => Promise<boolean> | boolean,
): Promise<Readonly<{ ms: number; calls: number }>> {
  const from = Date.parse(cafe.now());
  const calls = cafe.stripe.calls.length;
  for (let pass = 0; pass < 200; pass += 1) {
    const next = await cafe.backend.runDueWork();
    if (await isOver())
      return {
        ms: Date.parse(cafe.now()) - from,
        calls: cafe.stripe.calls.length - calls,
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
    const { stripe, backend } = cafe;
    const status = (intent: string) => stripe.intentObject(intent).status;
    const orders = async () => (await sales(cafe)).orders.length;
    const pickup = later(cafe, 12 * DAY);
    try {
      // 1. Aya and Ben.
      const stock = await available(cafe);
      const aya = await buyerCheckout(cafe, "aya", 1, pickup);
      stripe.loseNextIntentAnswer = true;
      expect(await startMethod(cafe, aya, "card")).toMatchObject({
        value: { state: "unavailable" },
      });
      const waiting = await readPayment(cafe, aya);
      if (waiting.state !== "paying") throw new Error(waiting.state);
      expect(
        await refreshPayment(cafe, aya, waiting.paymentAttemptId),
      ).toMatchObject({ payment: { state: "paying" } });
      const ayaCard = await startedMethod(cafe, aya, "card");
      expect(ayaCard.reference).toBe("pi_fake_1");
      stripe.succeed(ayaCard.reference);
      await refreshPayment(cafe, aya, ayaCard.paymentAttemptId);
      expect(await orders()).toBe(1);

      const ben = await buyerCheckout(cafe, "ben", 1, pickup);
      stripe.loseNextIntentAnswer = true;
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
      expect(status(choCard.reference)).toBe("canceled");
      expect(await available(cafe)).toBe(stock - 1);

      const dai = await buyerCheckout(cafe, "dai", 1, pickup);
      const daiCard = await startedMethod(cafe, dai, "card");
      stripe.cancelDown = true;
      expect(await saysPaid(cafe, dai)).toMatchObject({
        state: "indeterminate",
      });
      expect(status(daiCard.reference)).toBe("requires_payment_method");
      expect(await available(cafe)).toBe(stock - 2);
      stripe.cancelDown = false;
      cafe.advance(20 * MINUTE);
      await backend.runDueWork();
      expect(status(daiCard.reference)).toBe("canceled");
      expect(await available(cafe)).toBe(stock - 1);

      const emi = await buyerCheckout(cafe, "emi", 1, pickup);
      const emiCard = await startedMethod(cafe, emi, "card");
      stripe.beforeCancel = () => stripe.succeed(emiCard.reference);
      expect(await saysPaid(cafe, emi)).toMatchObject({ state: "placed" });
      expect(await orders()).toBe(2);
      expect(await available(cafe)).toBe(stock - 2);

      // 3. Fay and Gen.
      for (const name of ["fay", "gen"] as const) {
        const buyer = await buyerCheckout(cafe, name, 1, pickup);
        const { reference } = await startedMethod(cafe, buyer, "card");
        if (name === "fay") stripe.challenge(reference);
        else stripe.show(reference, "requires_confirmation");
        const run = await runAlarms(
          cafe,
          async () => (await available(cafe)) === stock - 2,
        );
        expect(status(reference)).toBe("canceled");
        expect(run.ms).toBeGreaterThanOrEqual(HOUR);
        expect(run.ms).toBeLessThanOrEqual(HOUR + 12 * MINUTE);
        expect(run.calls).toBeLessThan(12);
      }

      // 4. Hana.
      const hana = await buyerCheckout(cafe, "hana", 1, pickup);
      const hanaCard = await startedMethod(cafe, hana, "card");
      stripe.show(hanaCard.reference, "processing");
      const from = Date.parse(cafe.now());
      const days = await runAlarms(
        cafe,
        () => Date.parse(cafe.now()) - from >= 3 * DAY,
      );
      expect(days.calls).toBeLessThan(20);
      expect(await available(cafe)).toBe(stock - 3);
      stripe.succeed(hanaCard.reference);
      await runAlarms(cafe, async () => (await orders()) === 3);
      expect(await available(cafe)).toBe(stock - 3);

      // 5. Ito.
      const ito = await buyerCheckout(cafe, "ito", 1, pickup);
      const itoCard = await startedMethod(cafe, ito, "card");
      stripe.cancelDown = true;
      cafe.advance(20 * MINUTE);
      await backend.runDueWork();
      expect(await available(cafe)).toBe(stock - 4);
      stripe.show(itoCard.reference, "processing");
      const since = Date.parse(cafe.now());
      await runAlarms(cafe, () => Date.parse(cafe.now()) - since > DAY);
      stripe.decline(itoCard.reference);
      const passes = { left: 2 };
      await runAlarms(cafe, () => (passes.left -= 1) === 0);
      expect(await available(cafe)).toBe(stock - 3);
      expect(status(itoCard.reference)).toBe("requires_payment_method");
      expect(await orders()).toBe(3);
    } finally {
      backend.close();
    }
  },
);
