import type {
  CommerceClientResult,
  CommerceMutationReceiptV1,
  CommerceMutationResultV1,
} from "@kiji-kinetics/commerce-client";
import type { SeededRandom } from "@kiji-kinetics/std/simulation";

import { clientInput } from "../command-input.ts";
import {
  BASE_URL,
  STOREFRONT,
  merchantId,
  type Quoted,
} from "../journey-support.ts";
import {
  DAY,
  HOUR,
  LAWSON_PAYER,
  MINUTE,
  SENCHA,
  WEBHOOK_SECRET,
  refundOf,
} from "../komoju-desk.ts";
import { InvariantError } from "./invariants.ts";
import { METHODS, type SimulatedCafe } from "./world.ts";

const ATTEMPTS = 4;
const WEBHOOK_ATTEMPTS = 12;
const FEED_READS = 30;

type AppliedCommand = Readonly<{
  key: string;
  receipt: CommerceMutationReceiptV1;
  send: () => Promise<CommerceClientResult<CommerceMutationResultV1>>;
}>;

export type Workload = Readonly<{
  refusals: Map<string, number>;
  applied: AppliedCommand[];
}>;

type Actor = Readonly<{
  cafe: SimulatedCafe;
  name: string;
  random: SeededRandom;
  workload: Workload;
}>;

async function ask<Value>(
  actor: Actor,
  what: string,
  send: () => Promise<CommerceClientResult<Value>>,
): Promise<Value | undefined> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const result = await send();
    if (result.ok) return result.value;
    if (result.error.kind === "rejected") {
      if (result.error.error.code === "idempotency_conflict")
        throw new InvariantError(
          "repeat_changes_nothing",
          `${actor.name} sent one ${what} command and got idempotency_conflict`,
        );
      count(actor, `${what} ${result.error.error.code}`);
      return undefined;
    }
    count(actor, `${what} ${result.error.kind}`);
    await actor.cafe.simulation.sleep(
      actor.random.between(1_000, 20_000),
      `${actor.name} tries ${what} again`,
    );
  }
  return undefined;
}

function count(actor: Actor, text: string): void {
  actor.cafe.simulation.record(`${actor.name}: ${text}`);
  const { refusals } = actor.workload;
  refusals.set(text, (refusals.get(text) ?? 0) + 1);
}

function pause(actor: Actor, longestMs: number): Promise<void> {
  return actor.cafe.simulation.sleep(
    actor.random.between(100, longestMs),
    `${actor.name} goes on`,
  );
}

async function buy(actor: Actor): Promise<void> {
  const { cafe, name, random } = actor;
  const { buyer } = cafe.calls(name).backend;
  const session = await ask(actor, "session", () =>
    buyer.createSession(merchantId, STOREFRONT, {
      schemaVersion: "commerce.create-buyer-session.v1",
      buyer: { kind: "guest" },
    }),
  );
  if (session === undefined) return;
  const { token } = session;
  const lines = [{ ...SENCHA, quantity: random.between(1, 12) }];
  const cart = await ask(actor, "cart", () =>
    buyer.createCart(merchantId, STOREFRONT, token, {
      schemaVersion: "commerce.create-buyer-cart.v1",
      idempotencyKey: `${name}_cart`,
      lines,
    }),
  );
  if (cart === undefined) return;
  let checkout: Quoted | undefined = await ask(actor, "checkout", () =>
    buyer.createPickupCheckout(merchantId, STOREFRONT, token, {
      schemaVersion: "commerce.create-buyer-pickup-checkout.v1",
      idempotencyKey: `${name}_checkout`,
      cartId: cart.cartId,
      cartRevision: cart.revision,
      buyer: {
        kind: "guest",
        contact: { kind: "email", email: `${name}@example.test` },
      },
    }),
  );
  const rounds = random.between(1, 5);
  for (let round = 1; checkout !== undefined && round <= rounds; round += 1) {
    const quoted: Quoted = checkout;
    const pay = async (tab: string) => {
      const method = random.pick(METHODS);
      const started = await ask(actor, `pay by ${method}`, () =>
        buyer.createPaymentSession(
          merchantId,
          STOREFRONT,
          quoted.checkoutId,
          token,
          {
            schemaVersion: "commerce.create-buyer-payment-session.v1",
            idempotencyKey: `${name}_pay_${round}_${tab}`,
            checkoutRevision: quoted.revision,
            quoteDigest: quoted.quote.quoteDigest,
            returnUrl: `${BASE_URL}/store/cafe`,
            method,
            ...(method === "konbini" ? { payer: LAWSON_PAYER } : {}),
          },
        ),
      );
      if (started?.state !== "ready") return;
      await useProvider(actor, started.session.providerSessionReference);
      if (random.chance(0.6))
        await ask(actor, "reconcile", () =>
          buyer.reconcilePayment(
            merchantId,
            STOREFRONT,
            quoted.checkoutId,
            token,
            {
              schemaVersion: "commerce.reconcile-buyer-payment.v1",
              idempotencyKey: `${name}_pay_${round}_${tab}`,
              checkoutRevision: quoted.revision,
              quoteDigest: quoted.quote.quoteDigest,
              confirmation: { kind: "provider_ui_completed" },
            },
          ),
        );
      if (random.chance(0.3))
        await ask(actor, "end the payment", () =>
          buyer.cancelPayment(
            merchantId,
            STOREFRONT,
            quoted.checkoutId,
            token,
            {
              schemaVersion: "commerce.cancel-buyer-payment.v1",
              paymentAttemptId: started.paymentAttemptId,
            },
          ),
        );
    };
    await Promise.all(
      random.chance(0.25) ? [pay("one"), pay("two")] : [pay("one")],
    );
    await pause(actor, random.chance(0.2) ? HOUR : MINUTE);
    const state = await ask(actor, "read the payment", () =>
      buyer.readCheckoutPayment(
        merchantId,
        STOREFRONT,
        quoted.checkoutId,
        token,
      ),
    );
    if (state?.state !== "open") return;
    if (random.chance(0.6)) {
      const changed = [{ ...SENCHA, quantity: random.between(1, 12) }];
      checkout =
        (await ask(actor, "refresh", () =>
          buyer.refreshPickupCheckout(
            merchantId,
            STOREFRONT,
            quoted.checkoutId,
            token,
            {
              schemaVersion: "commerce.refresh-buyer-pickup-checkout.v1",
              idempotencyKey: `${name}_refresh_${round}`,
              checkoutRevision: quoted.revision,
              quoteDigest: quoted.quote.quoteDigest,
              lines: changed,
            },
          ),
        )) ?? checkout;
    }
  }
}

