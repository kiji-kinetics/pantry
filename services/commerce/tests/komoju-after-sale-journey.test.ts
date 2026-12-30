import { expect, it } from "vitest";

import { clientInput } from "./command-input.ts";
import { required, writeEvidence, type Evidence } from "./journey-support.ts";
import {
  BINDING,
  DAY,
  LAWSON_PAYER,
  MINUTE,
  WEBHOOK_SECRET,
  available,
  notify,
  quoteTins,
  readySession,
  reconcile,
  refundCommand,
  sales,
  startKomojuCafe,
  startPayment,
  type KomojuCafe,
} from "./komoju-desk.ts";

it(
  "refunds a PayPay order through KOMOJU once, also after a lost answer",
  { timeout: 60_000 },
  async () => {
    const cafe = await startKomojuCafe(["card", "konbini", "paypay"]);
    const { komoju, backend } = cafe;
    const evidence: Evidence = {};
    try {
      const stock = await available(cafe);
      const { buyer, checkout } = await quoteTins(cafe, "gen", 2);
      const started = await readySession(
        startPayment(cafe, buyer, checkout, "gen_paypay", "paypay"),
      );
      expect(started.session).toEqual({
        kind: "hosted_redirect",
        providerSessionReference: "pay_fake_1",
        redirectUrl: "https://komoju.test/paypay/1",
        returnUrl: "https://commerce.test/store/cafe",
        expiresAt: checkout.quote.expiresAt,
      });

      cafe.advance(MINUTE);
      komoju.capture("pay_fake_1");
      const placed = await reconcile(cafe, buyer, checkout, "gen_paypay");
      expect(placed.state).toBe("placed");
      expect(await available(cafe)).toBe(stock - 2);
      evidence.paypay = { session: started.session.kind, order: placed.state };

      cafe.advance(MINUTE);
      const first = await required(
        backend.admin.refundOrder(
          clientInput(await refundCommand(cafe, "gen_first", 500)),
        ),
      );
      expect(first.outcome).toBe("applied");
      expect(await refunds(cafe)).toEqual([["completed", 500]]);
      expect(komoju.payment("pay_fake_1").refunds).toEqual([
        {
          id: "ref_fake_1_pay_fake_1",
          amount: 500,
          description: "refund_gen_first",
        },
      ]);

      komoju.loseNextAnswerOf = "/payments/pay_fake_1/refund";
      const second = await required(
        backend.admin.refundOrder(
          clientInput(await refundCommand(cafe, "gen_lost", 300)),
        ),
      );
      expect(second.outcome).toBe("applied");
      expect(await refunds(cafe)).toEqual([
        ["completed", 500],
        ["pending", 300],
      ]);
      cafe.advance(2 * MINUTE);
      await backend.reconcileRefunds();
      expect(await refunds(cafe)).toEqual([
        ["completed", 500],
        ["completed", 300],
      ]);
      expect(
        komoju.payment("pay_fake_1").refunds.map((item) => item.amount),
      ).toEqual([500, 300]);
      expect(komoju.posts("/payments/pay_fake_1/refund")).toBe(2);
      expect(await backend.reconcileRefunds()).toBeNull();
      evidence.refunds = {
        staff: await refunds(cafe),
        komojuRefunds: komoju.payment("pay_fake_1").refunds.length,
        refundPosts: komoju.posts("/payments/pay_fake_1/refund"),
      };
      writeEvidence(
        "KOMOJU_AFTER_SALE_ARTIFACT_DIR",
        "komoju-paypay-refund",
        evidence,
      );
    } finally {
      backend.close();
    }
  },
);

it(
  "refuses a konbini refund that KOMOJU makes only by hand",
  { timeout: 60_000 },
  async () => {
    const cafe = await startKomojuCafe(["card", "konbini"]);
    const { komoju, backend } = cafe;
    const evidence: Evidence = {};
    try {
      const pickupAt = new Date(Date.parse(cafe.now()) + 5 * DAY).toISOString();
      const { buyer, checkout } = await quoteTins(cafe, "hana", 1, pickupAt);
      await readySession(
        startPayment(
          cafe,
          buyer,
          checkout,
          "hana_konbini",
          "konbini",
          LAWSON_PAYER,
        ),
      );
      cafe.advance(DAY);
      komoju.capture("pay_fake_1");
      expect(
        await notify(
          cafe,
          komoju.webhook("payment.captured", "pay_fake_1", WEBHOOK_SECRET),
        ),
      ).toMatchObject({ status: 200, body: { state: "placed" } });

      const callsBefore = komoju.calls.length;
      const refused = await required(
        backend.admin.refundOrder(
          clientInput(await refundCommand(cafe, "hana_refund", 500)),
        ),
      );
      expect(refused.outcome).toBe("applied");
      expect(await refunds(cafe)).toEqual([["failed", 500]]);
      const attempt = backend.database
        .prepare(
          `SELECT json_extract(attempt_json, '$.lifecycle') AS lifecycle
           FROM refund_attempt WHERE refund_attempt_id = ?`,
        )
        .get<Readonly<{ lifecycle: string }>>("refund_hana_refund");
      expect(JSON.parse(attempt?.lifecycle ?? "{}")).toMatchObject({
        state: "failed",
        reason: "refund_at_provider_only",
      });
      evidence.refund = {
        adjustment: "failed",
        reason: "refund_at_provider_only",
      };
      expect(komoju.calls.slice(callsBefore)).toEqual([]);
      expect(komoju.payment("pay_fake_1").refunds).toEqual([]);
      expect((await sales(cafe)).payments).toEqual([
        expect.objectContaining({
          lifecycle: expect.objectContaining({ state: "captured" }),
        }),
      ]);
      evidence.komojuCalls = komoju.calls.slice(callsBefore).length;
      evidence.binding = BINDING;
      writeEvidence(
        "KOMOJU_AFTER_SALE_ARTIFACT_DIR",
        "komoju-konbini-refund",
        evidence,
      );
    } finally {
      backend.close();
    }
  },
);

async function refunds(
  cafe: KomojuCafe,
): Promise<readonly (readonly [string, number])[]> {
  const order = (await sales(cafe)).orders[0];
  if (order === undefined) throw new Error("No order");
  return order.adjustments
    .filter((adjustment) => adjustment.kind === "refund")
    .map(
      (adjustment) =>
        [adjustment.status, adjustment.amount.amountMinor] as const,
    );
}
