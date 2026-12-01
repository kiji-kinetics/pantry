// Plan 98, the payment of a checkout as the payment frame runs it, on a fake
// Stripe and a fake KOMOJU that only record calls and answer them.
//
// 1. Aya starts with card fields, changes to konbini, and back to the card.
//    Stripe's payment and KOMOJU's voucher end first, and her tins stay hers.
//    Her card is refused once, then the bank asks her for a check, and then
//    it pays. Stripe's notification is late: the frame's question places the
//    order, and the late notification changes nothing.
// 2. Ben's PayPay payment fails in the app. The frame's question ends it, and
//    the checkout takes another payment. It is a failed payment for staff.
// 3. Chie's card is charged a moment before she picks konbini in another tab.
//    Stripe refuses the cancel, and the order is placed.
// 4. Dai starts a voucher, and another tab ends the payment while KOMOJU
//    makes it. Dai gets no codes, and KOMOJU cancels the voucher.
// 5. A buyer cannot read, ask about or end the payment of another buyer.
//
// Set CHECKOUT_PAYMENT_STATE_ARTIFACT_DIR to keep the evidence; it repeats
// byte for byte.
import { expect, it } from "vitest";

import {
  buyerCheckout,
  notifyStripe,
  readPayment,
  refreshPayment,
  startCheckoutCafe,
  type CheckoutCafe,
} from "./checkout-desk.ts";
import {
  BASE_URL,
  NOW,
  STOREFRONT,
  merchantId,
  required,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import { DAY, LAWSON_PAYER, available, later, sales } from "./komoju-desk.ts";

type BuyerCheckout = Readonly<{ checkoutId: string; token: string }>;

/** Starts a method as the frame does: on the quote that it read. */
async function start(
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

async function started(...args: Parameters<typeof start>) {
  const session = await required(start(...args));
  if (session.state !== "ready") throw new Error("The payment is not ready");
  return {
    paymentAttemptId: session.paymentAttemptId,
    reference: session.session.providerSessionReference,
  };
}

function end(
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

it(
  "keeps one payment for a checkout while the buyer changes the method, and places it once",
  { timeout: 60_000 },
  async () => {
    const cafe = await startCheckoutCafe();
    const { stripe, komoju, backend } = cafe;
    const evidence: Evidence = {};
    const pickup = () => later(cafe, 5 * DAY);
    try {
      const stock = await available(cafe);

      // 1. Aya.
      const aya = await buyerCheckout(cafe, "aya", 2, pickup());
      expect(await readPayment(cafe, aya)).toMatchObject({
        state: "open",
        amountDue: { amountMinor: 2640, currency: "JPY" },
        lines: [{ title: expect.any(String), quantity: 2 }],
        methods: [
          { method: "card", provider: "stripe_online" },
          { method: "konbini", provider: "komoju_online" },
          { method: "bank_transfer", provider: "komoju_online" },
          { method: "paypay", provider: "komoju_online" },
        ],
      });
      const first = await started(cafe, aya, "card");
      expect(
        (await refreshPayment(cafe, aya, first.paymentAttemptId)).answer,
      ).toBe("no_payment");
      // A reload, or a second tab, reads the same payment.
      expect(await readPayment(cafe, aya)).toMatchObject({
        state: "paying",
        paymentAttemptId: first.paymentAttemptId,
        method: "card",
        received: false,
      });
      expect(await started(cafe, aya, "card")).toEqual(first);
      expect(stripe.posts("/v1/payment_intents")).toBe(1);
      // Another method cannot start over it.
      expect(await start(cafe, aya, "konbini")).toMatchObject({ ok: false });
      expect(
        (await required(end(cafe, aya, first.paymentAttemptId))).state,
      ).toBe("cancelled");
      expect(stripe.intentObject(first.reference).status).toBe("canceled");
      const voucher = await started(cafe, aya, "konbini");
      expect(
        (await refreshPayment(cafe, aya, voucher.paymentAttemptId)).answer,
      ).toBe("waiting");
      // A question about the payment that ended moves nothing.
      expect(
        await refreshPayment(cafe, aya, first.paymentAttemptId),
      ).toMatchObject({
        answer: "settled",
        payment: { state: "paying", method: "konbini" },
      });
      await required(end(cafe, aya, voucher.paymentAttemptId));
      expect(komoju.payment(voucher.reference).status).toBe("cancelled");
      expect(await available(cafe)).toBe(stock - 2);

      const card = await started(cafe, aya, "card");
      stripe.decline(card.reference);
      expect(
        await refreshPayment(cafe, aya, card.paymentAttemptId),
      ).toMatchObject({ answer: "no_payment", payment: { state: "paying" } });
      stripe.challenge(card.reference);
      expect(
        (await refreshPayment(cafe, aya, card.paymentAttemptId)).answer,
      ).toBe("waiting");
      stripe.succeed(card.reference);
      const placed = await refreshPayment(cafe, aya, card.paymentAttemptId);
      expect(placed).toMatchObject({
        answer: "settled",
        payment: { state: "placed" },
      });
      if (placed.payment.state !== "placed") throw new Error("Not placed");
      // The frame's page reads the order with the recovery token.
      expect(
        (
          await required(
            backend.buyer.recoverOrder(
              merchantId,
              STOREFRONT,
              aya.checkoutId,
              placed.payment.orderRecovery.token,
            ),
          )
        ).orderId,
      ).toBe(placed.payment.orderId);
      expect(await notifyStripe(cafe, card.reference)).toBe(200);
      // So does Stripe's late notification of the payment that ended.
      expect(await notifyStripe(cafe, first.reference)).toBe(200);
      expect((await sales(cafe)).orders).toHaveLength(1);
      evidence.aya = {
        stripePayments: stripe.posts("/v1/payment_intents"),
        orders: 1,
        state: placed.payment.state,
      };

      // 2. Ben.
      const ben = await buyerCheckout(cafe, "ben", 1, pickup());
      const app = await started(cafe, ben, "paypay");
      expect(
        (await refreshPayment(cafe, ben, app.paymentAttemptId)).answer,
      ).toBe("waiting");
      komoju.fail(app.reference);
      const failed = await refreshPayment(cafe, ben, app.paymentAttemptId);
      expect(failed).toMatchObject({
        answer: "ended",
        payment: { state: "open" },
      });
      const day = { start: NOW, end: later(cafe, DAY) };
      const steps = (
        await required(backend.admin.readFailedPayments(merchantId, day))
      ).steps;
      expect(steps.map((step) => [step.method, step.reasonCode])).toEqual([
        ["paypay", "payment_failed"],
      ]);
      await started(cafe, ben, "card");
      evidence.ben = { answer: failed.answer, failedPayments: steps.length };

      // 3. Chie.
      const chie = await buyerCheckout(cafe, "chie", 1, pickup());
      const charged = await started(cafe, chie, "card");
      stripe.succeed(charged.reference);
      expect(
        (await required(end(cafe, chie, charged.paymentAttemptId))).state,
      ).toBe("placed");
      expect((await readPayment(cafe, chie)).state).toBe("placed");
      evidence.chie = "placed";

      // 4. Dai.
      const dai = await buyerCheckout(cafe, "dai", 1, pickup());
      let ended: Awaited<ReturnType<typeof end>> | undefined;
      komoju.duringNextPayment = async () => {
        const open = await readPayment(cafe, dai);
        if (open.state !== "paying") throw new Error(`Dai is ${open.state}`);
        ended = await end(cafe, dai, open.paymentAttemptId);
      };
      expect(await start(cafe, dai, "konbini")).toMatchObject({ ok: false });
      expect(ended).toMatchObject({ ok: true, value: { state: "cancelled" } });
      const vouchers = komoju
        .all()
        .filter((item) => item.status === "authorized");
      expect(vouchers).toEqual([]);
      expect((await readPayment(cafe, dai)).state).toBe("open");
      evidence.dai = { vouchersThatWait: vouchers.length };

      // 5. Another buyer.
      const eve = await buyerCheckout(cafe, "eve", 1, pickup());
      const own = await started(cafe, ben, "card");
      const stolen = { checkoutId: ben.checkoutId, token: eve.token };
      await expect(readPayment(cafe, stolen)).rejects.toThrow();
      await expect(
        refreshPayment(cafe, stolen, own.paymentAttemptId),
      ).rejects.toThrow();
      expect(await end(cafe, stolen, own.paymentAttemptId)).toMatchObject({
        ok: false,
      });
      expect((await readPayment(cafe, ben)).state).toBe("paying");
      expect(
        (await refreshPayment(cafe, eve, own.paymentAttemptId)).payment
          .checkoutId,
      ).toBe(eve.checkoutId);
      writeEvidence(
        "CHECKOUT_PAYMENT_STATE_ARTIFACT_DIR",
        "checkout-payment-state",
        evidence,
      );
    } finally {
      backend.close();
    }
  },
);
