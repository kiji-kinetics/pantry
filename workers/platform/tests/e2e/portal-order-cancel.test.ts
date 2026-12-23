// An owner cancels a paid order from the Portal's Orders page. The page reads
// the order from Commerce and sends that order's own id, as a person's click
// does. No money moves before the approval. The operations channel gets one
// Slack notice of the approved change, also when Slack refused it first; the
// artifact is `output/portal-order-cancel/slack-notice.json`.
import { env, exports } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { advanceOrderQueueEntry } from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import { googleConfig } from "@kiji-kinetics/control/worker/google-oidc-config";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  placeCafeOrder,
  publishCafeMenu,
  required,
} from "./cafe-order-support";
import { completeCommerceApprovalFixture } from "./commerce-approval-fixture";
import { commerceHeaders, drainCommerceFeed } from "./commerce-support";
import { network } from "./network";
import {
  MERCHANT,
  OWNER,
  installEffectAuthority,
  postControl,
  providerClient,
} from "./pi-sdk-effect-support";
import {
  CHANNEL_ID,
  ORGANISATION_ID,
  installSlackActorFixture,
  slackSimulator,
} from "./slack-journey-support";
import { trustShopDeliveries } from "./commerce-journey-support";

declare module "vitest" {
  interface TaskMeta {
    portalOrderCancel?: Record<string, unknown>;
  }
}

const BASE = `https://localhost/v1/control/organisations/${ORGANISATION_ID}/commerce`;

it(
  "cancels a paid order from the Orders page only after an owner approves it",
  { timeout: 180_000 },
  async ({ task }: TestContext): Promise<void> => {
    const session = await openShop();
    const orderId = await placeCafeOrder(MERCHANT, ["item_cookie"]);
    await drainFeed();

    // 1. The Orders page proposes with the id that it read from Commerce.
    const { nonce, earlyExecute } = await proposeAndApprove(session, orderId);

    const executed = await postControl(
      session,
      `/${nonce}/execute`,
      {},
      "order-cancel-execute",
    );
    expect(executed.status, await executed.clone().text()).toBe(200);

    const order = (await snapshot()).resources.orders.find(
      (candidate) => candidate.id === orderId,
    );
    expect(order?.lifecycle.state).toBe("cancelled");
    expect((await paymentOf(orderId)).lifecycle.state).toBe("refunded");

    task.meta.portalOrderCancel = {
      orderId,
      earlyExecute,
      order: order?.lifecycle.state,
    };
  },
);

it(
  "refuses to cancel an order whose drink staff already made, and moves no money",
  { timeout: 180_000 },
  async (): Promise<void> => {
    const session = await openShop();
    const orderId = await placeCafeOrder(MERCHANT, ["item_taro", "item_cookie"]);
    await drainFeed();
    // An order can be cancelled until its preparation ends. The owner
    // approves the cancellation, and then staff make the drink, so its stock
    // is used: the run is refused.
    const { nonce } = await proposeAndApprove(session, orderId);
    await makeDrink(orderId);
    const executed = await postControl(
      session,
      `/${nonce}/execute`,
      {},
      "order-cancel-prepared",
    );
    expect(executed.status).toBe(409);
    expect(await executed.json()).toMatchObject({
      error: "commerce_action_order_has_prepared_lines",
    });
    // A new proposal for the made order is refused at once, with no approval.
    const provenance = await orderProvenance(session, orderId);
    const again = await postControl(
      session,
      "",
      {
        kind: "cancel_order",
        resourceId: provenance.resourceId,
        expectedRevision: provenance.revision,
        reason: "customer_requested",
        refund: "full",
        restock: true,
        notifyCustomer: false,
        note: null,
      },
      "order-cancel-prepared-again",
    );
    expect({ status: again.status, body: await again.json() }).toEqual({
      status: 409,
      body: { ok: false, error: "commerce_action_order_has_prepared_lines" },
    });

    const order = (await snapshot()).resources.orders.find(
      (candidate) => candidate.id === orderId,
    );
    expect(order?.lifecycle.state).toBe("fulfillment_pending");
    expect((await paymentOf(orderId)).lifecycle.state).toBe("captured");
  },
);

