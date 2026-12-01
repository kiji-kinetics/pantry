// Plan 98 Slice 2, on a fake KOMOJU that only answers and records calls
// (`fake-komoju.ts`), with Platform stopped. A café takes KOMOJU with its own
// keys.
//
// 1. A buyer picks konbini at Lawson and gets a voucher with its codes and
//    deadline. The quote expires, and the tins stay held. Two days later the
//    buyer pays at the store: KOMOJU's signed webhook places the order. A
//    repeated webhook changes nothing, and a webhook with a bad signature is
//    refused. A 7-Eleven voucher shows no codes, only KOMOJU's page.
// 2. Nobody pays a voucher. An hour after its deadline the alarm reads it,
//    declines the payment and releases the tins, so another buyer can buy
//    them. A capture that KOMOJU reports after that is a staff item.
// 3. A pickup that is ready in less than a day refuses konbini before any
//    call to KOMOJU, and the buyer still pays by card. A pickup that is ready
//    in a day and a half gets a voucher that is due before it.
//
// Set KOMOJU_KONBINI_ARTIFACT_DIR to keep the evidence; it repeats byte for
// byte.
import { existsSync, readFileSync } from "node:fs";

import { expect, it } from "vitest";

import {
  CAFE_LOTS_EXPIRE,
  writeEvidence,
  type Evidence,
  type Quoted,
} from "./journey-support.ts";
import {
  DAY,
  HOUR,
  LAWSON_PAYER,
  PUBLISHABLE_KEY,
  SECRET_KEY,
  WEBHOOK_SECRET,
  admin,
  available,
  notify,
  quoteTins,
  readySession,
  sales,
  startKomojuCafe,
  startPayment,
} from "./komoju-desk.ts";

const METHODS = ["card", "konbini", "bank_transfer", "paypay"] as const;

it(
  "places a konbini order when the buyer pays two days later",
  { timeout: 60_000 },
  async () => {
    const cafe = await startKomojuCafe(METHODS);
    const { komoju, backend } = cafe;
    const evidence: Evidence = {};
    try {
      const stock = await available(cafe);
      const pickupAt = later(cafe.now(), 5 * DAY);
      const { buyer, checkout } = await quoteTins(cafe, "aiko", 2, pickupAt);
      const started = await readySession(
        startPayment(
          cafe,
          buyer,
          checkout,
          "aiko_konbini",
          "konbini",
          LAWSON_PAYER,
        ),
      );
      const payBy = later(cafe.now(), 3 * DAY);
      expect(started.session).toEqual({
        kind: "voucher",
        providerSessionReference: "pay_fake_1",
        payBy,
        instructionsUrl: "https://komoju.test/instructions/1",
        codes: [
          {
            stores: ["lawson"],
            paymentCode: "R0000000001",
            confirmationCode: "C000001",
          },
        ],
      });
      // Commerce looked for an earlier payment of the attempt, then made
      // one. KOMOJU got the payer and the merchant's own key; Commerce kept
      // neither the payer's details nor the key in its database.
      expect(komoju.calls).toEqual([
        {
          method: "GET",
          path: "/payments",
          secretKey: SECRET_KEY,
          idempotencyKey: null,
        },
        {
          method: "POST",
          path: "/payments",
          secretKey: SECRET_KEY,
          idempotencyKey: expect.stringMatching(/^commerce_/u),
        },
      ]);
      expect(
        databaseHolds(backend.databasePath, LAWSON_PAYER.email ?? ""),
      ).toBe(false);
      expect(databaseHolds(backend.databasePath, SECRET_KEY)).toBe(false);
      expect(databaseHolds(backend.databasePath, PUBLISHABLE_KEY)).toBe(true);
      expect(await available(cafe)).toBe(stock - 2);
      evidence.voucher = { session: started.session, held: 2 };

      // The quote expires. The alarm reads the voucher once and waits for
      // its deadline: the tins stay held.
      cafe.advance(
        Date.parse(checkout.quote.expiresAt) - Date.parse(cafe.now()) + 1_000,
      );
      const due = later(payBy, HOUR);
      expect(await backend.runDueWork()).toBe(due);
      expect(await backend.runDueWork()).toBe(due);
      expect(await available(cafe)).toBe(stock - 2);
      expect(
        komoju.calls.filter((call) => call.path === "/payments/pay_fake_1"),
      ).toHaveLength(1);
      evidence.afterQuote = { held: 2, nextRead: due };

      // Two days later Aiko pays at Lawson. KOMOJU's webhook places the
      // order, before the voucher's deadline.
      cafe.advance(2 * DAY);
      komoju.capture("pay_fake_1");
      const paid = komoju.webhook(
        "payment.captured",
        "pay_fake_1",
        WEBHOOK_SECRET,
      );
      expect(await notify(cafe, paid)).toEqual({
        status: 200,
        body: { received: true, state: "placed" },
      });
      const placed = await sales(cafe);
      expect(placed.orders).toHaveLength(1);
      expect(placed.payments).toEqual([
        expect.objectContaining({
          amount: checkout.quote.totals.total,
          lifecycle: expect.objectContaining({ state: "captured" }),
        }),
      ]);
      expect(await available(cafe)).toBe(stock - 2);

      // A repeated webhook changes nothing; a forged one is refused.
      expect(await notify(cafe, paid)).toEqual({
        status: 200,
        body: { received: true, state: "placed" },
      });
      const forged = await notify(cafe, {
        body: paid.body,
        signature: "0".repeat(64),
      });
      expect(forged.status).toBe(400);
      expect((await sales(cafe)).orders).toHaveLength(1);
      expect(await backend.runDueWork()).toBe(CAFE_LOTS_EXPIRE);
      evidence.paid = {
        orders: 1,
        payment: "captured",
        repeated: "placed",
        forged: forged.status,
      };

      // A 7-Eleven voucher has no codes: the buyer uses KOMOJU's page.
      const seven = await quoteTins(cafe, "ben", 1, later(cafe.now(), 5 * DAY));
      const sevenSession = await readySession(
        startPayment(
          cafe,
          seven.buyer,
          seven.checkout,
          "ben_konbini",
          "konbini",
          {
            konbiniStore: "seven_eleven",
            email: "ben@example.test",
          },
        ),
      );
      expect(sevenSession.session).toMatchObject({
        kind: "voucher",
        instructionsUrl: "https://komoju.test/instructions/2",
        codes: [
          {
            stores: ["seven_eleven"],
            paymentCode: null,
            confirmationCode: null,
          },
        ],
      });
      evidence.sevenEleven = sevenSession.session;
      writeEvidence(
        "KOMOJU_KONBINI_ARTIFACT_DIR",
        "komoju-konbini-paid",
        evidence,
      );
    } finally {
      backend.close();
    }
  },
);

