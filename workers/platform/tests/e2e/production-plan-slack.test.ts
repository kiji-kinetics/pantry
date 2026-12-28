import { env } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { http, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { SLACK_PERMISSION_RESUME_TEXT } from "@kiji-kinetics/surface-slack/server/actors/connector-slack-case-work";
import { sessionOf } from "./bake-slack-support";
import { lastCalledTool } from "./chat-permission-support";
import { connectCommerceFixture } from "./commerce-support";
import { network } from "./network";
import { decideOperation, waitingOperations } from "./operation-support";
import {
  allowAsPortal,
  givePortalHandles,
  readRequest,
  requestIdIn,
} from "./permission-request-support";
import {
  LOCATION,
  PRODUCTION,
  PlanJourney,
  readPlan,
} from "./production-plan-support";
import {
  ORGANISATION_ID,
  ROOT_TS,
  SLACK_ACTOR_USER_ID,
  cardButtons,
  installSlackActorFixture,
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
  slackSimulator,
  postMention,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    productionPlanSlack?: Record<string, unknown>;
  }
}

/**
 * The production plan in Slack. An operator asks Pantry in a channel thread
 * to plan the café's production. Nobody may read production requests, so the
 * agent asks for that read and for the plan; the channel answers everyone in
 * it, so the read names the channel as well as each role. The owner allows
 * the request. The continued turn sends two quantities in one call of the
 * operation (FND-12), and the thread gets one card. The card names items,
 * which are text that a person wrote, so it shows no item in the thread and
 * opens the Portal. The operator allows the card there: the server sets both
 * lines, and the agent tells the thread the end. The thread needs no share
 * with the plan.
 */
it(
  "plans the café's production from a Slack thread with one call that waits on one card, which the operator who asked allows in the Portal",
  { timeout: 240_000 },
  slackPlanJourney,
);

const MERCHANT_ID = "merchant_bakery_c3_plan_slack";
const QUESTION = `plan today's production for ${LOCATION}`;
const ANSWERS = {
  asked: "I asked an owner for permission to plan production.",
  staged: "The card above waits for you.",
  planned: "I planned two requests. Review and accept the plan.",
} as const;
const ALLOWED_NOTICE =
  "An owner or admin allowed the permission. Sous Chef continues the request now.";

type Recorded = {
  readonly requests: Record<string, unknown>[];
  turns: number;
  readonly editOutputs: string[];
};

async function slackPlanJourney({ task }: TestContext): Promise<void> {
  const fixture = await installSlackActorFixture();
  const owner = fixture.ownerSession;
  await givePortalHandles(ORGANISATION_ID);
  await activateOrganisation();
  await connectCommerceFixture(
    ORGANISATION_ID,
    owner.session.userId,
    MERCHANT_ID,
  );
  const shop = new PlanJourney(ORGANISATION_ID, MERCHANT_ID, owner);
  const provisioned = await shop.native.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: ORGANISATION_ID,
    merchantId: MERCHANT_ID,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  expect(provisioned.ok, JSON.stringify(provisioned)).toBe(true);
  await shop.write(PRODUCTION, { kind: "setup" });
  const [first, second] = await shop.createRequests(2);
  if (first === undefined || second === undefined)
    throw new Error("Production requests missing");

  const recorded: Recorded = { requests: [], turns: 0, editOutputs: [] };
  const slack = slackSimulator();
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, recorded, first, second),
    ),
    slack.handler,
  );

  // 1. The agent asks for the read and the plan in one request.
  await postMention("Ev_PLAN_SLACK_FIRST", ROOT_TS, QUESTION);
  await expect.poll(slack.visibleMessageCount, { timeout: 30_000 }).toBe(2);
  expect(textsOf(slack.messages)).toEqual([
    expect.stringContaining(
      "Sous Chef needs permission to read production requests and plan production in the shared plan",
    ),
    ANSWERS.asked,
  ]);
  const requestId = requestIdIn(slack.messages);
  const request = await readRequest(ORGANISATION_ID, owner, requestId);
  const items =
    isRecord(request) && Array.isArray(request.items) ? request.items : [];
  expect(items.map(itemId)).toEqual([
    "commerce.entity.read:production_requests:conversation",
    "commerce.entity.read:production_requests:owner",
    "commerce.entity.read:production_requests:admin",
    "commerce.entity.read:production_requests:operator",
    "commerce.entity.read:production_requests:viewer",
    "commerce.production_plan.edit",
  ]);
  expect(request).toMatchObject({ requesterRole: "operator" });

  // 2. The owner allows the request.
  const allowed = await allowAsPortal(ORGANISATION_ID, owner, requestId);
  expect(allowed.status, await allowed.clone().text()).toBe(200);

  // 3. The continued turn sends both quantities in one call. The thread
  //    gets one card, and the plan keeps its lines. An item name is text
  //    that a person wrote, so the card opens the Portal.
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(4);
  expect(textsOf(slack.messages)[0]).toBe(ALLOWED_NOTICE);
  expect(textsOf(slack.messages)[3]).toBe(ANSWERS.staged);
  expect(recorded.editOutputs).toHaveLength(1);
  const threadCard = slack.messages[2];
  expect(cardButtons(threadCard)).toEqual([
    "operation_review",
    "operation_refuse",
  ]);
  expect(threadCard?.blocks ?? "").not.toContain("Sesame cookie");
  expect(await planLines()).toEqual({});

  // 4. The operator who asked allows the card in the Portal. The server
  //    sets both lines, and the agent tells the thread the end.
  const shopOf = { organisationId: ORGANISATION_ID };
  const operator = { session: await sessionOf(SLACK_ACTOR_USER_ID) };
  const [card, ...otherCards] = await waitingOperations(shopOf, operator);
  expect(otherCards).toEqual([]);
  if (card === undefined) throw new Error("No card waits for the operator");
  const decided = await decideOperation(shopOf, operator, card, "allow");
  expect(decided.status, JSON.stringify(decided.body)).toBe(200);
  expect(await planLines()).toEqual({ [first]: "48", [second]: "60" });
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(5);
  expect(textsOf(slack.messages)[4]).toBe(ANSWERS.planned);
  expect(new Set(threadsOf(slack.messages))).toEqual(new Set([ROOT_TS]));

  task.meta.productionPlanSlack = {
    requests: { first, second },
    permissionRequest: request,
    card,
    cardAnswer: decided.body,
    posts: slack.messages.map(threadAndText),
    editOutputs: recorded.editOutputs,
    planAfter: await planLines(),
    modelRequests: recorded.requests.length,
  };
}