it(
  "posts one Slack notice of an approved Portal cancellation: a refusal says why, and the notice goes out once after the fix",
  { timeout: 180_000 },
  async (): Promise<void> => {
    const session = await openShop();
    // Slack as the café has it before the owner invites the app: each post
    // to the operations channel is refused. Each post is recorded.
    const slack = refusingSlack();
    network.use(slack.handler);
    const orderId = await placeCafeOrder(MERCHANT, ["item_cookie"]);
    await drainFeed();

    // 1. The owner approves and the change is made. Slack refuses the notice,
    //    and the answer says why; the change stands.
    const { nonce } = await proposeAndApprove(session, orderId);
    const applied = await execute(session, nonce, "notice-apply");
    expect(applied).toMatchObject({
      action: { state: "confirmed" },
      slack_notice: { state: "refused", reason: "not_in_channel" },
    });
    expect(
      (await snapshot()).resources.orders.find(
        (candidate) => candidate.id === orderId,
      )?.lifecycle.state,
    ).toBe("cancelled");
    expect(slack.notices().map((post) => post.accepted)).toEqual([false]);
    // The page that the owner opens later says the same.
    expect(await readNotice(session, nonce)).toEqual({
      state: "refused",
      reason: "not_in_channel",
    });

    // 2. The owner invites the app and sends the notice again. The channel
    //    gets one message with the change, and the order is not cancelled
    //    twice: the run answers the same receipt.
    slack.invite();
    const sent = await execute(session, nonce, "notice-send-again");
    expect(sent).toMatchObject({
      action: { state: "confirmed" },
      slack_notice: { state: "sent" },
      receipt: applied.receipt,
    });
    const delivered = slack.notices().filter((post) => post.accepted);
    expect(delivered).toHaveLength(1);
    const [message] = delivered;
    expect(message?.channel).toBe(CHANNEL_ID);
    expect(message?.thread_ts).toBeUndefined();
    expect(message?.text).toMatch(
      /^\*Cancel an order and refund it\*\n\nApproved in the Portal, <!date\^\d+\^\{time\}\|[^>]+>\. Kiji Pantry made the change\.$/u,
    );
    // It is a card in Slack's own format, as the cards of agent proposals
    // are, so its bold line and its time show as Slack shows them.
    expect(JSON.parse(message?.blocks ?? "null")).toEqual([
      { type: "section", text: { type: "mrkdwn", text: message?.text } },
    ]);
    expect(await readNotice(session, nonce)).toEqual({ state: "sent" });

    // 3. A third click posts nothing more.
    const again = await execute(session, nonce, "notice-send-third");
    expect(again).toMatchObject({ slack_notice: { state: "sent" } });
    expect(slack.notices()).toHaveLength(2);

    // 4. A declined proposal tells no one, and the decline answers 200.
    const declinedOrder = await placeCafeOrder(MERCHANT, ["item_cookie"]);
    await drainFeed();
    const provenance = await orderProvenance(session, declinedOrder);
    const proposed = await postControl(
      session,
      "",
      {
        kind: "cancel_order",
        resourceId: provenance.resourceId,
        expectedRevision: provenance.revision,
        reason: "customer_requested",
        refund: "full",
        restock: true,
        notifyCustomer: false,
        note: null,
      },
      "notice-decline-propose",
    );
    expect(proposed.status, await proposed.clone().text()).toBe(200);
    const declined = await postControl(
      session,
      `/${actionNonce(await proposed.json())}/rejection`,
      { reason: "merchant_declined" },
      "notice-decline",
    );
    expect(declined.status, await declined.clone().text()).toBe(200);
    expect(slack.notices()).toHaveLength(2);
    expect((await paymentOf(declinedOrder)).lifecycle.state).toBe("captured");

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/portal-order-cancel/slack-notice.json",
      {
        method: "PUT",
        body: JSON.stringify({
          refused: applied.slack_notice,
          sent: sent.slack_notice,
          noticePosts: slack.notices(),
          declineStatus: declined.status,
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

type SlackPost = Readonly<{
  channel: unknown;
  thread_ts: unknown;
  text: unknown;
  blocks: string;
  accepted: boolean;
}>;

/**
 * A Slack whose operations channel does not hold the app until the test
 * invites it. It keeps each post; the café's other cards, such as the
 * receipt of a paid order, go to the same channel.
 */
function refusingSlack() {
  const state = { invited: false };
  const posts: SlackPost[] = [];
  return {
    /** The posts of a cancellation's notice, in order. */
    notices: (): readonly SlackPost[] =>
      posts.filter(
        (post) =>
          typeof post.text === "string" &&
          post.text.startsWith("*Cancel an order"),
      ),
    invite: () => {
      state.invited = true;
    },
    handler: http.post(
      "https://slack.com/api/chat.postMessage",
      async ({ request }) => {
        const body: unknown = await request.json();
        if (!isRecord(body)) throw new Error("Slack body is invalid");
        posts.push({
          channel: body.channel,
          thread_ts: body.thread_ts,
          text: body.text ?? body.markdown_text,
          blocks: JSON.stringify(body.blocks ?? null),
          accepted: state.invited,
        });
        if (!state.invited)
          return HttpResponse.json({ ok: false, error: "not_in_channel" });
        const ts = `1787600001.${String(posts.length).padStart(6, "0")}`;
        return HttpResponse.json({ ok: true, channel: body.channel, ts });
      },
    ),
  };
}

/** One run of the action, as the Portal's buttons send it. */
async function execute(
  session: IssuedControlSession,
  nonce: string,
  identity: string,
): Promise<Record<string, unknown>> {
  const response = await postControl(
    session,
    `/${nonce}/execute`,
    {},
    identity,
  );
  expect(response.status, await response.clone().text()).toBe(200);
  const body: unknown = await response.json();
  if (!isRecord(body)) throw new Error("The run answered no object");
  return body;
}

/** The Slack notice that the action's page reads. */
async function readNotice(
  session: IssuedControlSession,
  nonce: string,
): Promise<unknown> {
  const response = await exports.default.fetch(`${BASE}/actions/${nonce}`, {
    headers: commerceHeaders(session),
  });
  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  return isRecord(body) ? body.slack_notice : null;
}

async function openShop(): Promise<IssuedControlSession> {
  const fixture = await installSlackActorFixture();
  network.use(slackSimulator().handler);
  const session = await installEffectAuthority(
    fixture.selectedIntegrationAccountId,
    "plugin",
  );
  const provisioned = await providerClient().provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: ORGANISATION_ID,
    merchantId: MERCHANT,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  if (!provisioned.ok) throw new Error(JSON.stringify(provisioned.error));
  await trustShopDeliveries(MERCHANT);
  await publishCafeMenu(MERCHANT);
  return session;
}

/** Staff start the order's drink from the queue, then complete its ticket. */
async function makeDrink(orderId: string): Promise<void> {
  const client = providerClient();
  const fulfillmentId = (await queueEntry(orderId)).fulfillmentId;
  const started = await advanceOrderQueueEntry(
    { client, merchantId: MERCHANT },
    fulfillmentId,
    "start",
    "order-cancel-start",
  );
  expect(started).toEqual({ ok: true, moved: true });
  const queue = await required(client.readPickupQueue(MERCHANT));
  const preparation = queue.entries.find(
    (candidate) => candidate.orderId === orderId,
  )?.preparation;
  if (preparation?.state !== "preparing")
    throw new Error(`The drink did not start: ${preparation?.state}`);
  const completed = await required(
    client.managePreparationTicket({
      merchantId: MERCHANT,
      expectedMerchantRevision: queue.merchantRevision,
      idempotencyKey: "order-cancel-complete",
      operation: {
        kind: "complete",
        ticketId: preparation.ticketId,
        expectedTicketRevision: preparation.ticketRevision,
      },
    }),
  );
  expect(completed.outcome, JSON.stringify(completed)).toBe("applied");
  expect((await queueEntry(orderId)).preparation.state).toBe("completed");
}

async function queueEntry(orderId: string) {
  const queue = await required(providerClient().readPickupQueue(MERCHANT));
  const entry = queue.entries.find(
    (candidate) => candidate.orderId === orderId,
  );
  if (entry === undefined) throw new Error("The order is not in the queue");
  return entry;
}

async function proposeAndApprove(
  session: IssuedControlSession,
  orderId: string,
): Promise<Readonly<{ nonce: string; earlyExecute: number }>> {
  const provenance = await orderProvenance(session, orderId);
  expect(provenance.resourceId).toBe(orderId);
  const proposed = await postControl(
    session,
    "",
    {
      kind: "cancel_order",
      resourceId: provenance.resourceId,
      expectedRevision: provenance.revision,
      reason: "inventory_unavailable",
      refund: "full",
      restock: true,
      notifyCustomer: false,
      note: null,
    },
    "order-cancel-propose",
  );
  expect(proposed.status, await proposed.clone().text()).toBe(200);
  const nonce = actionNonce(await proposed.json());

  // 2. No money moves before the approval.
  const early = await postControl(
    session,
    `/${nonce}/execute`,
    {},
    "order-cancel-early",
  );
  expect(early.status).toBe(409);
  expect((await paymentOf(orderId)).lifecycle.state).toBe("captured");

  // 3. The owner approves: the order is cancelled and its money comes back.
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: ORGANISATION_ID,
    now: Date.now(),
  });
  const action = await organisation.getAction({
    organisationId: ORGANISATION_ID,
    nonce,
    now: Date.now(),
  });
  if (!action.ok) throw new Error(action.error.code);
  const config = googleConfig(env);
  if (config === null) throw new Error("Missing approval configuration");
  const grant = await completeCommerceApprovalFixture({
    db: env.DB,
    config,
    action: action.value.action,
    userId: OWNER,
    subject: "e2e-slack-actor",
    email: "e2e-slack-actor@example.invalid",
    stepUpId: "order-cancel-step-up",
  });
  const approved = await postControl(
    session,
    `/${nonce}/approval`,
    {},
    "order-cancel-approve",
    grant,
  );
  expect(approved.status, await approved.clone().text()).toBe(200);
  return { nonce, earlyExecute: early.status };
}

function snapshot() {
  return required(providerClient().readSnapshot(MERCHANT));
}

async function paymentOf(orderId: string) {
  const payment = (await snapshot()).resources.payments.find(
    (candidate) => candidate.orderId === orderId,
  );
  if (payment === undefined) throw new Error("No payment");
  return payment;
}

function actionNonce(value: unknown): string {
  if (!isRecord(value) || !isRecord(value.action))
    throw new Error("No action in the proposal");
  const nonce = value.action.nonce;
  const text = isRecord(nonce) ? nonce.value : nonce;
  if (typeof text !== "string") throw new Error("No action nonce");
  return text;
}

async function orderProvenance(
  session: IssuedControlSession,
  orderId: string,
): Promise<Readonly<{ resourceId: string; revision: number }>> {
  const headers = commerceHeaders(session);
  headers.set("idempotency-key", crypto.randomUUID());
  const response = await exports.default.fetch(`${BASE}/graph`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query: {
        kind: "entity_type_page",
        entityTypeId: { origin: "system", typeId: "order" },
        filter: { kind: "all" },
        sorts: [],
        pagination: { limit: 10, cursor: null },
        traversal: { maxDepth: 0, resultLimit: 10 },
      },
    }),
  });
  expect(response.status, await response.clone().text()).toBe(200);
  const body: unknown = await response.json();
  const entities =
    isRecord(body) &&
    isRecord(body.result) &&
    Array.isArray(body.result.entities)
      ? body.result.entities
      : [];
  for (const entity of entities) {
    if (
      isRecord(entity) &&
      isRecord(entity.reference) &&
      entity.reference.entityId === orderId &&
      isRecord(entity.provenance) &&
      typeof entity.provenance.resourceId === "string" &&
      typeof entity.provenance.revision === "number"
    )
      return {
        resourceId: entity.provenance.resourceId,
        revision: entity.provenance.revision,
      };
  }
  throw new Error("The order is not in the graph");
}

async function drainFeed(): Promise<void> {
  const drained = await drainCommerceFeed(ORGANISATION_ID);
  expect(drained, JSON.stringify(drained)).toMatchObject({
    kind: "drained",
    rejected: 0,
  });
}