it(
  "releases the tins an hour after an unpaid voucher's deadline",
  { timeout: 60_000 },
  async () => {
    const cafe = await startKomojuCafe(METHODS);
    const { komoju, backend } = cafe;
    const evidence: Evidence = {};
    try {
      const stock = await available(cafe);
      const { buyer, checkout } = await quoteTins(
        cafe,
        "chie",
        3,
        later(cafe.now(), 5 * DAY),
      );
      const started = await readySession(
        startPayment(
          cafe,
          buyer,
          checkout,
          "chie_konbini",
          "konbini",
          LAWSON_PAYER,
        ),
      );
      if (started.session.kind !== "voucher") throw new Error("No voucher");
      const due = later(started.session.payBy, HOUR);
      cafe.advance(
        Date.parse(checkout.quote.expiresAt) - Date.parse(cafe.now()) + 1_000,
      );
      expect(await backend.runDueWork()).toBe(due);

      // KOMOJU ends the voucher at its deadline. Commerce does not read it
      // again before the hour after.
      cafe.advance(Date.parse(started.session.payBy) - Date.parse(cafe.now()));
      komoju.expire("pay_fake_1");
      const readsBefore = komoju.calls.length;
      expect(await backend.runDueWork()).toBe(due);
      expect(komoju.calls.length).toBe(readsBefore);
      expect(await available(cafe)).toBe(stock - 3);

      cafe.advance(HOUR);
      expect(await backend.runDueWork()).toBe(CAFE_LOTS_EXPIRE);
      expect(await available(cafe)).toBe(stock);
      expect((await sales(cafe)).orders).toHaveLength(0);
      evidence.expired = {
        released: 3,
        reads: komoju.calls.filter((call) => call.method === "GET").length,
      };

      // Another buyer can buy every tin.
      await quoteTins(cafe, "dai", stock);
      expect(await available(cafe)).toBe(0);

      // KOMOJU reports money for the ended voucher after all: staff see it.
      cafe.advance(HOUR);
      komoju.capture("pay_fake_1");
      expect(
        await notify(
          cafe,
          komoju.webhook("payment.captured", "pay_fake_1", WEBHOOK_SECRET),
        ),
      ).toEqual({ status: 200, body: { received: true, state: "unplaced" } });
      const items = await admin(backend, "GET", "unplaced-captures");
      expect(items.body).toMatchObject({
        captures: [
          {
            checkoutId: checkout.checkoutId,
            amount: checkout.quote.totals.total,
            providerPaymentReference: "pay_fake_1",
            reason: "checkout_expired",
            lifecycle: { state: "capture_unplaced" },
          },
        ],
      });
      expect((await sales(cafe)).orders).toHaveLength(0);
      evidence.lateCapture = { item: "checkout_expired", orders: 0 };
      writeEvidence(
        "KOMOJU_KONBINI_ARTIFACT_DIR",
        "komoju-konbini-expired",
        evidence,
      );
    } finally {
      backend.close();
    }
  },
);

