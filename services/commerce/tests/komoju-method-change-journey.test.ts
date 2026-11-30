// Plan 98 Slice 3, a change of method, on a fake KOMOJU that only answers and
// records calls (`fake-komoju.ts`), with Platform stopped.
//
// 1. Kenta has a Lawson voucher and chooses to pay by card instead. Commerce
//    asks KOMOJU to cancel the voucher; the attempt is declined as
//    `payment_cancelled`, the checkout ends and the tins go back. A repeat
//    asks KOMOJU nothing. The page quotes again and Kenta pays by card.
// 2. Lena paid her voucher at the store a moment before she asked to change.
//    KOMOJU refuses the cancel of a paid payment, so Commerce takes the
//    payment as usual and places the order.
// 3. KOMOJU does not find Mio's voucher to cancel, so the checkout ends. The
//    voucher was alive after all and Mio pays it later: the money has no
//    order, and staff see an unplaced capture.
//
// Set KOMOJU_METHOD_CHANGE_ARTIFACT_DIR to keep the evidence; it repeats byte
// for byte.
import { expect, it } from "vitest";

import {
  STOREFRONT,
  merchantId,
  required,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import {
  DAY,
  LAWSON_PAYER,
  MINUTE,
  WEBHOOK_SECRET,
  available,
  cancelPayment,
  notify,
  quoteTins,
  readySession,
  reconcile,
  requote,
  sales,
  startKomojuCafe,
  startPayment,
  later,
} from "./komoju-desk.ts";

it(
  "cancels a voucher so the buyer pays by card, or places a voucher already paid",
  { timeout: 60_000 },
  async () => {
    const cafe = await startKomojuCafe(["card", "konbini", "bank_transfer"]);
    const { komoju, backend } = cafe;
    const evidence: Evidence = {};
    try {
      const stock = await available(cafe);

      // 1. Kenta changes his mind.
      const kenta = await quoteTins(cafe, "kenta", 2, later(cafe, 5 * DAY));
      const voucher = await readySession(
        startPayment(
          cafe,
          kenta.buyer,
          kenta.checkout,
          "kenta_konbini",
          "konbini",
          LAWSON_PAYER,
        ),
      );
      expect(await available(cafe)).toBe(stock - 2);
      cafe.advance(MINUTE);
      const cancelled = await required(
        cancelPayment(
          cafe,
          kenta.buyer,
          kenta.checkout,
          voucher.paymentAttemptId,
        ),
      );
      expect(cancelled).toEqual({
        schemaVersion: "commerce.buyer-payment-cancellation.v1",
        state: "cancelled",
        checkoutId: kenta.checkout.checkoutId,
        paymentAttemptId: voucher.paymentAttemptId,
      });
      expect(komoju.posts("/payments/pay_fake_1/cancel")).toBe(1);
      expect(komoju.payment("pay_fake_1").status).toBe("cancelled");
      expect(await available(cafe)).toBe(stock);
      const ended = await required(
        backend.buyer.readCheckout(
          merchantId,
          STOREFRONT,
          kenta.checkout.checkoutId,
          kenta.buyer.token,
        ),
      );
      expect(ended.progress).toEqual({
        state: "payment_pending",
        payment: {
          state: "declined",
          paymentAttemptId: voucher.paymentAttemptId,
          reasonCode: "payment_cancelled",
        },
      });
      // A repeat answers the same and asks KOMOJU nothing.
      const calls = komoju.calls.length;
      expect(
        await required(
          cancelPayment(
            cafe,
            kenta.buyer,
            kenta.checkout,
            voucher.paymentAttemptId,
          ),
        ),
      ).toEqual(cancelled);
      expect(komoju.calls.length).toBe(calls);

      // The page quotes again, and Kenta pays by card.
      const again = await requote(kenta.buyer, 2);
      expect(again.checkoutId).not.toBe(kenta.checkout.checkoutId);
      await readySession(
        startPayment(cafe, kenta.buyer, again, "kenta_card", "card"),
      );
      komoju.cardPayment("sess_fake_1", "captured");
      expect(
        await reconcile(cafe, kenta.buyer, again, "kenta_card"),
      ).toMatchObject({ state: "placed" });
      expect((await sales(cafe)).payments).toEqual([
        expect.objectContaining({ method: "card" }),
      ]);
      expect(await available(cafe)).toBe(stock - 2);
      evidence.changed = {
        cancel: cancelled.state,
        reason: "payment_cancelled",
        released: 2,
        paidBy: "card",
      };

      // 2. Lena paid at the store before she asked: the order is placed.
      const lena = await quoteTins(cafe, "lena", 1, later(cafe, 5 * DAY));
      const lenaVoucher = await readySession(
        startPayment(
          cafe,
          lena.buyer,
          lena.checkout,
          "lena_konbini",
          "konbini",
          LAWSON_PAYER,
        ),
      );
      if (lenaVoucher.session.kind !== "voucher") throw new Error("No voucher");
      const lenaPayment = lenaVoucher.session.providerSessionReference;
      komoju.capture(lenaPayment);
      const kept = await required(
        cancelPayment(
          cafe,
          lena.buyer,
          lena.checkout,
          lenaVoucher.paymentAttemptId,
        ),
      );
      expect(kept.state).toBe("placed");
      expect(komoju.payment(lenaPayment).status).toBe("captured");
      expect((await sales(cafe)).payments).toEqual([
        expect.objectContaining({ method: "card" }),
        expect.objectContaining({ method: "konbini" }),
      ]);
      evidence.alreadyPaid = kept.state;
      writeEvidence(
        "KOMOJU_METHOD_CHANGE_ARTIFACT_DIR",
        "komoju-method-change",
        evidence,
      );
    } finally {
      backend.close();
    }
  },
);

it(
  "keeps a voucher that KOMOJU could not cancel and that is paid later for staff",
  { timeout: 60_000 },
  async () => {
    const cafe = await startKomojuCafe(["card", "konbini"]);
    const { komoju, backend } = cafe;
    try {
      const stock = await available(cafe);
      const mio = await quoteTins(cafe, "mio", 1, later(cafe, 5 * DAY));
      const voucher = await readySession(
        startPayment(
          cafe,
          mio.buyer,
          mio.checkout,
          "mio_konbini",
          "konbini",
          LAWSON_PAYER,
        ),
      );
      // KOMOJU answers that it has no such payment.
      komoju.cancelFindsNothing = true;
      expect(
        await required(
          cancelPayment(
            cafe,
            mio.buyer,
            mio.checkout,
            voucher.paymentAttemptId,
          ),
        ),
      ).toMatchObject({ state: "cancelled" });
      expect(await available(cafe)).toBe(stock);

      // Mio pays the voucher the next day.
      cafe.advance(DAY);
      komoju.capture("pay_fake_1");
      expect(
        await notify(
          cafe,
          komoju.webhook("payment.captured", "pay_fake_1", WEBHOOK_SECRET),
        ),
      ).toEqual({ status: 200, body: { received: true, state: "unplaced" } });
      expect((await sales(cafe)).orders).toEqual([]);
      const unplaced = await required(
        backend.admin.listUnplacedCaptures(merchantId),
      );
      expect(unplaced.captures).toEqual([
        expect.objectContaining({
          paymentAttemptId: voucher.paymentAttemptId,
          providerPaymentReference: "pay_fake_1",
          reason: "checkout_expired",
          lifecycle: { state: "capture_unplaced" },
        }),
      ]);
      writeEvidence(
        "KOMOJU_METHOD_CHANGE_ARTIFACT_DIR",
        "komoju-method-change-unplaced",
        { unplaced: unplaced.captures.map((capture) => capture.reason) },
      );
    } finally {
      backend.close();
    }
  },
);
