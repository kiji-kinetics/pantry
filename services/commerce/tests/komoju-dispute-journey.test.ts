// Plan 98 Slice 3, KOMOJU disputes, on a fake KOMOJU that only answers and
// records calls (`fake-komoju.ts`), with Platform stopped.
//
// A buyer pays with PayPay and later disputes the charge. KOMOJU's signed
// `chargeback_request.created` event reaches the Worker's webhook route; the
// engine reads the payment from KOMOJU to find the attempt and records the
// dispute on the order's payment. Staff see it in the disputes list, first,
// with its due time. The same event again changes nothing, and a forged event
// is refused. KOMOJU's later event closes the dispute as won.
//
// Set KOMOJU_DISPUTE_ARTIFACT_DIR to keep the evidence; it repeats byte for
// byte.
import { expect, it } from "vitest";

import {
  merchantId,
  required,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import {
  DAY,
  MINUTE,
  SECRET_KEY,
  WEBHOOK_SECRET,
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
  "records a KOMOJU chargeback on the order's payment once",
  { timeout: 60_000 },
  async () => {
    const cafe = await startKomojuCafe(["card", "konbini", "paypay"]);
    const { komoju, backend } = cafe;
    const evidence: Evidence = {};
    try {
      const { buyer, checkout } = await quoteTins(cafe, "nao", 2);
      await readySession(
        startPayment(cafe, buyer, checkout, "nao_paypay", "paypay"),
      );
      cafe.advance(MINUTE);
      komoju.capture("pay_fake_1");
      expect(
        await reconcile(cafe, buyer, checkout, "nao_paypay"),
      ).toMatchObject({ state: "placed" });
      const order = (await sales(cafe)).orders[0];
      const payment = (await sales(cafe)).payments[0];
      if (order === undefined || payment === undefined)
        throw new Error("No PayPay order");
      expect(
        await required(backend.admin.listPaymentDisputes(merchantId)),
      ).toMatchObject({ disputes: [], truncated: false });

      // Ten days later Nao disputes the charge.
      cafe.advance(10 * DAY);
      const dueAt = later(cafe, 7 * DAY);
      const opened = komoju.chargeback(
        "chargeback_request.created",
        "cb_fake_1",
        "pay_fake_1",
        WEBHOOK_SECRET,
        { reason: "fraudulent", status: "open", response_due_at: dueAt },
      );
      const reads = komoju.calls.length;
      expect(await notify(cafe, opened)).toEqual({
        status: 200,
        body: { received: true, state: "recorded" },
      });
      expect(komoju.calls.slice(reads)).toEqual([
        {
          method: "GET",
          path: "/payments/pay_fake_1",
          secretKey: SECRET_KEY,
          idempotencyKey: null,
        },
      ]);
      const listed = await required(
        backend.admin.listPaymentDisputes(merchantId),
      );
      expect(listed).toEqual({
        schemaVersion: "commerce.payment-disputes.v1",
        merchantId,
        truncated: false,
        disputes: [
          {
            disputeId: expect.stringMatching(/^dispute_/u),
            orderId: order.id,
            paymentId: payment.id,
            revision: 1,
            providerDisputeReference: "cb_fake_1",
            amount: payment.amount,
            reason: "fraudulent",
            evidenceReferences: [],
            lifecycle: {
              state: "action_required",
              observedAt: cafe.now(),
              responseDueAt: dueAt,
            },
          },
        ],
      });
      evidence.opened = listed.disputes[0]?.lifecycle;

      // The same event again changes nothing; a forged one is refused.
      expect(await notify(cafe, opened)).toEqual({
        status: 200,
        body: { received: true, state: "recorded" },
      });
      expect(
        await required(backend.admin.listPaymentDisputes(merchantId)),
      ).toEqual(listed);
      const forged = await notify(cafe, {
        body: opened.body,
        signature: "0".repeat(64),
      });
      expect(forged.status).toBe(400);
      expect(
        await required(backend.admin.listPaymentDisputes(merchantId)),
      ).toEqual(listed);
      evidence.repeat = "unchanged";
      evidence.forged = forged.status;

      // KOMOJU closes the dispute in the café's favour.
      cafe.advance(5 * DAY);
      expect(
        await notify(
          cafe,
          komoju.chargeback(
            "chargeback_request.updated",
            "cb_fake_1",
            "pay_fake_1",
            WEBHOOK_SECRET,
            { reason: "fraudulent", status: "won" },
          ),
        ),
      ).toMatchObject({ body: { state: "recorded" } });
      const closed = await required(
        backend.admin.listPaymentDisputes(merchantId),
      );
      expect(closed.disputes).toEqual([
        expect.objectContaining({
          revision: 2,
          lifecycle: { state: "won", resolvedAt: cafe.now() },
        }),
      ]);
      evidence.closed = closed.disputes[0]?.lifecycle;
      writeEvidence("KOMOJU_DISPUTE_ARTIFACT_DIR", "komoju-dispute", evidence);
    } finally {
      backend.close();
    }
  },
);
