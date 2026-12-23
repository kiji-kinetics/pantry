// Plan 90 Phase 6: an owner cancels counter sales before pickup from the
// Portal, with the id and the revision that the Register holds. A paid cash
// sale gets its cash back one time, leaves the barista's queue and gives its
// cookie back, only after the owner's approval; a person without the right
// changes nothing. A sale that the Register refunded first stays in the
// queue until its cancellation closes it with no second refund. A sale that
// was handed over is refused in words. The artifact is
// `output/plan-90/counter-sale-cancel.json`.
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { advanceOrderQueueEntry } from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import { commerceCanonicalResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import { parseCommerceActionRecordResponse } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import type { CounterSale } from "@kiji-kinetics/control-api/portal/counter-sale";
import { isRecord } from "@kiji-kinetics/std";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { publishCafeMenu, required } from "./cafe-order-support";
import { commerceHeaders } from "./commerce-support";
import { trustShopDeliveries } from "./commerce-journey-support";
import {
  portalCounterTransports,
  publishCashCounter,
  sellForCash,
} from "./counter-register-support";
import { actionNonce } from "./komoju-shop-support";
import { network } from "./network";
import { fixtureDatabase } from "./organisation-database";
import {
  MERCHANT,
  OWNER,
  approveAndExecuteAsOwner,
  approveCommerceAction,
  installEffectAuthority,
  postControl,
  providerClient,
} from "./pi-sdk-effect-support";
import {
  ORGANISATION_ID,
  installSlackActorFixture,
  slackSimulator,
} from "./slack-journey-support";

const BASE = `https://localhost/v1/control/organisations/${ORGANISATION_ID}/commerce`;

it(
  "cancels a paid counter sale only after an owner approves it: the cash goes back once, the pickup leaves the queue and the stock comes back",
  { timeout: 180_000 },
  async (): Promise<void> => {
    const shop = await openCounter();
    const shelf = await freeStock();
    const sale = await sellForCash(
      shop.session,
      ORGANISATION_ID,
      shop.locationId,
      ["item_cookie"],
    );
    const order = saleOrder(sale);
    expect(await freeStock()).not.toEqual(shelf);
    expect(await queued(order.id)).toBe("preparing");

    // 1. A person without the right cannot send the cancellation.
    await setOwnerRole("operator");
    const operator = await propose(shop.session, order, "operator");
    await setOwnerRole("owner");
    expect({ status: operator.status, body: await operator.json() }).toEqual({
      status: 404,
      body: { ok: false, error: "organisation_role_insufficient" },
    });

    // 2. The owner sends it, as the Register and the order page do. The card
    //    names the cash that goes back. Nothing changes before the approval.
    const proposed = await propose(shop.session, order, "owner");
    expect(proposed.status, await proposed.clone().text()).toBe(200);
    const nonce = actionNonce(await proposed.json());
    const card = await cancellationCard(shop.session, nonce);
    expect(card).toMatchObject({
      amount: { value: sale.quote?.amount.amountMinor, currency: "JPY" },
      details: {
        resourceId: commerceCanonicalResourceId(MERCHANT, order.id),
        expectedRevision: order.revision,
        execution: {
          kind: "commerce_counter_sale",
          refundWay: "cash",
          refundAmountMinor: sale.quote?.amount.amountMinor,
        },
      },
    });
    const early = await postControl(
      shop.session,
      `/${nonce}/execute`,
      {},
      "counter-cancel-early",
    );
    expect(early.status).toBe(409);
    // An operator's approval is refused too.
    await setOwnerRole("operator");
    const operatorApproval = await approveCommerceAction({
      organisationId: ORGANISATION_ID,
      userId: OWNER,
      session: shop.session,
      nonce,
      name: "counter-cancel-operator",
    });
    await setOwnerRole("owner");
    expect(operatorApproval.status).toBe(404);
    expect(await saleState(order.id)).toMatchObject({
      order: "fulfillment_pending",
      payment: "captured",
      refunds: [],
      queue: "preparing",
    });

    // 3. The owner approves and runs it.
    const result = await approveAndExecuteAsOwner(
      shop.session,
      nonce,
      "counter-cancel",
    );
    expect(result).toMatchObject({
      ok: true,
      action: { state: "confirmed" },
      receipt: {
        projectionKind: "commerce_order",
        resourceId: commerceCanonicalResourceId(MERCHANT, order.id),
        providerResource: { kind: "refund_attempt" },
      },
    });
    const cancelled = await saleState(order.id);
    expect(cancelled).toEqual({
      order: "cancelled",
      pickup: "cancelled",
      payment: "refunded",
      refundedMinor: sale.quote?.amount.amountMinor,
      // One refund, of the cash tender: no payment provider made it.
      refunds: [expect.stringMatching(/^manual_/u)],
      queue: null,
    });
    expect(await freeStock()).toEqual(shelf);
    // A second run answers the same receipt and refunds nothing more.
    const replayed = await postControl(
      shop.session,
      `/${nonce}/execute`,
      {},
      "counter-cancel-execute",
    );
    expect(await replayed.json()).toEqual(result);
    expect(await saleState(order.id)).toEqual(cancelled);

    await writeArtifact("paid", {
      operatorProposal: operator.status,
      operatorApproval: operatorApproval.status,
      earlyExecute: early.status,
      card: card.details,
      receipt: isRecord(result) ? result.receipt : null,
      cancelled,
    });
  },
);

it(
  "closes a counter sale that the Register refunded, with no second refund, and refuses a sale that was handed over",
  { timeout: 180_000 },
  async (): Promise<void> => {
    const shop = await openCounter();
    const shelf = await freeStock();

    // 1. The Register refunds a paid sale in full. Its pickup stays in the
    //    barista's queue, and it cannot be handed over.
    const sale = await sellForCash(
      shop.session,
      ORGANISATION_ID,
      shop.locationId,
      ["item_cookie"],
    );
    const refunded = await registerRefund(shop.session, sale);
    const order = saleOrder(refunded);
    expect(refunded.afterSale?.refundState).toBe("completed");
    const stuck = await saleState(order.id);
    expect(stuck).toMatchObject({
      order: "fulfillment_pending",
      payment: "refunded",
      refunds: [expect.stringMatching(/^manual_/u)],
      queue: "preparing",
    });
    expect(await freeStock()).not.toEqual(shelf);
    const fulfillmentId = refunded.afterSale?.fulfillment.id ?? "";
    expect(
      await advanceOrderQueueEntry(
        { client: providerClient(), merchantId: MERCHANT },
        fulfillmentId,
        "ready",
        "counter-close-ready",
      ),
    ).toEqual({ ok: true, moved: true });
    expect(
      await advanceOrderQueueEntry(
        { client: providerClient(), merchantId: MERCHANT },
        fulfillmentId,
        "hand_over",
        "counter-close-hand-over",
      ),
    ).toMatchObject({ ok: false });
    expect(await queued(order.id)).toBe("ready");

    // 2. The owner cancels it. The card says that no money goes back.
    const ready = await readOrder(order.id);
    const proposed = await propose(shop.session, ready, "refunded");
    expect(proposed.status, await proposed.clone().text()).toBe(200);
    const nonce = actionNonce(await proposed.json());
    const card = await cancellationCard(shop.session, nonce);
    expect(card).toMatchObject({
      amount: null,
      details: {
        execution: {
          kind: "commerce_counter_sale",
          refundWay: "none",
          refundAmountMinor: 0,
        },
      },
    });
    const result = await approveAndExecuteAsOwner(
      shop.session,
      nonce,
      "counter-close",
    );
    expect(result).toMatchObject({
      ok: true,
      action: { state: "confirmed" },
      receipt: {
        projectionKind: "commerce_order",
        providerResource: { kind: "commerce_order", id: order.id },
      },
    });
    const closed = await saleState(order.id);
    expect(closed).toEqual({
      order: "cancelled",
      pickup: "cancelled",
      payment: "refunded",
      // The one refund that the Register made: no second refund.
      refundedMinor: sale.quote?.amount.amountMinor,
      refunds: stuck.refunds,
      queue: null,
    });
    expect(await freeStock()).toEqual(shelf);

    // 3. A sale that staff handed over is refused in words, and keeps its
    //    money.
    const collected = saleOrder(
      await sellForCash(shop.session, ORGANISATION_ID, shop.locationId, [
        "item_cookie",
      ]),
    );
    const pickup = (
      await required(providerClient().readPickupQueue(MERCHANT))
    ).entries.find((entry) => entry.orderId === collected.id);
    for (const step of ["ready", "hand_over"] as const)
      expect(
        await advanceOrderQueueEntry(
          { client: providerClient(), merchantId: MERCHANT },
          pickup?.fulfillmentId ?? "",
          step,
          `counter-collected-${step}`,
        ),
      ).toEqual({ ok: true, moved: true });
    const handedOver = await propose(
      shop.session,
      await readOrder(collected.id),
      "handed-over",
    );
    const refusal: unknown = await handedOver.json();
    expect({ status: handedOver.status, refusal }).toEqual({
      status: 409,
      refusal: { ok: false, error: "commerce_action_order_handed_over" },
    });
    // The closed sale is refused in words too.
    const again = await propose(
      shop.session,
      await readOrder(order.id),
      "cancelled",
    );
    expect(await again.json()).toEqual({
      ok: false,
      error: "commerce_action_order_cancelled",
    });
    expect(await saleState(collected.id)).toMatchObject({
      order: "fulfilled",
      pickup: "completed",
      payment: "captured",
      refunds: [],
    });

    await writeArtifact("refunded", {
      stuck,
      card: card.details,
      receipt: isRecord(result) ? result.receipt : null,
      closed,
      handedOver: { status: handedOver.status, refusal },
    });
  },
);

/** The café of the Orders journeys, with a counter that takes cash. */
async function openCounter(): Promise<
  Readonly<{ session: IssuedControlSession; locationId: string }>
> {
  const fixture = await installSlackActorFixture();
  network.use(slackSimulator().handler);
  const session = await installEffectAuthority(
    fixture.selectedIntegrationAccountId,
    "plugin",
  );
  const client = providerClient();
  const provisioned = await client.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: ORGANISATION_ID,
    merchantId: MERCHANT,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  if (!provisioned.ok) throw new Error(JSON.stringify(provisioned.error));
  await trustShopDeliveries(MERCHANT);
  await publishCafeMenu(MERCHANT);
  const stock = await required(client.readStockSnapshot(MERCHANT));
  const menu = stock.foodService.resources.menus.find(
    (candidate) => candidate.scope.kind === "location",
  );
  if (menu === undefined || menu.scope.kind !== "location")
    throw new Error("The café menu names no location");
  await publishCashCounter(client, {
    merchantId: MERCHANT,
    organisationId: ORGANISATION_ID,
    locationId: menu.scope.locationId,
    channelId: menu.salesChannelId,
    configurationId: "pos_cfg_counter_cancel",
    publishedBy: OWNER,
  });
  return { session, locationId: menu.scope.locationId };
}

type OrderRef = Readonly<{ id: string; revision: number }>;

function saleOrder(sale: CounterSale): OrderRef {
  if (sale.afterSale === null) throw new Error("The sale placed no order");
  return sale.afterSale.order;
}

async function readOrder(orderId: string): Promise<OrderRef> {
  const record = await required(
    providerClient().readOrderRecord(MERCHANT, orderId),
  );
  return { id: record.order.id, revision: record.order.revision };
}

/** The cancellation as the Register and the order page send it. */
function propose(
  session: IssuedControlSession,
  order: OrderRef,
  attempt: string,
): Promise<Response> {
  return postControl(
    session,
    "",
    {
      kind: "cancel_order",
      resourceId: order.id,
      expectedRevision: order.revision,
      reason: "customer_requested",
      refund: "full",
      restock: true,
      notifyCustomer: false,
      note: null,
    },
    `counter-cancel-propose-${attempt}`,
  );
}

/** What the approval card of an action shows. */
async function cancellationCard(session: IssuedControlSession, nonce: string) {
  const card = parseCommerceActionRecordResponse(
    await (
      await exports.default.fetch(`${BASE}/actions/${nonce}`, {
        headers: commerceHeaders(session),
      })
    ).json(),
  );
  if (card.details.kind !== "cancel_order")
    throw new Error(`Unexpected card ${card.details.kind}`);
  return { amount: card.amount, details: card.details };
}

/** The Register's refund of a whole sale, as its counter sale view sends it. */
async function registerRefund(
  session: IssuedControlSession,
  sale: CounterSale,
): Promise<CounterSale> {
  const { refundCounterSale } =
    await import("@kiji-kinetics/area-cafe/ui/features/terminals/counter-sale-api");
  return refundCounterSale(
    ORGANISATION_ID,
    sale.checkoutId,
    portalCounterTransports(session).mutate,
  );
}

/** What staff and the books see of one sale. */
async function saleState(orderId: string) {
  const { order, payments, fulfillments, refundAttempts } = await required(
    providerClient().readOrderRecord(MERCHANT, orderId),
  );
  const payment = payments[0];
  return {
    order: order.lifecycle.state,
    pickup: fulfillments[0]?.lifecycle.state,
    payment: payment?.lifecycle.state,
    refundedMinor:
      payment?.lifecycle.state === "refunded" ||
      payment?.lifecycle.state === "partially_refunded"
        ? payment.lifecycle.refundedAmount.amountMinor
        : 0,
    refunds: refundAttempts.map((attempt) =>
      attempt.lifecycle.state === "succeeded"
        ? attempt.lifecycle.providerRefundReference
        : attempt.lifecycle.state,
    ),
    queue: await queued(orderId),
  };
}

/** The stage of the sale in the barista's queue, or null when it left. */
async function queued(orderId: string): Promise<string | null> {
  const queue = await required(providerClient().readPickupQueue(MERCHANT));
  return (
    queue.entries.find((entry) => entry.orderId === orderId)?.stage ?? null
  );
}

/** The free stock of each counted item of the shop. */
async function freeStock(): Promise<Record<string, number>> {
  const snapshot = await required(providerClient().readSnapshot(MERCHANT));
  const free: Record<string, number> = {};
  for (const position of snapshot.resources.inventoryPositions)
    if (position.balance.kind === "accounted")
      free[position.id] = position.balance.available.amount;
  return free;
}

async function setOwnerRole(role: "owner" | "operator"): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET role = ? WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(role, ORGANISATION_ID, OWNER)
    .run();
}

async function writeArtifact(name: string, evidence: unknown): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    `http://artifacts/plan-90/counter-sale-cancel-${name}.json`,
    { method: "PUT", body: JSON.stringify(evidence) },
  );
  expect(written.status).toBe(200);
}
