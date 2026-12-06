// Plan 98 Slice 3, items 4, 5 and 8: Orders in Pantry for KOMOJU payments.
// A buyer pays a konbini voucher, and the order's page shows the method. A
// voucher that KOMOJU could not cancel and that the buyer paid later has no
// order: it waits under Orders › Needs review. An operator sees it but cannot
// resolve it; an owner sends a resolution, which changes nothing before an
// approval with a step-up sign-in. Staff record a refund that they made in
// KOMOJU's dashboard: the order becomes partly refunded, the same KOMOJU
// refund again changes nothing, and the rest refunds it fully. KOMOJU is a
// fake that only records and answers; Commerce's fixture Worker is real.
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  parseOrderPaymentsView,
  parseOrdersNeedingReview,
} from "@kiji-kinetics/control-api";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { placeCafeOrder } from "./cafe-order-support";
import {
  actionNonce,
  latePaidVoucher,
  openCapture,
  openKomojuShop,
  payKonbini,
  paymentOf,
} from "./komoju-shop-support";
import { approveAsOwner, MERCHANT, postControl } from "./pi-sdk-effect-support";
import { ORGANISATION_ID } from "./slack-journey-support";

const BASE = `https://localhost/v1/control/organisations/${ORGANISATION_ID}/commerce`;

it(
  "shows a konbini order's method, keeps a late voucher under Needs review for an operator, and resolves it only after an owner's approval",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const shop = await openKomojuShop();
    const evidence: Record<string, unknown> = {};

    // 1. A buyer pays a konbini voucher, and the order's page shows it.
    const paid = await payKonbini(shop.komoju, "aiko");
    const payments = await orderPayments(shop.owner, paid.orderId);
    expect(payments.payments).toEqual([
      expect.objectContaining({
        method: "konbini",
        state: "captured",
        takesProviderRefundRecord: true,
      }),
    ]);
    evidence.method = payments.payments[0]?.method;

    // 2. Another voucher that KOMOJU could not cancel is paid later: it has
    //    no order and waits for review.
    const late = await latePaidVoucher(shop.komoju, "ben");
    const review = await needsReview(shop.operator);
    expect(review.status).toBe(200);
    const capture = review.body.captures.find(
      (item) => item.paymentAttemptId === late.paymentAttemptId,
    );
    expect(capture).toMatchObject({
      reason: "checkout_expired",
      providerPaymentReference: late.komojuPaymentId,
    });
    if (capture === undefined) throw new Error("No capture to review");
    const resolution = {
      kind: "resolve_unplaced_capture",
      paymentAttemptId: capture.paymentAttemptId,
      expectedRevision: capture.revision,
      resolution: "refunded",
      note: "Refunded in KOMOJU's dashboard",
    };

    // 3. The operator sees it but cannot resolve it; a viewer cannot read it.
    const byOperator = await postControl(
      shop.operator,
      "",
      resolution,
      "review-operator",
    );
    expect(await byOperator.json()).toMatchObject({
      error: "organisation_role_insufficient",
    });
    expect((await needsReview(shop.viewer)).status).toBe(404);

    // 4. The owner sends the resolution: nothing changes before the approval.
    const proposed = await postControl(
      shop.owner,
      "",
      resolution,
      "review-owner",
    );
    expect(proposed.status, await proposed.clone().text()).toBe(200);
    const nonce = actionNonce(await proposed.json());
    const early = await postControl(
      shop.owner,
      `/${nonce}/execute`,
      {},
      "review-early",
    );
    expect(early.status).toBe(409);
    expect(await openCapture(late.paymentAttemptId)).toMatchObject({
      lifecycle: { state: "capture_unplaced" },
    });

    // 5. The owner approves with a fresh sign-in, and the capture is resolved.
    await approveAsOwner(shop.owner, nonce, "review-resolve");
    const executed = await postControl(
      shop.owner,
      `/${nonce}/execute`,
      {},
      "review-execute",
    );
    expect(executed.status, await executed.clone().text()).toBe(200);
    expect(await executed.json()).toMatchObject({
      action: { state: "confirmed" },
      receipt: { projectionKind: "unplaced_capture" },
    });
    expect(await openCapture(late.paymentAttemptId)).toMatchObject({
      lifecycle: { state: "resolved", resolution: "refunded" },
    });
    const after = await needsReview(shop.operator);
    expect(
      after.body.captures.some(
        (item) => item.paymentAttemptId === late.paymentAttemptId,
      ),
    ).toBe(false);

    // 6. A second resolution of the read that is now stale is refused.
    const stale = await postControl(
      shop.owner,
      "",
      { ...resolution, resolution: "placed_by_hand" },
      "review-stale",
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      error: "commerce_action_refused",
    });
    evidence.review = {
      operator: "organisation_role_insufficient",
      early: early.status,
      resolved: "refunded",
      stale: stale.status,
    };
    await writeArtifact("komoju-orders-review.json", evidence);
  },
);

