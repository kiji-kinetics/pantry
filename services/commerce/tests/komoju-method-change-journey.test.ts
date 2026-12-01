// Plan 98 Slice 3, a change of method, on a fake KOMOJU that only answers and
// records calls (`fake-komoju.ts`), with Platform stopped.
//
// 1. Kenta has a Lawson voucher and chooses to pay by card instead. Commerce
//    asks KOMOJU to cancel the voucher; the attempt ends as
//    `payment_method_changed`, and the same checkout is quoted again and keeps
//    its tins. A repeat asks KOMOJU nothing. Kenta pays by card. The voucher
//    that ended is not a failed payment.
// 2. Lena paid her voucher at the store a moment before she asked to change.
//    KOMOJU refuses the cancel of a paid payment, so Commerce takes the
//    payment as usual and places the order.
// 3. Rio asks a day later, when the quote has ended and the alarm has read
//    the voucher. The checkout ends and the tins go back.
// 4. KOMOJU does not find Mio's voucher to cancel, so the payment ends and Mio
//    pays by card. The voucher was alive after all and Mio pays it later: the
//    money has no order, and staff see an unplaced capture. The buyer of a
//    second such checkout cannot pay again while staff have the money.
//
// Set KOMOJU_METHOD_CHANGE_ARTIFACT_DIR to keep the evidence; it repeats byte
// for byte.
import { expect, it } from "vitest";

import {
  NOW,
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
      // The same checkout is quoted again, and nobody else gets the tins.
      expect(await available(cafe)).toBe(stock - 2);
      const open = await required(
        backend.buyer.readCheckoutPayment(
          merchantId,
          STOREFRONT,
          kenta.checkout.checkoutId,
          kenta.buyer.token,
        ),
      );
      if (open.state !== "open") throw new Error(`Payment is ${open.state}`);
      expect(open.checkoutRevision).toBeGreaterThan(kenta.checkout.revision);
      expect(open.quoteDigest).not.toBe(kenta.checkout.quote.quoteDigest);
      expect(open.methods).toEqual([
        { method: "card", provider: "komoju_online" },
        { method: "konbini", provider: "komoju_online" },
        { method: "bank_transfer", provider: "komoju_online" },
      ]);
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

      // The quote of the payment that ended cannot start another one.
      expect(
        await startPayment(
          cafe,
          kenta.buyer,
          kenta.checkout,
          "kenta_old",
          "card",
        ),
      ).toMatchObject({ ok: false });
      const again = {
        ...kenta.checkout,
        revision: open.checkoutRevision,
        quote: { ...kenta.checkout.quote, quoteDigest: open.quoteDigest },
      };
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
      const day = { start: NOW, end: later(cafe, DAY) };
      const failed = await required(
        backend.admin.readFailedPayments(merchantId, day),
      );
      expect(failed.steps).toEqual([]);
      evidence.changed = {
        cancel: cancelled.state,
        reason: "payment_method_changed",
        held: 2,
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

      // 3. Rio asks a day later: the quote has ended.
      const rio = await quoteTins(cafe, "rio", 1, later(cafe, 5 * DAY));
      const rioVoucher = await readySession(
        startPayment(
          cafe,
          rio.buyer,
          rio.checkout,
          "rio_konbini",
          "konbini",
          LAWSON_PAYER,
        ),
      );
      const held = await available(cafe);
      cafe.advance(20 * MINUTE);
      await backend.runDueWork();
      expect(
        (await required(backend.admin.readPayments(merchantId, day))).waiting,
      ).toEqual([
        expect.objectContaining({
          paymentAttemptId: rioVoucher.paymentAttemptId,
          payBy: expect.any(String),
        }),
      ]);
      expect(
        await required(
          cancelPayment(
            cafe,
            rio.buyer,
            rio.checkout,
            rioVoucher.paymentAttemptId,
          ),
        ),
      ).toMatchObject({ state: "cancelled" });
      expect(await available(cafe)).toBe(held + 1);
      expect(
        await required(
          backend.buyer.readCheckoutPayment(
            merchantId,
            STOREFRONT,
            rio.checkout.checkoutId,
            rio.buyer.token,
          ),
        ),
      ).toMatchObject({ state: "ended", reason: "declined" });
      evidence.afterTheQuote = "ended";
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
      // Mio pays by card on the same checkout.
      const open = await required(
        backend.buyer.readCheckoutPayment(
          merchantId,
          STOREFRONT,
          mio.checkout.checkoutId,
          mio.buyer.token,
        ),
      );
      if (open.state !== "open") throw new Error(`Payment is ${open.state}`);
      const again = {
        ...mio.checkout,
        revision: open.checkoutRevision,
        quote: { ...mio.checkout.quote, quoteDigest: open.quoteDigest },
      };
      await readySession(
        startPayment(cafe, mio.buyer, again, "mio_card", "card"),
      );
      komoju.cardPayment("sess_fake_1", "captured");
      expect(await reconcile(cafe, mio.buyer, again, "mio_card")).toMatchObject(
        { state: "placed" },
      );
      expect(await available(cafe)).toBe(stock - 1);

      // Nana's voucher is the same, and she did not pay another way yet.
      const nana = await quoteTins(cafe, "nana", 1, later(cafe, 5 * DAY));
      const nanaVoucher = await readySession(
        startPayment(
          cafe,
          nana.buyer,
          nana.checkout,
          "nana_konbini",
          "konbini",
          LAWSON_PAYER,
        ),
      );
      if (nanaVoucher.session.kind !== "voucher") throw new Error("No voucher");
      await required(
        cancelPayment(
          cafe,
          nana.buyer,
          nana.checkout,
          nanaVoucher.paymentAttemptId,
        ),
      );
      komoju.capture(nanaVoucher.session.providerSessionReference);
      expect(
        await notify(
          cafe,
          komoju.webhook(
            "payment.captured",
            nanaVoucher.session.providerSessionReference,
            WEBHOOK_SECRET,
          ),
        ),
      ).toEqual({ status: 200, body: { received: true, state: "unplaced" } });
      const nanaPayment = await required(
        backend.buyer.readCheckoutPayment(
          merchantId,
          STOREFRONT,
          nana.checkout.checkoutId,
          nana.buyer.token,
        ),
      );
      expect(nanaPayment).toMatchObject({
        state: "ended",
        reason: "payment_received",
      });

      // Mio pays the voucher the next day: the order has its card payment.
      cafe.advance(DAY);
      komoju.capture("pay_fake_1");
      expect(
        await notify(
          cafe,
          komoju.webhook("payment.captured", "pay_fake_1", WEBHOOK_SECRET),
        ),
      ).toEqual({ status: 200, body: { received: true, state: "unplaced" } });
      expect((await sales(cafe)).payments).toEqual([
        expect.objectContaining({ method: "card" }),
      ]);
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
        expect.objectContaining({
          paymentAttemptId: nanaVoucher.paymentAttemptId,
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
