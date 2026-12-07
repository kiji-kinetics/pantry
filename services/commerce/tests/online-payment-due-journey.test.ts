// Refactor 15, refactor 10, on a fake KOMOJU that only answers and records
// calls (`fake-komoju.ts`), with Platform stopped.
//
// 1. A buyer's card is declined and the buyer leaves. KOMOJU's notification
//    arrives while the quote is live, so the tins stay held: the buyer may
//    still try another card. When the quote expires, the alarm reads the
//    session from KOMOJU, declines the payment and releases the tins, so
//    another buyer can buy them.
// 2. A buyer's first try fails and the checkout ends as declined. The buyer
//    then pays from an old tab, and KOMOJU takes the money. Commerce places
//    no order for an ended checkout, so the capture becomes a staff item with
//    the amount and KOMOJU's payment; staff record the refund once.
//
// Set ONLINE_PAYMENT_DUE_ARTIFACT_DIR to keep the evidence; it repeats byte
// for byte.
import { expect, it } from "vitest";

import {
  Buyer,
  CAFE_LOTS_EXPIRE,
  merchantId,
  required,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import {
  MINUTE,
  SENCHA,
  WEBHOOK_SECRET,
  admin,
  available,
  notify,
  quoteTins,
  readySession,
  reconcile,
  startKomojuCafe,
  startPayment,
} from "./komoju-desk.ts";

it(
  "releases the holds of a declined card when the buyer does not come back",
  { timeout: 60_000 },
  async () => {
    const cafe = await startKomojuCafe(["card"]);
    const { komoju, backend } = cafe;
    const evidence: Evidence = {};
    try {
      const stock = await available(cafe);
      const { buyer: ana, checkout } = await quoteTins(cafe, "due_ana", 2);
      const session = await readySession(
        startPayment(cafe, ana, checkout, "due_ana"),
      );
      expect(await available(cafe)).toBe(stock - 2);

      // Ana's bank declines the card. KOMOJU tells Commerce at once, but the
      // quote is live: Ana may still try another card, so the tins stay held.
      const declinedCard = komoju.cardPayment(
        session.session.providerSessionReference,
        "failed",
      );
      const failed = await notify(
        cafe,
        komoju.webhook("payment.failed", declinedCard, WEBHOOK_SECRET),
      );
      expect(failed.status).toBe(200);
      expect(await backend.runDueWork()).toBe(checkout.quote.expiresAt);
      expect(await available(cafe)).toBe(stock - 2);
      evidence.whileQuoteLive = { notification: 200, held: 2 };

      // Ana does not come back. After the quote expires, the alarm reads the
      // session from KOMOJU, declines the payment and releases the tins.
      cafe.advance(
        Date.parse(checkout.quote.expiresAt) + 1_000 - Date.parse(cafe.now()),
      );
      await backend.runDueWork();
      expect(await available(cafe)).toBe(stock);
      expect(await backend.runDueWork()).toBe(CAFE_LOTS_EXPIRE);
      evidence.afterDueTime = { held: 0, nextDue: CAFE_LOTS_EXPIRE };

      // Ana's own page now reads the decline, and Ben can buy the tins.
      const read = await reconcile(cafe, ana, checkout, "due_ana");
      expect(read).toMatchObject({
        state: "declined",
        reasonCode: "payment_method_required",
      });
      const ben = await Buyer.start(backend.buyer, "due_ben");
      await ben.quote([{ ...SENCHA, quantity: stock }]);
      expect(await available(cafe)).toBe(0);
      evidence.buyerRead = { state: read.state };
      evidence.nextBuyer = { quotedTins: stock };
      writeEvidence(
        "ONLINE_PAYMENT_DUE_ARTIFACT_DIR",
        "online-payment-due-decline",
        evidence,
      );
    } finally {
      backend.close();
    }
  },
);

it(
  "keeps a capture with no order as a staff item until staff record the refund",
  { timeout: 60_000 },
  async () => {
    const cafe = await startKomojuCafe(["card"]);
    const { komoju, backend } = cafe;
    const evidence: Evidence = {};
    try {
      const stock = await available(cafe);
      const { buyer: cai, checkout } = await quoteTins(cafe, "due_cai", 1);
      const session = await readySession(
        startPayment(cafe, cai, checkout, "due_cai"),
      );

      // Cai's first try fails, and Cai's page reads the decline: the
      // checkout ends and the tin goes back.
      cafe.advance(MINUTE);
      const declined = await reconcile(cafe, cai, checkout, "due_cai");
      expect(declined.state).toBe("declined");
      expect(await available(cafe)).toBe(stock);

      // Cai then pays from an old tab, and KOMOJU takes the money.
      cafe.advance(MINUTE);
      const paymentId = komoju.cardPayment(
        session.session.providerSessionReference,
        "captured",
      );
      const captured = komoju.webhook(
        "payment.captured",
        paymentId,
        WEBHOOK_SECRET,
      );
      expect((await notify(cafe, captured)).status).toBe(200);
      expect((await notify(cafe, captured)).status).toBe(200);
      const snapshot = await required(backend.admin.readSnapshot(merchantId));
      expect(snapshot.resources.orders).toHaveLength(0);
      expect(await available(cafe)).toBe(stock);

      // Staff see one item with the amount and KOMOJU's payment.
      const open = await admin(backend, "GET", "unplaced-captures");
      expect(open.status).toBe(200);
      expect(open.body).toMatchObject({
        schemaVersion: "commerce.unplaced-captures.v1",
        captures: [
          {
            checkoutId: checkout.checkoutId,
            revision: 1,
            amount: checkout.quote.totals.total,
            providerPaymentReference: paymentId,
            reason: "checkout_expired",
            lifecycle: { state: "capture_unplaced" },
          },
        ],
      });
      const [item] = (open.body as { captures: { paymentAttemptId: string }[] })
        .captures;
      if (item === undefined) throw new Error("No staff item");
      evidence.staffItem = {
        orders: 0,
        items: 1,
        reason: "checkout_expired",
        amount: checkout.quote.totals.total,
      };

      // Staff refund Cai in KOMOJU and record it. A second record of the same
      // item is refused, and the alarm has nothing left to do.
      cafe.advance(MINUTE);
      const resolution = `unplaced-captures/${item.paymentAttemptId}/resolution`;
      const resolved = await admin(backend, "POST", resolution, {
        schemaVersion: "commerce.resolve-unplaced-capture.v1",
        expectedRevision: 1,
        resolution: "refunded",
        note: "Refunded on the KOMOJU dashboard",
      });
      expect(resolved.status).toBe(200);
      expect(resolved.body).toMatchObject({
        revision: 2,
        lifecycle: {
          state: "resolved",
          resolution: "refunded",
          resolvedAt: cafe.now(),
        },
      });
      const again = await admin(backend, "POST", resolution, {
        schemaVersion: "commerce.resolve-unplaced-capture.v1",
        expectedRevision: 2,
        resolution: "placed_by_hand",
      });
      expect(again).toMatchObject({
        status: 409,
        body: {
          error: {
            code: "invalid_transition",
            machine: "unplaced_capture",
            state: "resolved",
            event: "resolve",
          },
        },
      });
      expect((await notify(cafe, captured)).status).toBe(200);
      const after = await admin(backend, "GET", "unplaced-captures");
      expect((after.body as { captures: unknown[] }).captures).toHaveLength(1);
      expect(await backend.runDueWork()).toBe(CAFE_LOTS_EXPIRE);
      evidence.resolved = {
        resolution: "refunded",
        secondResolve: 409,
        items: 1,
      };
      writeEvidence(
        "ONLINE_PAYMENT_DUE_ARTIFACT_DIR",
        "online-payment-due-unplaced",
        evidence,
      );
    } finally {
      backend.close();
    }
  },
);