it(
  "keeps a voucher's deadline before the pickup that it promises",
  { timeout: 60_000 },
  async () => {
    const cafe = await startKomojuCafe(METHODS, 3);
    const { komoju, backend } = cafe;
    const evidence: Evidence = {};
    try {
      // The pickup is ready within the hour: konbini cannot wait for it.
      const soon = await quoteTins(cafe, "eri", 1);
      const readyAt = pickupReadyAt(soon.checkout);
      expect(Date.parse(readyAt) - Date.parse(cafe.now())).toBeLessThan(DAY);
      const refused = await startPayment(
        cafe,
        soon.buyer,
        soon.checkout,
        "eri_payment",
        "konbini",
        LAWSON_PAYER,
      );
      expect(refused.ok ? null : refused.error).toMatchObject({
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.paymentMethod.pickupTooSoon",
        },
      });
      expect(komoju.calls).toHaveLength(0);

      // A card still works, under the same key.
      const card = await readySession(
        startPayment(cafe, soon.buyer, soon.checkout, "eri_payment", "card"),
      );
      expect(card.session).toEqual({
        kind: "embedded_public_session",
        providerSessionReference: "sess_fake_1",
        publicConfiguration: {
          provider: "komoju_online",
          publishableKey: PUBLISHABLE_KEY,
          sessionId: "sess_fake_1",
        },
        expiresAt: soon.checkout.quote.expiresAt,
      });
      evidence.soon = {
        konbini: "refused",
        komojuCallsBefore: 0,
        card: "ready",
      };

      // A pickup a day and a half away: the voucher is due in one day, not
      // in the account's three, so the order never promises a passed time.
      const tomorrow = await quoteTins(
        cafe,
        "fumi",
        1,
        later(cafe.now(), 36 * HOUR),
      );
      const voucher = await readySession(
        startPayment(
          cafe,
          tomorrow.buyer,
          tomorrow.checkout,
          "fumi_konbini",
          "konbini",
          LAWSON_PAYER,
        ),
      );
      if (voucher.session.kind !== "voucher") throw new Error("No voucher");
      expect(voucher.session.payBy).toBe(later(cafe.now(), DAY));
      expect(Date.parse(voucher.session.payBy)).toBeLessThanOrEqual(
        Date.parse(pickupReadyAt(tomorrow.checkout)),
      );
      evidence.tomorrow = { payByDays: 1 };

      // At 08:00 in Japan, a pickup at 10:00 the next day is more than a day
      // away. A one-day voucher can still end at the end of that next day in
      // Japan, after the pickup, so konbini is refused.
      cafe.advance(13 * HOUR);
      const morning = await quoteTins(
        cafe,
        "gen",
        1,
        later(cafe.now(), 26 * HOUR),
      );
      expect(
        Date.parse(pickupReadyAt(morning.checkout)) - Date.parse(cafe.now()),
      ).toBeGreaterThanOrEqual(DAY);
      const callsBefore = komoju.calls.length;
      const endOfDay = await startPayment(
        cafe,
        morning.buyer,
        morning.checkout,
        "gen_konbini",
        "konbini",
        LAWSON_PAYER,
      );
      expect(endOfDay.ok ? null : endOfDay.error).toMatchObject({
        kind: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "buyerCheckout.paymentMethod.pickupTooSoon",
        },
      });
      expect(komoju.calls).toHaveLength(callsBefore);
      evidence.nextMorning = { konbini: "refused" };
      writeEvidence(
        "KOMOJU_KONBINI_ARTIFACT_DIR",
        "komoju-konbini-promise",
        evidence,
      );
    } finally {
      backend.close();
    }
  },
);

function later(at: string, ms: number): string {
  return new Date(Date.parse(at) + ms).toISOString();
}

function pickupReadyAt(checkout: Quoted): string {
  const readyAt = checkout.quote.pickup?.readyAt;
  if (readyAt === undefined) throw new Error("Not a pickup");
  return readyAt;
}

// What a database file and its journal hold, as bytes.
function databaseHolds(path: string, text: string): boolean {
  return [path, `${path}-wal`, `${path}-journal`]
    .filter((file) => existsSync(file))
    .some((file) => readFileSync(file).includes(Buffer.from(text, "utf8")));
}
