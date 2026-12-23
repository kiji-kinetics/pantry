// Plan 98 Slice 3, item 7 (FND-09): Sous Chef works Orders › Needs review
// as staff do. In a Slack thread it reads the review list and proposes the
// resolution of a payment that placed no order; in another it reads a
// konbini order and proposes the record of a refund that staff made in
// KOMOJU. Each change waits for the owner's step-up approval, and the owner's
// approval applies it. When the person is only a viewer, the agent reads no
// review list and proposes nothing. Only the model answers from a script.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { http, type HttpResponseResolver } from "msw";
import { isRecord } from "@kiji-kinetics/std";
import { toolOutput } from "./chat-journey-support";
import { network } from "./network";
import { givePortalHandles } from "./permission-request-support";
import {
  latePaidVoucher,
  openCapture,
  openKomojuShop,
  payKonbini,
  paymentOf,
  snapshot,
} from "./komoju-shop-support";
import {
  answeringApprovalFollowUps,
  approveAsOwner,
  listingNonce,
  OWNER,
  postControl,
  sendListingMessage,
} from "./pi-sdk-effect-support";
import { fixtureDatabase } from "./organisation-database";
import {
  ORGANISATION_ID,
  ROOT_TS,
  discoverSlackChannel,
  openRouterText,
  openRouterToolCall,
  slackSimulator,
} from "./slack-journey-support";

const REFUND_THREAD = "1710000200.000100";
const VIEWER_THREAD = "1710000300.000100";
const TOOLS =
  "orders_review_read commerce_propose_capture_resolution commerce_propose_provider_refund";

type Script = {
  paymentAttemptId: string;
  captureRevision: number;
  orderId: string;
  orderRevision: number;
  /** The output of each tool call, in order. */
  outputs: string[];
};

it(
  "lets Sous Chef list the review items, propose a capture resolution and a KOMOJU refund record that the owner approves, and refuses a viewer",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const shop = await openKomojuShop();
    const slack = slackSimulator();
    const requests: Record<string, unknown>[] = [];
    const script: Script = {
      paymentAttemptId: "",
      captureRevision: 0,
      orderId: "",
      orderRevision: 0,
      outputs: [],
    };
    // Slack's private refusal to a person whom Pantry does not admit.
    const refusals: string[] = [];
    network.use(
      http.post(
        "https://slack.com/api/chat.postEphemeral",
        async ({ request }) => {
          refusals.push(await request.text());
          return Response.json({ ok: true, message_ts: "1710000400.000100" });
        },
      ),
      slack.handler,
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        answeringApprovalFollowUps(respond.bind(null, requests, script)),
      ),
    );
    await givePortalHandles(ORGANISATION_ID);
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    const paid = await payKonbini(shop.komoju, "dai");
    const late = await latePaidVoucher(shop.komoju, "emi");
    const capture = await openCapture(late.paymentAttemptId);
    const order = (await snapshot()).resources.orders.find(
      (candidate) => candidate.id === paid.orderId,
    );
    if (capture === undefined || order === undefined)
      throw new Error("No capture or order");
    Object.assign(script, {
      paymentAttemptId: capture.paymentAttemptId,
      captureRevision: capture.revision,
      orderId: order.id,
      orderRevision: order.revision,
    });

    // 1. The agent reads the review list and proposes the resolution.
    await sendListingMessage(
      "app_mention",
      "EvReviewResolve",
      ROOT_TS,
      "<@U0PANTRY> What needs review? I refunded the late konbini payment in KOMOJU.",
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 30_000 })
      .toContain("PI_RESOLUTION_WAITING");
    expect(script.outputs[0]).toContain(late.paymentAttemptId);
    const resolutionNonce = listingNonce(requests);
    expect((await openCapture(late.paymentAttemptId))?.lifecycle.state).toBe(
      "capture_unplaced",
    );
    await approveAsOwner(shop.owner, resolutionNonce, "chat-resolution");
    await execute(shop.owner, resolutionNonce, "chat-resolution");
    expect(await openCapture(late.paymentAttemptId)).toMatchObject({
      lifecycle: { state: "resolved", resolution: "refunded" },
    });

    // 2. The agent reads the order and proposes the KOMOJU refund record.
    await sendListingMessage(
      "app_mention",
      "EvReviewRefund",
      REFUND_THREAD,
      "<@U0PANTRY> I refunded ¥100 of the konbini order in KOMOJU, refund ref_chat_1.",
      REFUND_THREAD,
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 30_000 })
      .toContain("PI_REFUND_WAITING");
    const refundNonce = listingNonce(requests);
    expect((await paymentOf(paid.orderId)).lifecycle.state).toBe("captured");
    await approveAsOwner(shop.owner, refundNonce, "chat-refund");
    await execute(shop.owner, refundNonce, "chat-refund");
    const refunded = await paymentOf(paid.orderId);
    expect(refunded.lifecycle).toMatchObject({
      state: "partially_refunded",
      refundedAmount: { amountMinor: 100 },
    });

    // 3. The person is now a viewer: Pantry refuses the request before the
    //    agent, so it reads no review list and proposes nothing.
    const modelSteps = requests.length;
    await fixtureDatabase()
      .prepare(
        "UPDATE service_role_grant SET role = 'viewer' WHERE organisation_id = ? AND user_id = ?",
      )
      .bind(ORGANISATION_ID, OWNER)
      .run();
    await sendListingMessage(
      "app_mention",
      "EvReviewViewer",
      VIEWER_THREAD,
      "<@U0PANTRY> What needs review? I refunded ¥100 more in KOMOJU, refund ref_chat_2.",
      VIEWER_THREAD,
    );
    await expect.poll(() => refusals.length, { timeout: 30_000 }).toBe(1);
    expect(requests.length).toBe(modelSteps);
    expect(await paymentOf(paid.orderId)).toEqual(refunded);

    const artifact = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-98/chat-agent-orders-review.json",
      {
        method: "PUT",
        body: JSON.stringify(
          {
            resolution: (await openCapture(late.paymentAttemptId))?.lifecycle,
            refund: refunded.lifecycle,
            viewerModelSteps: requests.length - modelSteps,
            viewerRefusals: refusals.length,
          },
          null,
          2,
        ),
      },
    );
    expect(artifact.status).toBe(200);
  },
);

