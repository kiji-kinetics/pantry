import { expect, it } from "vitest";

import {
  buyerCheckout,
  endPayment,
  notifyKomoju,
  readPayment,
  refreshPayment,
  startCheckoutCafe,
  startMethod,
  startedMethod,
  type CheckoutCafe,
} from "./checkout-desk.ts";
import { merchantId, required } from "./journey-support.ts";
import { DAY, HOUR, MINUTE, available, later, sales } from "./komoju-desk.ts";

async function untilDue(
  cafe: CheckoutCafe,
  run: () => Promise<string | null>,
): Promise<number> {
  const from = Date.parse(cafe.now());
  for (;;) {
    const next = await run();
    if (next === null) throw new Error("No payment is due");
    const wait = Math.max(0, Date.parse(next) - Date.parse(cafe.now()));
    cafe.advance(wait);
    if (wait > DAY) return Date.parse(cafe.now()) - from;
  }
}

it(
  "ends at the provider what nobody may pay, and goes on after a start that made nothing",
  { timeout: 60_000 },
  async () => {
    const cafe = await startCheckoutCafe();
    const { komoju, backend } = cafe;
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

      const aya = await buyerCheckout(cafe, "aya", 1, pickup);
      const ayaCard = await startedMethod(cafe, aya, "card");
      cafe.advance(20 * MINUTE);
      await backend.runDueWork();
      expect(komoju.sessionStatus(ayaCard.reference)).toBe("cancelled");
      expect(await available(cafe)).toBe(stock);
      expect(await readPayment(cafe, aya)).toMatchObject({
        state: "ended",
        reason: "expired",
      });

      for (const lost of [0, 1]) {
        const dai = await buyerCheckout(cafe, `dai${lost}`, 1, pickup);
        komoju.duringNextPayment = async () => {
          const open = await readPayment(cafe, dai);
          if (open.state !== "paying") throw new Error(open.state);
          await required(endPayment(cafe, dai, open.paymentAttemptId));
          const card = await startedMethod(cafe, dai, "card");
          komoju.cardPayment(card.reference, "captured");
          await refreshPayment(cafe, dai, card.paymentAttemptId);
          komoju.loseCancels = lost;
        };
        expect(await startMethod(cafe, dai, "konbini")).toMatchObject({
          ok: false,
        });
        expect(await readPayment(cafe, dai)).toMatchObject({ state: "placed" });
        expect(komoju.all().at(-1)?.status).toBe("cancelled");
      }
      expect(await available(cafe)).toBe(stock - 2);
      expect((await sales(cafe)).orders).toHaveLength(2);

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
      expect(await available(cafe)).toBe(stock - 3);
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

      const hana = await buyerCheckout(cafe, "hana", 1, pickup);
      const held = await available(cafe);
      const hanaVoucher = await startedMethod(cafe, hana, "konbini");
      await required(endPayment(cafe, hana, hanaVoucher.paymentAttemptId));
      const hanaCard = await startedMethod(cafe, hana, "card");
      komoju.capture(hanaVoucher.reference);
      expect(await notifyKomoju(cafe, hanaVoucher.reference)).toBe(200);
      expect(await unplaced()).toMatchObject([
        { paymentAttemptId: hanaVoucher.paymentAttemptId },
      ]);
      expect(komoju.sessionStatus(hanaCard.reference)).toBe("cancelled");
      expect(await readPayment(cafe, hana)).toMatchObject({
        state: "ended",
        reason: "payment_received",
      });
      cafe.advance(20 * MINUTE);
      await backend.runDueWork();
      expect(await available(cafe)).toBe(held + 1 + 2);

      cafe.advance(4 * DAY);
      await backend.runDueWork();
      for (const fault of ["end", "read", "paid", "away"] as const) {
        const tins = await available(cafe);
        const orders = (await sales(cafe)).orders.length;
        const buyer = await buyerCheckout(
          cafe,
          `voucher_${fault}`,
          1,
          later(cafe, 8 * DAY),
        );
        const { reference } = await startedMethod(cafe, buyer, "konbini");
        const due = await untilDue(cafe, () => backend.runDueWork());
        expect(komoju.payment(reference).status).toBe("authorized");
        switch (fault) {
          case "away": {
            const since = Date.parse(cafe.now());
            komoju.down = true;
            while (Date.parse(cafe.now()) - since < DAY)
              cafe.advance(
                Date.parse(String(await backend.runDueWork())) -
                  Date.parse(cafe.now()),
              );
            komoju.down = false;
            komoju.loseCancels = 1;
            break;
          }
          case "end":
            komoju.loseCancels = 1;
            break;
          case "read":
            komoju.capture(reference);
            komoju.down = true;
            break;
          case "paid":
            komoju.beforeCancel = () => {
              komoju.capture(reference);
              komoju.downAfter = 1;
            };
        }
        const next = await backend.runDueWork();
        komoju.down = false;
        expect(due).toBeGreaterThan(DAY);
        expect(await available(cafe)).toBe(tins - 1);
        expect((await sales(cafe)).orders).toHaveLength(orders);
        expect(Date.parse(String(next)) - Date.parse(cafe.now())).toBe(MINUTE);
        cafe.advance(MINUTE);
        await backend.runDueWork();
        const isPaid = fault === "read" || fault === "paid";
        expect(komoju.payment(reference).status).toBe(
          isPaid ? "captured" : "cancelled",
        );
        expect(await available(cafe)).toBe(isPaid ? tins - 1 : tins);
        expect((await sales(cafe)).orders).toHaveLength(
          isPaid ? orders + 1 : orders,
        );
      }

      const tins = await available(cafe);
      const ren = await buyerCheckout(cafe, "ren", 1, later(cafe, 20 * DAY));
      const renVoucher = await startedMethod(cafe, ren, "konbini");
      await untilDue(cafe, () => backend.runDueWork());
      const dueAt = Date.parse(cafe.now());
      const isOver = () => Date.parse(cafe.now()) - dueAt > 5 * DAY;
      for (let pass = 1; ; pass += 1) {
        komoju.loseCancels = 1;
        komoju.down = pass % 2 === 0;
        const next = await backend.runDueWork();
        komoju.down = false;
        if ((await available(cafe)) === tins || isOver()) break;
        cafe.advance(Date.parse(String(next)) - Date.parse(cafe.now()));
      }
      komoju.loseCancels = 0;
      expect(await available(cafe)).toBe(tins);
      const heldFor = Date.parse(cafe.now()) - dueAt;
      expect(heldFor).toBeGreaterThanOrEqual(DAY);
      expect(heldFor).toBeLessThan(2 * DAY + HOUR);
      komoju.capture(renVoucher.reference);
      expect(await notifyKomoju(cafe, renVoucher.reference)).toBe(200);
      expect((await unplaced()).map((item) => item.paymentAttemptId)).toContain(
        renVoucher.paymentAttemptId,
      );
    } finally {
      backend.close();
    }
  },
);
