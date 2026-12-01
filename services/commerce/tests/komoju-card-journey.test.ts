// Plan 98 Slice 2, KOMOJU cards and reloads, on a fake KOMOJU that only
// answers and records calls (`fake-komoju.ts`), with Platform stopped.
//
// 6. A buyer pays by card in a KOMOJU session (KOMOJU Fields). A reload of
//    the page gets the same session. The first card fails: the tins stay
//    held while the quote lives. A second card in the same session is taken,
//    and KOMOJU's webhook places the order.
//    A konbini start whose answer is lost: the buyer's reload, with no payer
//    details, finds the voucher by `external_order_num`, and the alarm reads
//    it at its deadline. The buyer pays two days later, after KOMOJU forgot
//    the idempotency key, and KOMOJU made one payment only.
//
// Set KOMOJU_CARD_ARTIFACT_DIR to keep the evidence; it repeats byte for
// byte.
import { expect, it } from "vitest";

import { required, writeEvidence, type Evidence } from "./journey-support.ts";
import {
  DAY,
  HOUR,
  LAWSON_PAYER,
  MINUTE,
  PUBLISHABLE_KEY,
  WEBHOOK_SECRET,
  available,
  notify,
  quoteTins,
  readySession,
  sales,
  startKomojuCafe,
  startPayment,
} from "./komoju-desk.ts";

it(
  "keeps the holds after a failed KOMOJU card and places a later capture",
  { timeout: 60_000 },
  async () => {
    const cafe = await startKomojuCafe(["card", "konbini"]);
    const { komoju, backend } = cafe;
    const evidence: Evidence = {};
    try {
      const stock = await available(cafe);
      const { buyer, checkout } = await quoteTins(cafe, "iori", 2);
      const first = await readySession(
        startPayment(cafe, buyer, checkout, "iori_card"),
      );
      const expected = {
        kind: "embedded_public_session",
        providerSessionReference: "sess_fake_1",
        publicConfiguration: {
          provider: "komoju_online",
          publishableKey: PUBLISHABLE_KEY,
          sessionId: "sess_fake_1",
        },
        expiresAt: checkout.quote.expiresAt,
      };
      expect(first.session).toEqual(expected);

      // Iori reloads the page: the same session, nothing new at KOMOJU.
      cafe.advance(MINUTE);
      const reloaded = await readySession(
        startPayment(cafe, buyer, checkout, "iori_card"),
      );
      expect(reloaded.session).toEqual(expected);
      expect(komoju.posts("/sessions")).toBe(1);

      // The first card fails. KOMOJU says so at once, but the quote lives:
      // Iori may try another card, so the tins stay held.
      const failed = komoju.cardPayment("sess_fake_1", "failed");
      expect(
        await notify(
          cafe,
          komoju.webhook("payment.failed", failed, WEBHOOK_SECRET),
        ),
      ).toEqual({ status: 200, body: { received: true, state: "pending" } });
      expect(await backend.runDueWork()).toBe(checkout.quote.expiresAt);
      expect(await available(cafe)).toBe(stock - 2);

      // A second card in the same session is taken.
      cafe.advance(MINUTE);
      const paid = komoju.cardPayment("sess_fake_1", "captured");
      expect(
        await notify(
          cafe,
          komoju.webhook("payment.captured", paid, WEBHOOK_SECRET),
        ),
      ).toEqual({ status: 200, body: { received: true, state: "placed" } });
      const placed = await sales(cafe);
      expect(placed.orders).toHaveLength(1);
      expect(placed.payments).toEqual([
        expect.objectContaining({
          amount: checkout.quote.totals.total,
          lifecycle: expect.objectContaining({ state: "captured" }),
        }),
      ]);
      expect(await available(cafe)).toBe(stock - 2);
      expect(komoju.posts("/sessions")).toBe(1);
      evidence.card = {
        session: first.session,
        reload: "same session",
        failedCard: { held: 2 },
        laterCapture: "placed",
        sessionPosts: komoju.posts("/sessions"),
      };
      writeEvidence("KOMOJU_CARD_ARTIFACT_DIR", "komoju-card", evidence);
    } finally {
      backend.close();
    }
  },
);

it(
  "finds a voucher whose start answer was lost, and never makes a second one",
  { timeout: 60_000 },
  async () => {
    const cafe = await startKomojuCafe(["konbini"]);
    const { komoju, backend } = cafe;
    const evidence: Evidence = {};
    try {
      const pickupAt = new Date(Date.parse(cafe.now()) + 5 * DAY).toISOString();
      const { buyer, checkout } = await quoteTins(cafe, "jun", 1, pickupAt);

      // KOMOJU makes the voucher, but its answer is lost.
      komoju.loseNextAnswerOf = "/payments";
      const lost = await required(
        startPayment(
          cafe,
          buyer,
          checkout,
          "jun_konbini",
          "konbini",
          LAWSON_PAYER,
        ),
      );
      expect(lost.state).toBe("unavailable");
      expect(komoju.paymentsOf(paymentAttemptOf(komoju))).toHaveLength(1);

      // Jun reloads with no payer details: the voucher is found by the
      // attempt, and nothing new is made.
      cafe.advance(MINUTE);
      const found = await readySession(
        startPayment(cafe, buyer, checkout, "jun_konbini", "konbini"),
      );
      expect(found.session).toMatchObject({
        kind: "voucher",
        providerSessionReference: "pay_fake_1",
        codes: [{ stores: ["lawson"], paymentCode: "R0000000001" }],
      });
      expect(komoju.posts("/payments")).toBe(1);

      // The alarm reads the voucher when the quote expires and waits for its
      // deadline.
      cafe.advance(
        Date.parse(checkout.quote.expiresAt) - Date.parse(cafe.now()) + 1_000,
      );
      if (found.session.kind !== "voucher") throw new Error("No voucher");
      const due = new Date(
        Date.parse(found.session.payBy) + HOUR,
      ).toISOString();
      expect(await backend.runDueWork()).toBe(due);

      // Two days later, after KOMOJU forgot the idempotency key, Jun pays.
      cafe.advance(2 * DAY);
      komoju.capture("pay_fake_1");
      expect(
        await notify(
          cafe,
          komoju.webhook("payment.captured", "pay_fake_1", WEBHOOK_SECRET),
        ),
      ).toEqual({ status: 200, body: { received: true, state: "placed" } });
      expect((await sales(cafe)).orders).toHaveLength(1);
      expect(komoju.posts("/payments")).toBe(1);
      expect(komoju.paymentsOf(paymentAttemptOf(komoju))).toHaveLength(1);
      evidence.lostStart = {
        firstAnswer: lost.state,
        reload: found.session.kind,
        paymentPosts: komoju.posts("/payments"),
        komojuPayments: 1,
        order: "placed",
      };
      writeEvidence("KOMOJU_CARD_ARTIFACT_DIR", "komoju-lost-start", evidence);
    } finally {
      backend.close();
    }
  },
);

/** The attempt that KOMOJU's first payment names. */
function paymentAttemptOf(
  komoju: Awaited<ReturnType<typeof startKomojuCafe>>["komoju"],
): string {
  return komoju.payment("pay_fake_1").externalOrderNum;
}
