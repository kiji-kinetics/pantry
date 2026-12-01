// Plan 98: a payment that nobody may pay any more ends at its provider, and a
// payment that the provider did not make stops nobody. Stripe and KOMOJU only
// record calls and answer them.
//
// 1. Aya leaves card fields open. At the quote's end Stripe ends the payment
//    first, and then her tins go back: her late press is refused. Ben's end gets
//    no answer, so his tins stay until Stripe answers. Cho's bank approves in
//    the last second, so she gets her order.
// 2. Dai starts a voucher in one tab, and KOMOJU is slow. In another tab he
//    takes his card and pays. The voucher that KOMOJU then makes is cancelled,
//    also when the first cancel gets no answer.
// 3. KOMOJU refuses Emi's details: the checkout is open at once, with her tins,
//    and the next try works. KOMOJU does not answer Fay: she takes her card.
// 4. The answer to the cancel of Gen's voucher is lost. He takes his card, and
//    the voucher is no failed payment.
// 5. Hana's ended voucher is paid at the store after all while her card fields
//    are open. Staff get the money, the card ends, and she cannot pay again.
// 6. The café links another Stripe account while Ito has card fields open. The
//    payment ends on the account that it was made on.
// 7. Stripe never ends Jun's payment. The café does not ask each minute, and
//    after a day the tins go back. Money that comes then is a staff item.
import { expect, it } from "vitest";

import {
  buyerCheckout,
  endPayment,
  notifyKomoju,
  notifyStripe,
  readPayment,
  refreshPayment,
  startCheckoutCafe,
  startMethod,
  startedMethod,
} from "./checkout-desk.ts";
import { merchantId, required } from "./journey-support.ts";
import {
  BINDING,
  DAY,
  HOUR,
  MINUTE,
  admin,
  available,
  later,
  sales,
} from "./komoju-desk.ts";

