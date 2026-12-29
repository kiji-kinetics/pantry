import { env, exports } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { http, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { SLACK_PERMISSION_RESUME_TEXT } from "@kiji-kinetics/surface-slack/server/actors/connector-slack-case-work";
import type { FlowPolicyInput } from "@kiji-kinetics/authority/policy/information-flow/index";
import { sessionOf } from "./bake-slack-support";
import { lastCalledTool } from "./chat-permission-support";
import { raiseLabel } from "./held-exit-support";
import { network } from "./network";
import { decideOperation, waitingOperations } from "./operation-support";
import { installProductSource } from "./product-source-support";
import {
  allowAsPortal,
  givePortalHandles,
  readRequest,
  requestIdIn,
} from "./permission-request-support";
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
  signedSlackRequest,
  slackEnvelope,
  slackSimulator,
} from "./slack-journey-support";

/**
 * The shared email draft from a Slack thread: each change of the agent is one
 * call of the operation (FND-12), and the person who asked allows its card
 * before any text enters a draft that each member reads.
 *
 * An operator asks Pantry in a Slack channel to set the subject of the
 * organisation's shared email draft. The owner allows the draft capability
 * and the product reads in one prompt. The continued turn sends the subject
 * in one call. The thread gets one card. Its lines hold text that a person
 * wrote, so it shows no text in the thread and opens the Portal. The draft
 * has no subject until the operator allows the card there. The thread needs
 * no connection to the draft for a change.
 *
 * In the same thread the operator then asks Pantry to put a product
 * description into the email body. The card of that call waits for her too.
 *
 * Last, the turn reads something that only the operator may read. The call
 * waits on a card again, and she refuses it: the draft keeps its text.
 */
it(
  "changes the shared email draft from a Slack thread with one card for each call, which the operator who asked answers in the Portal",
  emailDraftLabelJourney,
  240_000,
);

const PRODUCT_ID = "product_email_label_e2e";
const COMMERCE_MERCHANT_ID = "merchant_bakery_c3_email_label";
const PRODUCT_DESCRIPTION =
  "Hazelnut praline layered in a dark chocolate shell.";
const SUBJECT = "Autumn gift boxes are here";
const SECOND_TS = "1787500000.000500";
const THIRD_TS = "1787500000.000600";
const PRIVATE_WORDS = "the private words of the operator";
const SUBJECT_QUESTION = `set the email draft subject to "${SUBJECT}"`;
const BODY_QUESTION = `put the praline description (${PRODUCT_ID}) into the email draft body`;
const PRIVATE_QUESTION = "add what I told you in private to the email draft";
const ANSWERS = {
  asked: "I asked an owner for permission to edit the email draft.",
  staged: "The card above waits for you.",
  edited: "I changed the email draft.",
  kept: "The email draft keeps its text.",
  refused: "I could not change the email draft.",
} as const;
const HELD_ANSWER = "This answer uses private content";
const ALLOWED_NOTICE =
  "An owner or admin allowed the permission. Sous Chef continues the request now.";

type Recorded = {
  readonly requests: Record<string, unknown>[];
  readonly toolOutputs: string[];
  /** The turns that the model started, the follow-up turns included. */
  turns: number;
  pending: ToolCall | null;
};

