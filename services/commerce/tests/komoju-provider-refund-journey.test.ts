import { expect, it } from "vitest";

import { clientInput } from "./command-input.ts";
import { required, writeEvidence, type Evidence } from "./journey-support.ts";
import {
  DAY,
  LAWSON_PAYER,
  WEBHOOK_SECRET,
  notify,
  providerRefundCommand,
  quoteTins,
  readySession,
  sales,
  startKomojuCafe,
  startPayment,
  later,
  type KomojuCafe,
} from "./komoju-desk.ts";

it(
  "records a konbini refund made in KOMOJU once, in parts, with no KOMOJU call",
  { timeout: 60_000 },
  async () => {
    const cafe = await startKomojuCafe(["card", "konbini"]);
    const { komoju, backend } = cafe;
    const evidence: Evidence = {};
    try {
      const konbini = await quoteTins(cafe, "ichika", 2, later(cafe, 5 * DAY));
      await readySession(
        startPayment(
          cafe,
          konbini.buyer,
          konbini.checkout,
          "ichika_konbini",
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
      ).toMatchObject({ body: { state: "placed" } });
      const order = (await sales(cafe)).orders[0];
      const payment = (await sales(cafe)).payments[0];
      if (order === undefined || payment === undefined)
        throw new Error("No konbini order");
      expect(payment.method).toBe("konbini");
      const total = payment.amount.amountMinor;
      const callsBefore = komoju.calls.length;

      const first = await required(
        backend.admin.recordProviderRefund(
          clientInput(
            await providerRefundCommand(
              cafe,
              "ichika_part",
              500,
              "rf_komoju_1",
            ),
          ),
        ),
      );
      if (first.outcome !== "applied") throw new Error("Record refused");
      expect(await refundState(cafe, order.id)).toEqual({
        adjustments: [["completed", 500]],
        payment: "partially_refunded",
        refunded: 500,
      });
      expect(providerReferences(cafe)).toEqual(["provider:rf_komoju_1"]);

      const before = await sales(cafe);
      const repeat = await required(
        backend.admin.recordProviderRefund(
          clientInput(
            await providerRefundCommand(
              cafe,
              "ichika_again",
              500,
              "rf_komoju_1",
            ),
          ),
        ),
      );
      expect(repeat).toEqual({ outcome: "replayed", receipt: first.receipt });
      expect(await sales(cafe)).toEqual(before);
      expect(providerReferences(cafe)).toEqual(["provider:rf_komoju_1"]);

      const rest = await required(
        backend.admin.recordProviderRefund(
          clientInput(
            await providerRefundCommand(
              cafe,
              "ichika_rest",
              total - 500,
              "rf_komoju_2",
            ),
          ),
        ),
      );
      expect(rest.outcome).toBe("applied");
      expect(await refundState(cafe, order.id)).toEqual({
        adjustments: [
          ["completed", 500],
          ["completed", total - 500],
        ],
        payment: "refunded",
        refunded: total,
      });
      expect(komoju.calls.slice(callsBefore)).toEqual([]);
      evidence.konbini = {
        total,
        refunds: await refundState(cafe, order.id),
        references: providerReferences(cafe),
        repeat: repeat.outcome,
        komojuCalls: 0,
      };

      const card = await quoteTins(cafe, "jiro", 1);
      await readySession(
        startPayment(cafe, card.buyer, card.checkout, "jiro_card", "card"),
      );
      const paid = komoju.cardPayment("sess_fake_1", "captured");
      expect(
        await notify(
          cafe,
          komoju.webhook("payment.captured", paid, WEBHOOK_SECRET),
        ),
      ).toMatchObject({ body: { state: "placed" } });
      const cardOrder = (await sales(cafe)).orders.find(
        (item) => item.id !== order.id,
      );
      if (cardOrder === undefined) throw new Error("No card order");
      const refused = await required(
        backend.admin.recordProviderRefund(
          clientInput(
            await providerRefundCommand(
              cafe,
              "jiro_card",
              100,
              "rf_komoju_card",
              cardOrder.id,
            ),
          ),
        ),
      );
      expect(refused).toMatchObject({
        outcome: "rejected",
        error: {
          code: "resource_relationship_invalid",
          field: "payment.providerRefund",
        },
      });
      expect(await refundState(cafe, cardOrder.id)).toMatchObject({
        adjustments: [],
        payment: "captured",
      });
      evidence.card = refused.outcome;
      writeEvidence(
        "KOMOJU_PROVIDER_REFUND_ARTIFACT_DIR",
        "komoju-provider-refund",
        evidence,
      );
    } finally {
      backend.close();
    }
  },
);

async function refundState(cafe: KomojuCafe, orderId: string) {
  const current = await sales(cafe);
  const order = current.orders.find((item) => item.id === orderId);
  const payment = current.payments.find((item) => item.orderId === orderId);
  if (order === undefined || payment === undefined) throw new Error("No order");
  return {
    adjustments: order.adjustments
      .filter((adjustment) => adjustment.kind === "refund")
      .map(
        (adjustment) =>
          [adjustment.status, adjustment.amount.amountMinor] as const,
      ),
    payment: payment.lifecycle.state,
    refunded:
      "refundedAmount" in payment.lifecycle
        ? payment.lifecycle.refundedAmount.amountMinor
        : 0,
  };
}

function providerReferences(cafe: KomojuCafe): readonly string[] {
  return cafe.backend.database
    .prepare(
      `SELECT json_extract(attempt_json, '$.lifecycle.providerRefundReference')
         AS reference
       FROM refund_attempt WHERE lifecycle_state = 'succeeded' ORDER BY rowid`,
    )
    .all<Readonly<{ reference: string }>>()
    .map((row) => row.reference);
}
