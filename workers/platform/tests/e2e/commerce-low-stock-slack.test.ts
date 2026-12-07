import { env } from "cloudflare:workers";
import { http, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import { parseChannelId, parseThreadKey } from "@kiji-kinetics/kernel/ids";
import { CONTEXT_CASE_READ_CAPABILITY } from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import {
  compileAndStoreCueSnapshot,
  writeTierOneCommerceSubscription,
} from "@kiji-kinetics/agent/cues/engine";
import { connectCommerceFixture, drainCommerceFeed } from "./commerce-support";
import { network } from "./network";
import { fixtureDatabase } from "./organisation-database";
import { PlanJourney } from "./production-plan-support";
import {
  CHANNEL_ID,
  ORGANISATION_ID,
  WORKSPACE_ID,
  createRequiredGrant,
  installSlackActorFixture,
  openRouterText,
  slackSimulator,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    commerceLowStockSlack?: Record<string, unknown>;
  }
}

const MERCHANT = "merchant_low_stock_slack";
const SUBSCRIPTION = "oat-milk-low-stock";
const NOTE = "LOW_STOCK_NOTE: order oat milk for tomorrow.";

/**
 * COM-01 and Refactor 19 step 4. The café asks Sous Chef to post in its Slack
 * channel when an item runs low. Staff count the oat milk below its reorder
 * point in the Portal. Pantry reads the count from the shop's event feed in
 * Commerce, with the item and the stock policy as Commerce has them, and the
 * cue reaches the channel. A second count that stays below the point posts
 * nothing more: the stock must recover first.
 */
it(
  "posts in Slack when a count in Commerce takes the oat milk below its reorder point, and once only",
  { timeout: 240_000 },
  lowStockSlackJourney,
);

async function lowStockSlackJourney({ task }: TestContext): Promise<void> {
  const fixture = await installSlackActorFixture();
  const owner = fixture.ownerSession;
  await connectCommerceFixture(ORGANISATION_ID, owner.session.userId, MERCHANT);
  const shop = new PlanJourney(ORGANISATION_ID, MERCHANT, owner);
  const provisioned = await shop.native.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: ORGANISATION_ID,
    merchantId: MERCHANT,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  expect(provisioned.ok, JSON.stringify(provisioned)).toBe(true);
  expect(await drainCommerceFeed(ORGANISATION_ID)).toMatchObject({
    kind: "drained",
    rejected: 0,
  });
  await subscribeToLowStock();
  const slack = slackSimulator();
  const model: Record<string, unknown>[] = [];
  network.use(
    slack.handler,
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      answerModel.bind(null, model),
    ),
  );

  // 1. Staff count 7,000 ml of oat milk; its reorder point is 7,800 ml.
  await shop.countOatMilk(7_000);
  expect(await drainCommerceFeed(ORGANISATION_ID)).toMatchObject({
    kind: "drained",
    rejected: 0,
  });
  // The Case's two Sessions each post one note in the channel.
  await expect
    .poll(slack.visibleMessageCount, { timeout: 60_000, interval: 500 })
    .toBe(2);
  const notes = slack.messages.filter(
    (message) => message.channel === CHANNEL_ID && message.text?.includes(NOTE),
  );
  expect(notes).toHaveLength(2);
  // The cue names the item, the stock after the count and the reorder point
  // as Commerce has them.
  const cue = JSON.stringify(model[0]);
  for (const line of [
    "Inventory item: Oat milk",
    "Available: 7000 milliliter",
    "Reorder point: 7800 milliliter",
  ])
    expect(cue).toContain(line);
  const posted = slack.visibleMessageCount();

  // 2. A second count that stays below the point posts nothing more. The
  //    cue queue takes one second to deliver a message; three seconds pass.
  await shop.countOatMilk(6_000);
  expect(await drainCommerceFeed(ORGANISATION_ID)).toMatchObject({
    kind: "drained",
    acknowledged: 1,
    rejected: 0,
  });
  const modelRequests = model.length;
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  expect(slack.visibleMessageCount()).toBe(posted);
  expect(model).toHaveLength(modelRequests);

  task.meta.commerceLowStockSlack = {
    reorderPoint: "7800 milliliter",
    counted: ["7000 milliliter", "6000 milliliter"],
    cueNamesTheItem: cue.includes("Inventory item: Oat milk"),
    slackPosts: posted,
    slackPostsAfterSecondCount: slack.visibleMessageCount(),
    modelRequests,
  };
  await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/commerce/low-stock-slack.json",
    { method: "PUT", body: JSON.stringify(task.meta.commerceLowStockSlack) },
  );
}

/**
 * The café's rule: a low-stock cue opens a Case in its Slack channel, and the
 * rule's workflow may read that Case.
 */
async function subscribeToLowStock(): Promise<void> {
  const channel = parseChannelId(CHANNEL_ID);
  const thread = parseThreadKey(`slack:${WORKSPACE_ID}:${CHANNEL_ID}:channel`);
  if (!channel.ok || !thread.ok) throw new Error("Cue destination invalid");
  await writeTierOneCommerceSubscription({
    db: fixtureDatabase(),
    organisationId: ORGANISATION_ID,
    subscriptionId: SUBSCRIPTION,
    workspaceId: WORKSPACE_ID,
    channelId: channel.value,
    threadKey: thread.value,
    eventType: "inventory_low_stock",
    template: "An item is low. Say what to order.",
    delivery: { kind: "immediate" },
    debounceMs: 0,
    maxPerHour: 20,
  });
  await compileAndStoreCueSnapshot({
    db: fixtureDatabase(),
    kv: env.POLICY_KV,
    organisationId: ORGANISATION_ID,
    now: Date.now(),
  });
  await createRequiredGrant({
    grantId: "grant_low_stock_case_read",
    subject: {
      kind: "workflow",
      workflowKind: "cue_subscription",
      workflowId: SUBSCRIPTION,
      workflowRevision: 1,
    },
    target: {
      kind: "platform_capability",
      capabilityId: CONTEXT_CASE_READ_CAPABILITY,
      capabilityVersion: 1,
    },
    now: Date.now(),
  });
}

/** The model answers each Session of the Case with one note. */
async function answerModel(
  requests: Record<string, unknown>[],
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  requests.push(body);
  return openRouterText(NOTE, `chatcmpl_low_stock_${requests.length}`);
}