/**
 * Answers each model request. Turn 1 asks; turn 2 (the continued request)
 * reads the plan and sends two quantities in one call, which waits on a card;
 * turn 3 follows the allow of the card and tells the end.
 */
async function replyToModel(
  recorded: Recorded,
  first: string,
  second: string,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  recorded.requests.push(body);
  const offered = offeredToolNames(body);
  const id = `plan_slack_${String(recorded.requests.length)}`;
  const called = lastCalledTool(body);
  if (called === null) {
    recorded.turns += 1;
    if (recorded.turns === 1) {
      expect(offered).toContain("request_permission");
      return openRouterToolCall(
        "request_permission",
        {
          capabilityIds: ["commerce.production_plan.edit"],
          entityTypeReads: ["production_requests"],
        },
        `call_${id}`,
      );
    }
    if (recorded.turns === 2)
      expect(JSON.stringify(body.messages)).toContain(
        SLACK_PERMISSION_RESUME_TEXT,
      );
    if (recorded.turns === 3) return openRouterText(ANSWERS.planned, id);
    return offered.includes("production_plan_read")
      ? readPlan(id)
      : openRouterToolCall(
          "tool_search",
          { query: "production_plan_read production_plan_edit" },
          `call_${id}`,
        );
  }
  const output = requireLastToolOutput(body);
  switch (called) {
    case "request_permission":
      expect(output).toContain("permission_requested");
      return openRouterText(ANSWERS.asked, id);
    case "tool_search":
      return readPlan(id);
    case "production_plan_read":
      expect(output).toContain(first);
      return openRouterToolCall(
        "production_plan_edit",
        {
          locationId: LOCATION,
          edits: [
            { requestId: first, quantity: "48" },
            { requestId: second, quantity: "60" },
          ],
        },
        `call_${id}`,
      );
    case "production_plan_edit":
      recorded.editOutputs.push(output);
      return openRouterText(ANSWERS.staged, id);
    default:
      throw new Error(`Unexpected tool ${called}`);
  }
}

/** An active Organisation. The Slack fixture leaves its onboarding open. */
async function activateOrganisation(): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE organisation_onboarding SET lifecycle = 'active', activation_attempt_id = NULL, readiness_version = NULL, activation_receipt_id = 'receipt_plan_slack', activated_at = ? WHERE organisation_id = ?",
    )
    .bind(Date.now(), ORGANISATION_ID)
    .run();
}

/** The plan's lines as every open page and the agent read them. */
async function planLines(): Promise<Record<string, string>> {
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: ORGANISATION_ID,
    now: Date.now(),
  });
  const plan = await organisation.readProductionPlan({
    organisationId: ORGANISATION_ID,
    locationId: LOCATION,
  });
  if (!plan.ok) throw new Error(plan.error.code);
  return Object.fromEntries(
    plan.value.lines.map((line) => [line.requestId, line.quantity]),
  );
}

function itemId(item: unknown): unknown {
  return isRecord(item) ? item.itemId : null;
}

function textsOf(messages: readonly Record<string, string>[]): string[] {
  return messages.map((message) => message.text ?? "");
}

function threadsOf(messages: readonly Record<string, string>[]): string[] {
  return messages.map((message) => message.thread_ts ?? "");
}

function threadAndText(post: Record<string, string>) {
  return { thread: post.thread_ts, text: post.text };
}
