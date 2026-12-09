// Plan 98 Slice 3, a provider for each method, on a fake KOMOJU that only
// answers and records calls (`fake-komoju.ts`) and the deterministic test
// card gateway, with Platform stopped.
//
// A café takes cards on its test card binding and connects KOMOJU for
// konbini, bank transfer and PayPay. Staff route the methods on the Checkout
// page: publication refuses a route to a binding that does not take the
// method or that cannot charge. With card to the test binding and konbini and
// bank transfer to KOMOJU, the buyer's checkout read lists exactly those
// three. One buyer pays by card (no KOMOJU call), one gets a Lawson voucher
// from KOMOJU, and PayPay, which KOMOJU takes but no route names, is refused
// with no provider call. The Payments read names each method, and the
// voucher's deadline once the engine has read it. A profile of the old kind
// (`external_provider`, every method to one binding) still takes a payment.
//
// Set KOMOJU_ROUTING_ARTIFACT_DIR to keep the evidence; it repeats byte for
// byte.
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
  KOMOJU_BINDING,
  LAWSON_PAYER,
  SECRET_KEY,
  quoteTins,
  readySession,
  reconcile,
  publishPaymentPolicy,
  routeMethods,
  sales,
  startKomojuCafe,
  startPayment,
  later,
  type KomojuCafe,
} from "./komoju-desk.ts";

const CARD_BINDING = "payment_binding_primary_online";