async function emailDraftLabelJourney(test: TestContext): Promise<void> {
  const fixture = await installSlackActorFixture();
  const owner = fixture.ownerSession;
  await givePortalHandles(ORGANISATION_ID);
  await activateOrganisation();
  await installProductSource({
    organisationId: ORGANISATION_ID,
    ownerUserId: owner.session.userId,
    merchantId: COMMERCE_MERCHANT_ID,
    productId: PRODUCT_ID,
    description: PRODUCT_DESCRIPTION,
  });
  const recorded: Recorded = {
    requests: [],
    toolOutputs: [],
    turns: 0,
    pending: null,
  };
  const slack = slackSimulator();
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, recorded),
    ),
    slack.handler,
  );

  // 1. The agent asks for the email draft tools and the product reads.
  await postMention("Ev_EMAIL_LABEL_SUBJECT", ROOT_TS, SUBJECT_QUESTION);
  await expect.poll(slack.visibleMessageCount, { timeout: 30_000 }).toBe(2);
  expect(textsOf(slack.messages)[1]).toBe(ANSWERS.asked);
  const requestId = requestIdIn(slack.messages);

  // 2. The owner allows the request. No thread is connected to the draft.
  const allowed = await allowAsPortal(ORGANISATION_ID, owner, requestId);
  expect(allowed.status, await allowed.clone().text()).toBe(200);

  // 3. The continued turn sends the subject in one call. The thread gets one
  //    card with no text of the draft, and the draft is not started.
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(4);
  expect(textsOf(slack.messages)[0]).toBe(ALLOWED_NOTICE);
  expect(textsOf(slack.messages)[3]).toBe(ANSWERS.staged);
  const subjectCard = slack.messages[2];
  expect(cardButtons(subjectCard)).toEqual([
    "operation_review",
    "operation_refuse",
  ]);
  expect(subjectCard?.blocks ?? "").not.toContain(SUBJECT);
  expect(await readEmailDraft()).toMatchObject({ kind: "not_started" });

  // 4. The operator who asked allows the card in the Portal. The server
  //    writes the subject, and the agent tells the thread the end.
  const first = await answerCard("allow");
  expect(first.card).toMatchObject({
    operation: "email_draft.edit",
    level: 1,
    facts: [
      { label: { en: "Subject" }, before: null, after: SUBJECT, written: true },
    ],
  });
  const subjectOnly = {
    kind: "active",
    revision: 2,
    draft: { subject: SUBJECT, body: "" },
  };
  expect(await readEmailDraft()).toMatchObject(subjectOnly);
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(5);
  expect(textsOf(slack.messages)[4]).toBe(ANSWERS.edited);

  // 5. A product description that the turn read waits on a card too, and
  //    enters the body after her allow.
  await postMention("Ev_EMAIL_LABEL_BODY", SECOND_TS, BODY_QUESTION);
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(7);
  expect(textsOf(slack.messages)[6]).toBe(ANSWERS.staged);
  expect(slack.messages[5]?.blocks ?? "").not.toContain(PRODUCT_DESCRIPTION);
  expect(await readEmailDraft()).toMatchObject(subjectOnly);
  await answerCard("allow");
  const withBody = {
    kind: "active",
    revision: 3,
    draft: { subject: SUBJECT, body: PRODUCT_DESCRIPTION },
  };
  expect(await readEmailDraft()).toMatchObject(withBody);
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(8);
  expect(textsOf(slack.messages)[7]).toBe(ANSWERS.edited);
  expect(new Set(threadsOf(slack.messages))).toEqual(new Set([ROOT_TS]));

  // 6. What only the operator may read waits for her as well. The thread
  //    gets the card with no text, and the answer of the agent is held,
  //    because the channel may not read what the turn read. She refuses the
  //    card, and the draft keeps its text.
  await postMention("Ev_EMAIL_LABEL_PRIVATE", THIRD_TS, PRIVATE_QUESTION);
  await expect.poll(slack.visibleMessageCount, { timeout: 60_000 }).toBe(10);
  expect(cardButtons(slack.messages[8])).toEqual([
    "operation_review",
    "operation_refuse",
  ]);
  expect(textsOf(slack.messages)[9]).toContain(HELD_ANSWER);
  const refusedCard = await answerCard("refuse");
  const afterStop = await readEmailDraft();
  expect(afterStop).toMatchObject(withBody);
  expect(JSON.stringify(afterStop)).not.toContain(PRIVATE_WORDS);
  expect(JSON.stringify(slack.messages)).not.toContain(PRIVATE_WORDS);
  expect(recorded.toolOutputs).toHaveLength(3);
  expect(recorded.toolOutputs.every(staged)).toBe(true);

  Object.assign(test.task.meta, {
    slackEmailDraftLabel: {
      modelRequests: recorded.requests.length,
      posts: slack.messages.map(threadAndText),
      permissionRequest: await readRequest(ORGANISATION_ID, owner, requestId),
      cards: [first.card, refusedCard.card],
      draft: afterStop,
    },
  });
}

/**
 * The operator who asked answers the one card that waits for her, in the
 * Portal.
 */
async function answerCard(answer: "allow" | "refuse") {
  const shop = { organisationId: ORGANISATION_ID };
  const operator = { session: await sessionOf(SLACK_ACTOR_USER_ID) };
  const [card, ...others] = await waitingOperations(shop, operator);
  expect(others).toEqual([]);
  if (card === undefined) throw new Error("No card waits for the operator");
  const decided = await decideOperation(shop, operator, card, answer);
  expect(decided.status, JSON.stringify(decided.body)).toBe(200);
  return { card, body: decided.body };
}

/**
 * Answers each model request from the conversation so far. A large catalogue
 * hides a tool behind tool_search, so the model searches first when the tool
 * that it needs is not offered.
 */