async function useProvider(actor: Actor, reference: string): Promise<void> {
  const { cafe, random } = actor;
  const { komoju, simulation } = cafe;
  const card = reference.startsWith("sess_");
  const late = random.chance(card ? 0.1 : 0.4);
  await pause(actor, late ? 4 * DAY : 2 * MINUTE);
  if (random.chance(0.15)) return;
  let paymentId = reference;
  if (card) {
    if (komoju.sessionStatus(reference) !== "pending") return;
    const outcome = random.pick([
      "captured",
      "captured",
      "failed",
      "pending",
    ] as const);
    paymentId = komoju.cardPayment(reference, outcome);
    simulation.record(`${actor.name}: card ${paymentId} ${outcome}`);
    if (outcome !== "pending") {
      announce(actor, paymentId);
      return;
    }
    await pause(actor, 3 * MINUTE);
  }
  const { status, deadline } = komoju.payment(paymentId);
  if (status !== "authorized" && status !== "pending") return;
  if (deadline !== null && deadline <= simulation.nowIso())
    komoju.expire(paymentId);
  else if (random.chance(0.8)) komoju.capture(paymentId);
  else if (deadline === null) komoju.fail(paymentId);
  else return;
  simulation.record(
    `${actor.name}: ${paymentId} ${komoju.payment(paymentId).status}`,
  );
  announce(actor, paymentId);
}

function announce({ cafe, name }: Actor, paymentId: string): void {
  const { komoju, simulation } = cafe;
  const type = `payment.${komoju.payment(paymentId).status}`;
  const event = komoju.webhook(type, paymentId, WEBHOOK_SECRET);
  simulation.spawn(`${name} webhook ${type} ${paymentId}`, async () => {
    for (let attempt = 1; attempt <= WEBHOOK_ATTEMPTS; attempt += 1) {
      while (komoju.losesAnswers)
        await simulation.sleep(HOUR, `KOMOJU waits with ${type}`);
      const status = await cafe.notifyKomoju(event).catch(() => 0);
      if (status >= 200 && status < 300) return;
      await simulation.sleep(attempt * MINUTE, `KOMOJU sends ${type} again`);
    }
  });
}

async function serve(actor: Actor): Promise<void> {
  const { cafe, name, random, workload } = actor;
  const { admin } = cafe.calls(name).backend;
  const steps = random.between(4, 14);
  for (let step = 1; step <= steps; step += 1) {
    await pause(actor, random.chance(0.2) ? DAY : 20 * MINUTE);
    const read = await ask(actor, "read the shop", () =>
      admin.readSnapshot(merchantId),
    );
    if (read === undefined) continue;
    const { orders, payments, fulfillments } = read.resources;
    if (orders.length === 0) continue;
    const order = random.pick(orders);
    const payment = required1(payments.find((it) => it.orderId === order.id));
    const fulfillment = required1(
      fulfillments.find((it) => it.orderId === order.id),
    );
    const key = `${name}_${step}`;
    const target = {
      merchantId,
      expectedMerchantRevision: read.merchantRevision,
      idempotencyKey: key,
      requestedAt: cafe.simulation.nowIso(),
      orderId: order.id,
      orderRevision: order.revision,
      fulfillmentId: fulfillment.id,
      fulfillmentRevision: fulfillment.revision,
    };
    const paid = { paymentId: payment.id, paymentRevision: payment.revision };
    const apply = async (
      what: string,
      send: () => Promise<CommerceClientResult<CommerceMutationResultV1>>,
    ) => {
      const result = await ask(actor, what, send);
      if (result !== undefined && result.outcome !== "rejected")
        workload.applied.push({
          key,
          receipt: result.receipt,
          send,
        });
    };
    const action = random.pick([
      "refund",
      "refund",
      "refund by hand",
      "cancel",
      "ready",
      "complete",
    ] as const);
    switch (action) {
      case "ready":
        await apply(action, () =>
          admin.markPickupReady({ ...clientInput(target) }),
        );
        break;
      case "complete":
        await apply(action, () =>
          admin.completePickup({ ...clientInput({ ...target, ...paid }) }),
        );
        break;
      case "cancel":
        await apply(action, () =>
          admin.cancelOrder({
            ...clientInput({
              ...target,
              ...paid,
              refundAttemptId: `refund_${key}`,
              reason: "Buyer cancelled",
            }),
          }),
        );
        break;
      case "refund":
      case "refund by hand": {
        const command = refundOf(
          { ...read.resources, merchantRevision: read.merchantRevision },
          cafe.simulation.nowIso(),
          key,
          random.pick([100, 1_200, payment.amount.amountMinor]),
          order.id,
        );
        if (action === "refund") {
          await apply(action, () =>
            admin.refundOrder({ ...clientInput(command) }),
          );
          break;
        }
        await recordHandRefund(actor, apply, command);
        break;
      }
    }
  }
}

