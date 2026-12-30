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