it(
  "records refunds made in KOMOJU after approval: partly refunded, the same refund once, then fully refunded; a card order does not take it",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const shop = await openKomojuShop();
    const paid = await payKonbini(shop.komoju, "chie");
    const total = (await paymentOf(paid.orderId)).amount.amountMinor;
    const part = Math.floor(total / 2);

    // 1. A part: the order is partly refunded, and KOMOJU gets no call.
    const komojuCalls = shop.komoju.calls.length;
    await recordAndApprove(
      shop.owner,
      paid.orderId,
      part,
      "ref_komoju_1",
      "part",
    );
    expect((await paymentOf(paid.orderId)).lifecycle).toMatchObject({
      state: "partially_refunded",
      refundedAmount: { amountMinor: part },
    });

    // 2. The same KOMOJU refund again changes nothing.
    await recordAndApprove(
      shop.owner,
      paid.orderId,
      part,
      "ref_komoju_1",
      "again",
    );
    expect((await paymentOf(paid.orderId)).lifecycle).toMatchObject({
      state: "partially_refunded",
      refundedAmount: { amountMinor: part },
    });

    // 3. The rest: the order is fully refunded.
    await recordAndApprove(
      shop.owner,
      paid.orderId,
      total - part,
      "ref_komoju_2",
      "rest",
    );
    expect((await paymentOf(paid.orderId)).lifecycle).toMatchObject({
      state: "refunded",
      refundedAmount: { amountMinor: total },
    });
    expect(shop.komoju.calls.length).toBe(komojuCalls);
    const recorded = await orderPayments(shop.owner, paid.orderId);
    expect(recorded.providerRefunds.map((refund) => refund.reference)).toEqual([
      "ref_komoju_1",
      "ref_komoju_2",
    ]);

    // 4. A card order does not take a KOMOJU refund record.
    const cardOrder = await placeCafeOrder(MERCHANT, ["item_cookie"]);
    const card = await orderPayments(shop.owner, cardOrder);
    expect(card.payments[0]?.takesProviderRefundRecord).toBe(false);
    const refused = await postControl(
      shop.owner,
      "",
      {
        kind: "record_provider_refund",
        orderId: cardOrder,
        expectedOrderRevision: card.orderRevision,
        amountMinor: 100,
        providerRefundReference: "ref_komoju_card",
        reason: "Refunded in KOMOJU",
      },
      "provider-refund-card",
    );
    expect(refused.status).toBe(409);
    await writeArtifact("komoju-provider-refunds.json", {
      total,
      part,
      references: recorded.providerRefunds,
      card: (await refused.json()) as unknown,
    });
  },
);

async function recordAndApprove(
  owner: IssuedControlSession,
  orderId: string,
  amountMinor: number,
  reference: string,
  name: string,
): Promise<void> {
  const view = await orderPayments(owner, orderId);
  const proposed = await postControl(
    owner,
    "",
    {
      kind: "record_provider_refund",
      orderId,
      expectedOrderRevision: view.orderRevision,
      amountMinor,
      providerRefundReference: reference,
      reason: "Refunded in KOMOJU",
    },
    `provider-refund-${name}`,
  );
  expect(proposed.status, await proposed.clone().text()).toBe(200);
  const nonce = actionNonce(await proposed.json());
  await approveAsOwner(owner, nonce, `provider-refund-${name}`);
  const executed = await postControl(
    owner,
    `/${nonce}/execute`,
    {},
    `provider-refund-${name}-execute`,
  );
  expect(executed.status, await executed.clone().text()).toBe(200);
  expect(await executed.json()).toMatchObject({
    action: {
      state: "confirmed",
      verb: "commerce.order.record_provider_refund",
    },
    receipt: { projectionKind: "order_refund" },
  });
}

async function needsReview(session: IssuedControlSession) {
  const response = await exports.default.fetch(`${BASE}/needs-review`, {
    headers: readHeaders(session),
  });
  const body: unknown = await response.json();
  return {
    status: response.status,
    body:
      response.status === 200
        ? parseOrdersNeedingReview(body)
        : { captures: [], disputes: [] },
  };
}

async function orderPayments(session: IssuedControlSession, orderId: string) {
  const response = await exports.default.fetch(
    `${BASE}/orders/${encodeURIComponent(orderId)}/payments`,
    { headers: readHeaders(session) },
  );
  expect(response.status, await response.clone().text()).toBe(200);
  return parseOrderPaymentsView(await response.json());
}

function readHeaders(session: IssuedControlSession): Record<string, string> {
  return {
    cookie: `pantry_session=${session.token}; pantry_csrf=${session.csrfToken}`,
  };
}

async function writeArtifact(name: string, value: unknown): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    `http://artifacts/plan-98/${name}`,
    { method: "PUT", body: JSON.stringify(value, null, 2) },
  );
  expect(written.status).toBe(200);
}