async function recordHandRefund(
  actor: Actor,
  apply: (
    what: string,
    send: () => Promise<CommerceClientResult<CommerceMutationResultV1>>,
  ) => Promise<void>,
  command: ReturnType<typeof refundOf>,
): Promise<void> {
  const { cafe, name } = actor;
  const { komoju } = cafe;
  const provider = providerPaymentOf(cafe, command.orderId);
  if (provider?.details.type !== "konbini") return;
  const refunded = provider.refunds.reduce((sum, it) => sum + it.amount, 0);
  const { amountMinor } = command.amount;
  if (refunded + amountMinor > provider.amount) return;
  const reference = komoju.refundByHand(provider.id, amountMinor);
  cafe.simulation.record(`${name}: ${reference} of ${amountMinor} by hand`);
  await apply("record a refund by hand", () =>
    cafe.calls(name).backend.admin.recordProviderRefund({
      ...clientInput({
        ...command,
        schemaVersion: "commerce.record-provider-refund.v1" as const,
        providerRefundReference: reference,
      }),
    }),
  );
}

function providerPaymentOf(cafe: SimulatedCafe, orderId: string) {
  const row = cafe.database
    .prepare(
      `SELECT attempt.payment_attempt_id AS attemptId
       FROM checkout_payment_attempt AS attempt
       JOIN commerce_order AS placed
         ON json_extract(placed.order_snapshot_json, '$.origin.checkoutId')
            = attempt.checkout_id
       WHERE placed.resource_id = ? AND attempt.lifecycle_state = 'captured'`,
    )
    .get(orderId);
  return cafe.komoju
    .all()
    .find(
      (payment) =>
        payment.externalOrderNum === row?.attemptId &&
        payment.capturedAt !== null,
    );
}

function required1<Value>(value: Value | undefined): Value {
  if (value === undefined) throw new Error("An order has no payment or pickup");
  return value;
}

async function readFeed({ cafe, name }: Actor): Promise<void> {
  const { admin } = cafe.calls(name).backend;
  for (let read = 1; read <= FEED_READS; read += 1) {
    await cafe.simulation.sleep(4 * HOUR, "Pantry reads the feed");
    await admin.readFeedConsumer(merchantId, "pantry");
  }
}

async function loseAnswers({ cafe, random }: Actor): Promise<void> {
  if (!random.chance(0.125)) return;
  const { komoju, simulation } = cafe;
  const lengthMs = random.between(25 * HOUR, 36 * HOUR);
  komoju.losesAnswers = true;
  simulation.record(`KOMOJU loses its answers for ${lengthMs} ms`);
  await simulation.sleep(lengthMs, "KOMOJU answers again");
  komoju.losesAnswers = false;
}

export function startWorkload(cafe: SimulatedCafe): Readonly<{
  actors: readonly string[];
  workload: Workload;
}> {
  const { simulation } = cafe;
  const shape = simulation.random("shape");
  const workload: Workload = { refusals: new Map(), applied: [] };
  const actors: string[] = [];
  const start = (
    kind: string,
    amount: number,
    run: (actor: Actor) => Promise<void>,
    longestDelayMs: number,
  ) => {
    for (let index = 1; index <= amount; index += 1) {
      const name = `${kind}_${index}`;
      const random = simulation.random(name);
      actors.push(name);
      if (!simulation.omits(name))
        simulation.spawn(
          name,
          () => run({ cafe, name, random, workload }),
          random.between(0, longestDelayMs),
        );
    }
  };
  start("buyer", shape.between(1, 9), buy, 30 * MINUTE);
  start("staff", shape.between(1, 3), serve, HOUR);
  start("pantry", 1, readFeed, HOUR);
  start("komoju", 1, loseAnswers, DAY);
  return { actors, workload };
}