async function replyToModel(
  recorded: Recorded,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  recorded.requests.push(body);
  const offered = offeredToolNames(body);
  const id = `email_draft_label_${String(recorded.requests.length)}`;
  const text = JSON.stringify(body.messages);
  const called = lastCalledTool(body);
  if (called === null) {
    recorded.turns += 1;
    switch (recorded.turns) {
      case 1:
        // The agent lacks the draft tools and sees that it may ask.
        expect(offered).toContain("request_permission");
        expect(offered).not.toContain("email_draft_edit");
        return openRouterToolCall(
          "request_permission",
          {
            capabilityIds: [
              "marketing.email_draft.edit",
              "commerce.entity_plane.context",
            ],
            entityTypeReads: ["product"],
          },
          `call_${id}`,
        );
      case 2:
        expect(text).toContain(SLACK_PERMISSION_RESUME_TEXT);
        return callOrSearch(recorded, offered, id, {
          tool: "email_draft_edit",
          args: edits({ field: "subject", oldText: "", newText: SUBJECT }),
        });
      // The turn after an allow: the agent tells the end.
      case 3:
      case 5:
        return openRouterText(ANSWERS.edited, id);
      case 4:
        expect(text).toContain(BODY_QUESTION);
        return callOrSearch(recorded, offered, id, {
          tool: "product_description_draft_read",
          args: { productId: PRODUCT_ID },
        });
      case 6:
        expect(text).toContain(PRIVATE_QUESTION);
        await raiseLabel(await operatorOnly());
        return callOrSearch(recorded, offered, id, {
          tool: "email_draft_edit",
          args: edits({
            field: "body",
            oldText: PRODUCT_DESCRIPTION,
            newText: PRIVATE_WORDS,
          }),
        });
      // The turn after the refusal.
      default:
        return openRouterText(ANSWERS.kept, id);
    }
  }
  const output = requireLastToolOutput(body);
  switch (called) {
    case "request_permission":
      expect(output).toContain("permission_requested");
      return openRouterText(ANSWERS.asked, id);
    case "tool_search": {
      const pending = recorded.pending;
      if (pending === null) throw new Error("No tool waits for the search");
      recorded.pending = null;
      return openRouterToolCall(pending.tool, pending.args, `call_${id}`);
    }
    case "product_description_draft_read":
      expect(output).toContain(PRODUCT_DESCRIPTION);
      return callOrSearch(recorded, offered, id, {
        tool: "email_draft_edit",
        args: edits({
          field: "body",
          oldText: "",
          newText: PRODUCT_DESCRIPTION,
        }),
      });
    case "email_draft_edit":
      recorded.toolOutputs.push(output);
      return openRouterText(
        staged(output) ? ANSWERS.staged : ANSWERS.refused,
        id,
      );
    default:
      throw new Error(`Unexpected tool ${called}`);
  }
}

/** Whether the answer of a call says that its card waits. */
function staged(output: string): boolean {
  return output.includes("operation_staged");
}

/** The input of one call of the operation: one change of the draft. */
function edits(
  change: Readonly<{ field: string; oldText: string; newText: string }>,
): Record<string, unknown> {
  return { edits: [change] };
}

/** A read that only the person who asked in the thread may see. */
async function operatorOnly(): Promise<FlowPolicyInput> {
  const row = await fixtureDatabase()
    .prepare(
      `SELECT person_id AS personId FROM service_role_grant
     WHERE organisation_id = ? AND user_id = ?`,
    )
    .bind(ORGANISATION_ID, SLACK_ACTOR_USER_ID)
    .first<{ personId: string }>();
  if (row === null) throw new Error("The operator has no person");
  return {
    owner: { kind: "organisation", organisationId: ORGANISATION_ID },
    readers: [{ kind: "person", personId: row.personId }],
  };
}

type ToolCall = Readonly<{ tool: string; args: Record<string, unknown> }>;

/** Calls the tool when it is offered, or searches for it first. */
function callOrSearch(
  recorded: Recorded,
  offered: readonly string[],
  id: string,
  call: ToolCall,
): Response | Promise<Response> {
  if (offered.includes(call.tool))
    return openRouterToolCall(call.tool, call.args, `call_${id}`);
  recorded.pending = call;
  return openRouterToolCall("tool_search", { query: call.tool }, `call_${id}`);
}

async function postMention(
  eventId: string,
  ts: string,
  question: string,
): Promise<void> {
  const response = await exports.default.fetch(
    await signedSlackRequest(
      slackEnvelope({
        eventType: "app_mention",
        eventId,
        messageTs: ts,
        threadTs: ROOT_TS,
        text: `<@U0PANTRY> ${question}`,
      }),
    ),
  );
  expect(response.status).toBe(200);
}

/** An active Organisation. The Slack fixture leaves its onboarding open. */
async function activateOrganisation(): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE organisation_onboarding SET lifecycle = 'active', activation_attempt_id = NULL, readiness_version = NULL, activation_receipt_id = 'receipt_email_draft_label', activated_at = ? WHERE organisation_id = ?",
    )
    .bind(Date.now(), ORGANISATION_ID)
    .run();
}

/** The email draft as the Portal editor and the agent tools read it. */
async function readEmailDraft() {
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: ORGANISATION_ID,
    now: Date.now(),
  });
  const read = await organisation.readEmailDraft({
    organisationId: ORGANISATION_ID,
  });
  if (!read.ok) throw new Error(`Email draft unavailable: ${read.error.code}`);
  return read.value;
}

function textsOf(messages: readonly Record<string, string>[]): string[] {
  return messages.map(textOf);
}

function textOf(message: Record<string, string>): string {
  return message.text ?? "";
}

function threadsOf(messages: readonly Record<string, string>[]): string[] {
  return messages.map(threadOf);
}

function threadOf(message: Record<string, string>): string {
  return message.thread_ts ?? "";
}

function threadAndText(post: Record<string, string>) {
  return { thread: post.thread_ts, text: post.text };
}