it(
  "sends a card to the test binding and konbini to KOMOJU in one checkout",
  { timeout: 60_000 },
  async () => {
    const cafe = await startKomojuCafe(
      ["konbini", "bank_transfer", "paypay"],
      3,
      { testCard: true },
    );
    const { komoju, backend } = cafe;
    const evidence: Evidence = {};
    try {
      // The storefront's template routes only a card.
      const before = await quoteTins(cafe, "akira", 1, later(cafe, 5 * DAY));
      expect(await offered(cafe, before)).toEqual(["card"]);

      // Publication refuses a route that no binding can take.
      const refusals: Record<string, unknown> = {};
      for (const [name, routes] of [
        [
          "konbini_to_card",
          [{ method: "konbini", paymentProviderBindingId: CARD_BINDING }],
        ],
        [
          "card_to_komoju",
          [{ method: "card", paymentProviderBindingId: KOMOJU_BINDING }],
        ],
        [
          "card_to_nothing",
          [
            {
              method: "card",
              paymentProviderBindingId: "payment_binding_gone",
            },
          ],
        ],
      ] as const) {
        const answer = await routeMethods(cafe, name, routes);
        expect(answer.activated).toBeUndefined();
        expect(answer.published).toEqual({
          status: 400,
          body: {
            ok: false,
            error: {
              code: "invalid_profile",
              field:
                "configuration.paymentPolicy.routes.0.paymentProviderBindingId",
            },
          },
        });
        refusals[name] = answer.published.status;
      }
      evidence.refusedRoutes = refusals;

      // KOMOJU's routes come first, so an unrouted method that KOMOJU
      // takes (PayPay) would reach KOMOJU if the routes were not followed.
      const routed = await routeMethods(cafe, "split", [
        { method: "konbini", paymentProviderBindingId: KOMOJU_BINDING },
        { method: "bank_transfer", paymentProviderBindingId: KOMOJU_BINDING },
        { method: "card", paymentProviderBindingId: CARD_BINDING },
      ]);
      expect(routed.activated?.status).toBe(200);

      // The buyer's read lists the three routed methods, not PayPay.
      const card = await quoteTins(cafe, "bunta", 1, later(cafe, 5 * DAY));
      expect(await offered(cafe, card)).toEqual([
        "card",
        "konbini",
        "bank_transfer",
      ]);
      // A pickup in less than a day cannot wait for a voucher.
      const soon = await quoteTins(
        cafe,
        "chika",
        1,
        later(cafe, 12 * 3_600_000),
      );
      expect(await offered(cafe, soon)).toEqual(["card"]);

      // A card goes to the test binding; KOMOJU hears nothing.
      const cardSession = await readySession(
        startPayment(cafe, card.buyer, card.checkout, "bunta_card", "card"),
      );
      expect(cardSession.session).toMatchObject({
        kind: "embedded_public_session",
        publicConfiguration: { publishableKey: "pk_test_deterministic" },
      });
      expect(komoju.calls).toEqual([]);
      expect(
        await reconcile(cafe, card.buyer, card.checkout, "bunta_card"),
      ).toMatchObject({ state: "placed" });

      // Konbini goes to KOMOJU with its own key.
      const konbini = await quoteTins(cafe, "daiki", 2, later(cafe, 5 * DAY));
      const voucher = await readySession(
        startPayment(
          cafe,
          konbini.buyer,
          konbini.checkout,
          "daiki_konbini",
          "konbini",
          LAWSON_PAYER,
        ),
      );
      expect(voucher.session).toMatchObject({ kind: "voucher" });
      expect(komoju.posts("/payments")).toBe(1);
      expect(komoju.calls.every((call) => call.secretKey === SECRET_KEY)).toBe(
        true,
      );

      // PayPay: KOMOJU takes it, but no route names it. Refused before any
      // provider call.
      const paypay = await quoteTins(cafe, "emi", 1, later(cafe, 5 * DAY));
      const callsBefore = komoju.calls.length;
      const refused = await startPayment(
        cafe,
        paypay.buyer,
        paypay.checkout,
        "emi_paypay",
        "paypay",
      );
      expect(refused).toMatchObject({
        ok: false,
        error: {
          status: 409,
          error: {
            code: "resource_relationship_invalid",
            field: "buyerCheckout.paymentMethod",
          },
        },
      });
      expect(komoju.calls.length).toBe(callsBefore);
      evidence.payments = {
        card: "placed",
        konbini: voucher.session.kind,
        paypay: "refused",
        komojuCallsForPaypay: 0,
      };

      // Staff see each method; the voucher waits, with its deadline once
      // the engine read it after the quote expired.
      const window = { start: cafe.now(), end: later(cafe, DAY) };
      const first = await required(
        backend.admin.readPayments(merchantId, {
          start: later(cafe, -DAY),
          end: window.end,
        }),
      );
      expect(first.steps.map((step) => [step.state, step.method])).toEqual([
        ["paid", "card"],
      ]);
      expect(first.waiting).toEqual([
        expect.objectContaining({ method: "konbini", payBy: null }),
      ]);
      cafe.advance(
        Date.parse(konbini.checkout.quote.expiresAt) -
          Date.parse(cafe.now()) +
          1_000,
      );
      await backend.runDueWork();
      const read = await required(
        backend.admin.readPayments(merchantId, {
          start: later(cafe, -DAY),
          end: later(cafe, DAY),
        }),
      );
      if (voucher.session.kind !== "voucher") throw new Error("No voucher");
      expect(read.waiting).toEqual([
        expect.objectContaining({
          method: "konbini",
          payBy: voucher.session.payBy,
        }),
      ]);
      expect((await sales(cafe)).payments).toEqual([
        expect.objectContaining({ method: "card" }),
      ]);
      evidence.waiting = read.waiting;

      // A revision of the old kind sends every method to its one binding.
      // (A revision of this kind was published before Plan 98.)
      const old = await publishPaymentPolicy(cafe, "before_routes", {
        kind: "external_provider",
        paymentProviderBindingId: KOMOJU_BINDING,
      });
      expect(old.activated?.status).toBe(200);
      const legacy = await quoteTins(cafe, "fumi", 1, later(cafe, 5 * DAY));
      expect(await offered(cafe, legacy)).toEqual([
        "konbini",
        "bank_transfer",
        "paypay",
      ]);
      const legacySession = await readySession(
        startPayment(
          cafe,
          legacy.buyer,
          legacy.checkout,
          "fumi_paypay",
          "paypay",
        ),
      );
      expect(legacySession.session).toMatchObject({ kind: "hosted_redirect" });
      evidence.oldKind = legacySession.session.kind;
      writeEvidence("KOMOJU_ROUTING_ARTIFACT_DIR", "komoju-routing", evidence);
    } finally {
      backend.close();
    }
  },
);

/** The methods that the buyer's checkout read offers. */
async function offered(
  cafe: KomojuCafe,
  quoted: Awaited<ReturnType<typeof quoteTins>>,
): Promise<readonly string[] | undefined> {
  const read = await required(
    cafe.backend.buyer.readCheckout(
      merchantId,
      STOREFRONT,
      quoted.checkout.checkoutId,
      quoted.buyer.token,
    ),
  );
  return read.paymentMethods;
}