it(
  "ends at the provider what nobody may pay, and goes on after a start that made nothing",
  { timeout: 60_000 },
  async () => {
    const cafe = await startCheckoutCafe();
    const { stripe, komoju, backend } = cafe;
    const status = (intent: string) => stripe.intentObject(intent).status;
    const failures = async () =>
      (
        await required(
          backend.admin.readFailedPayments(merchantId, {
            start: later(cafe, -DAY),
            end: later(cafe, DAY),
          }),
        )
      ).steps.map(({ method, reasonCode }) => [method, reasonCode]);
    const unplaced = async () =>
      (await required(backend.admin.listUnplacedCaptures(merchantId))).captures;
    try {
      const pickup = later(cafe, 5 * DAY);
      const stock = await available(cafe);

      // 1. Aya, Ben and Cho.
      const aya = await buyerCheckout(cafe, "aya", 1, pickup);
      const ayaCard = await startedMethod(cafe, aya, "card");
      cafe.advance(20 * MINUTE);
      await backend.runDueWork();
      expect(status(ayaCard.reference)).toBe("canceled");
      expect(await available(cafe)).toBe(stock);
      // She entered no card, so she does not read that one was declined.
      expect(await readPayment(cafe, aya)).toMatchObject({
        state: "ended",
        reason: "expired",
      });

      const ben = await buyerCheckout(cafe, "ben", 1, pickup);
      const benCard = await startedMethod(cafe, ben, "card");
      cafe.advance(20 * MINUTE);
      // Stripe answers the read of the payment, and not its end.
      stripe.cancelDown = true;
      await backend.runDueWork();
      expect(status(benCard.reference)).toBe("requires_payment_method");
      expect(await available(cafe)).toBe(stock - 1);
      stripe.cancelDown = false;
      cafe.advance(20 * MINUTE);
      await backend.runDueWork();
      expect(status(benCard.reference)).toBe("canceled");
      expect(await available(cafe)).toBe(stock);

      const cho = await buyerCheckout(cafe, "cho", 1, pickup);
      const choCard = await startedMethod(cafe, cho, "card");
      stripe.challenge(choCard.reference);
      cafe.advance(2 * HOUR);
      // The bank approves after the engine read the payment.
      stripe.beforeCancel = () => stripe.succeed(choCard.reference);
      await backend.runDueWork();
      expect((await sales(cafe)).orders).toHaveLength(1);
      expect(await unplaced()).toEqual([]);
      expect(await available(cafe)).toBe(stock - 1);

      // 2. Dai, two times: the second time, the cancel gets no answer at first.
      for (const lost of [0, 1]) {
        const dai = await buyerCheckout(cafe, `dai${lost}`, 1, pickup);
        komoju.duringNextPayment = async () => {
          const open = await readPayment(cafe, dai);
          if (open.state !== "paying") throw new Error(open.state);
          await required(endPayment(cafe, dai, open.paymentAttemptId));
          const card = await startedMethod(cafe, dai, "card");
          stripe.succeed(card.reference);
          await refreshPayment(cafe, dai, card.paymentAttemptId);
          komoju.loseCancels = lost;
        };
        expect(await startMethod(cafe, dai, "konbini")).toMatchObject({
          ok: false,
        });
        expect(await readPayment(cafe, dai)).toMatchObject({ state: "placed" });
        expect(komoju.all().at(-1)?.status).toBe("cancelled");
      }
      expect(await available(cafe)).toBe(stock - 3);
      expect((await sales(cafe)).orders).toHaveLength(3);

      // 3. Emi and Fay.
      const emi = await buyerCheckout(cafe, "emi", 1, pickup);
      komoju.refuseNextPayment = true;
      expect(await startMethod(cafe, emi, "konbini")).toMatchObject({
        ok: false,
        error: {
          kind: "rejected",
          error: { field: "buyerCheckout.paymentStart" },
        },
      });
      expect(await readPayment(cafe, emi)).toMatchObject({ state: "open" });
      expect(await available(cafe)).toBe(stock - 4);
      const emiVoucher = await startedMethod(cafe, emi, "konbini");
      expect(komoju.payment(emiVoucher.reference).status).toBe("authorized");
      expect(await failures()).toContainEqual([
        "konbini",
        "payment_start_refused",
      ]);

      const fay = await buyerCheckout(cafe, "fay", 1, pickup);
      komoju.down = true;
      expect(await startMethod(cafe, fay, "konbini")).toMatchObject({
        ok: true,
        value: { state: "unavailable" },
      });
      const stuck = await readPayment(cafe, fay);
      if (stuck.state !== "paying") throw new Error(stuck.state);
      expect(
        await required(endPayment(cafe, fay, stuck.paymentAttemptId)),
      ).toMatchObject({ state: "unavailable" });
      komoju.down = false;
      expect(
        await required(endPayment(cafe, fay, stuck.paymentAttemptId)),
      ).toMatchObject({ state: "cancelled" });
      await startedMethod(cafe, fay, "card");

      // 4. Gen.
      const gen = await buyerCheckout(cafe, "gen", 1, pickup);
      const genVoucher = await startedMethod(cafe, gen, "konbini");
      const before = (await failures()).length;
      komoju.loseNextAnswerOf = `/payments/${genVoucher.reference}/cancel`;
      expect(
        await required(endPayment(cafe, gen, genVoucher.paymentAttemptId)),
      ).toMatchObject({ state: "unavailable" });
      expect(
        await refreshPayment(cafe, gen, genVoucher.paymentAttemptId),
      ).toMatchObject({ answer: "ended", payment: { state: "open" } });
      await startedMethod(cafe, gen, "card");
      expect(await failures()).toHaveLength(before);

      // 5. Hana.
      const hana = await buyerCheckout(cafe, "hana", 1, pickup);
      const held = await available(cafe);
      const hanaVoucher = await startedMethod(cafe, hana, "konbini");
      await required(endPayment(cafe, hana, hanaVoucher.paymentAttemptId));
      const hanaCard = await startedMethod(cafe, hana, "card");
      komoju.capture(hanaVoucher.reference);
      // Stripe does not answer the first time that the card ends.
      stripe.beforeCancel = () => {
        stripe.cancelDown = true;
        stripe.beforeCancel = () => {
          stripe.cancelDown = false;
        };
      };
      expect(await notifyKomoju(cafe, hanaVoucher.reference)).toBe(200);
      expect(await unplaced()).toMatchObject([
        { paymentAttemptId: hanaVoucher.paymentAttemptId },
      ]);
      expect(status(hanaCard.reference)).toBe("canceled");
      expect(await readPayment(cafe, hana)).toMatchObject({
        state: "ended",
        reason: "payment_received",
      });
      cafe.advance(20 * MINUTE);
      await backend.runDueWork();
      expect(await available(cafe)).toBe(held + 1 + 2);

      // 6. Ito.
      const ito = await buyerCheckout(cafe, "ito", 1, pickup);
      const itoCard = await startedMethod(cafe, ito, "card");
      stripe.connect("acct_another");
      expect(
        (
          await admin(backend, "PUT", "payment-accounts/stripe", {
            paymentProviderBindingId: BINDING,
            accountId: "acct_another",
          })
        ).status,
      ).toBe(200);
      expect(
        await required(endPayment(cafe, ito, itoCard.paymentAttemptId)),
      ).toMatchObject({ state: "cancelled" });
      expect(status(itoCard.reference)).toBe("canceled");
      expect(await readPayment(cafe, ito)).toMatchObject({ state: "open" });
      expect(await notifyStripe(cafe, itoCard.reference)).toBe(200);
      expect((await sales(cafe)).orders).toHaveLength(3);

      // 7. Jun.
      cafe.advance(30 * MINUTE);
      await backend.runDueWork();
      const free = await available(cafe);
      const jun = await buyerCheckout(cafe, "jun", 1, pickup);
      const junCard = await startedMethod(cafe, jun, "card");
      const ends = () =>
        stripe.calls.filter(({ path }) =>
          path.endsWith(`${junCard.reference}/cancel`),
        ).length;
      stripe.cancelDown = true;
      const opened = Date.parse(cafe.now());
      const waited = () => Date.parse(cafe.now()) - opened;
      while ((await available(cafe)) < free && waited() < 2 * DAY) {
        const next = await backend.runDueWork();
        if (next === null) break;
        if ((await available(cafe)) < free)
          cafe.advance(Math.max(0, Date.parse(next) - Date.parse(cafe.now())));
      }
      stripe.cancelDown = false;
      expect(await available(cafe)).toBe(free);
      expect(waited()).toBeGreaterThan(DAY);
      expect(waited()).toBeLessThan(DAY + HOUR);
      expect(ends()).toBeGreaterThan(5);
      expect(ends()).toBeLessThan(20);
      stripe.succeed(junCard.reference);
      expect(await notifyStripe(cafe, junCard.reference)).toBe(200);
      expect((await unplaced()).map((item) => item.paymentAttemptId)).toContain(
        junCard.paymentAttemptId,
      );
      expect((await sales(cafe)).orders).toHaveLength(3);
    } finally {
      backend.close();
    }
  },
);
