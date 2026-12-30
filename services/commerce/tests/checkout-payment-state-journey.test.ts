import { expect, it } from "vitest";

import {
  buyerCheckout,
  notifyKomoju,
  readPayment,
  refreshPayment,
  startCheckoutCafe,
  endPayment as end,
  startMethod as start,
  startedMethod as started,
} from "./checkout-desk.ts";
import {
  NOW,
  STOREFRONT,
  merchantId,
  required,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import { DAY, available, later, sales } from "./komoju-desk.ts";

it(
  "keeps one payment for a checkout while the buyer changes the method, and places it once",
  { timeout: 60_000 },
  async () => {
    const cafe = await startCheckoutCafe();
    const { komoju, backend } = cafe;
    const evidence: Evidence = {};
    const pickup = () => later(cafe, 5 * DAY);
    try {
      const stock = await available(cafe);

      const aya = await buyerCheckout(cafe, "aya", 2, pickup());
      expect(await readPayment(cafe, aya)).toMatchObject({
        state: "open",
        amountDue: { amountMinor: 2640, currency: "JPY" },
        lines: [{ title: expect.any(String), quantity: 2 }],
        methods: [
          { method: "card", provider: "komoju_online" },
          { method: "konbini", provider: "komoju_online" },
          { method: "bank_transfer", provider: "komoju_online" },
          { method: "paypay", provider: "komoju_online" },
        ],
      });
      const first = await started(cafe, aya, "card");
      expect(
        (await refreshPayment(cafe, aya, first.paymentAttemptId)).answer,
      ).toBe("no_payment");
      expect(await readPayment(cafe, aya)).toMatchObject({
        state: "paying",
        paymentAttemptId: first.paymentAttemptId,
        method: "card",
        received: false,
      });
      expect(await started(cafe, aya, "card")).toEqual(first);
      expect(komoju.posts("/sessions")).toBe(1);
      expect(await start(cafe, aya, "konbini")).toMatchObject({ ok: false });
      expect(
        (await required(end(cafe, aya, first.paymentAttemptId))).state,
      ).toBe("cancelled");
      expect(komoju.sessionStatus(first.reference)).toBe("cancelled");
      const voucher = await started(cafe, aya, "konbini");
      expect(
        (await refreshPayment(cafe, aya, voucher.paymentAttemptId)).answer,
      ).toBe("waiting");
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
      komoju.cardPayment(card.reference, "failed");
      expect(
        await refreshPayment(cafe, aya, card.paymentAttemptId),
      ).toMatchObject({ answer: "no_payment", payment: { state: "paying" } });
      const checked = komoju.cardPayment(card.reference, "pending");
      expect(
        (await refreshPayment(cafe, aya, card.paymentAttemptId)).answer,
      ).toBe("waiting");
      komoju.capture(checked);
      const placed = await refreshPayment(cafe, aya, card.paymentAttemptId);
      expect(placed).toMatchObject({
        answer: "settled",
        payment: { state: "placed" },
      });
      if (placed.payment.state !== "placed") throw new Error("Not placed");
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
      expect(await notifyKomoju(cafe, checked)).toBe(200);
      expect((await sales(cafe)).orders).toHaveLength(1);
      evidence.aya = {
        komojuSessions: komoju.posts("/sessions"),
        orders: 1,
        state: placed.payment.state,
      };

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

      const chie = await buyerCheckout(cafe, "chie", 1, pickup());
      const charged = await started(cafe, chie, "card");
      komoju.cardPayment(charged.reference, "captured");
      expect(
        (await required(end(cafe, chie, charged.paymentAttemptId))).state,
      ).toBe("placed");
      expect((await readPayment(cafe, chie)).state).toBe("placed");
      evidence.chie = "placed";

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