async function execute(
  session: Parameters<typeof postControl>[0],
  nonce: string,
  name: string,
): Promise<void> {
  const executed = await postControl(
    session,
    `/${nonce}/execute`,
    {},
    `${name}-execute`,
  );
  expect(executed.status, await executed.clone().text()).toBe(200);
  expect(await executed.json()).toMatchObject({
    action: { state: "confirmed" },
  });
}

function delivered(slack: ReturnType<typeof slackSimulator>): string {
  return slack.messages.map((message) => message.text).join("\n");
}

function readOrder(orderId: string, callId: string) {
  const read = {
    selection: {
      kind: "entity_seeds",
      seeds: [{ origin: "system", typeId: "order", entityId: orderId }],
    },
    traversal: { maxDepth: 0, resultLimit: 1 },
    allowedSensitivity: "internal",
    allowedAttributeIds: [],
    freshnessRequirement: "current_only",
  };
  return openRouterToolCall(
    "codemode",
    {
      code: `const graph = await tools.commerce_entity_context({ request: ${JSON.stringify(read)} });\nif (!graph.ok) throw new Error(graph.error.message);\ntext("entities=" + graph.result.entities.length);`,
    },
    callId,
  );
}

/** The model: one scripted step for each request, in order. */
async function respond(
  requests: Record<string, unknown>[],
  script: Script,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  requests.push(body);
  const last = toolOutput(body);
  if (requests.length > 1) script.outputs.push(last);
  switch (requests.length) {
    case 1:
      return openRouterToolCall(
        "tool_search",
        { query: TOOLS, limit: 3 },
        "review_discover",
      );
    case 2:
      return openRouterToolCall("orders_review_read", {}, "review_read");
    case 3:
      script.outputs.length = 0;
      script.outputs.push(last);
      return openRouterToolCall(
        "commerce_propose_capture_resolution",
        {
          paymentAttemptId: script.paymentAttemptId,
          expectedRevision: script.captureRevision,
          resolution: "refunded",
          note: null,
        },
        "review_resolve",
      );
    case 4:
      expect(last).toContain("commerce_action_proposed");
      return openRouterText("PI_RESOLUTION_WAITING", "review_waiting");
    case 5:
      return openRouterToolCall(
        "tool_search",
        { query: "commerce_entity_context", limit: 1 },
        "refund_discover_read",
      );
    case 6:
      return openRouterToolCall(
        "tool_search",
        { query: "commerce_propose_provider_refund", limit: 1 },
        "refund_discover",
      );
    case 7:
      return readOrder(script.orderId, "refund_read");
    case 8:
      expect(last).toContain("entities=1");
      return openRouterToolCall(
        "commerce_propose_provider_refund",
        {
          orderId: script.orderId,
          expectedRevision: script.orderRevision,
          amountMinor: 100,
          providerRefundReference: "ref_chat_1",
          reason: "Refunded in KOMOJU",
        },
        "refund_record",
      );
    case 9:
      expect(last).toContain("commerce_action_proposed");
      return openRouterText("PI_REFUND_WAITING", "refund_waiting");
    default:
      throw new Error(`Unexpected model request ${requests.length}`);
  }
}
