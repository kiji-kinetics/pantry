import { exports } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { anthropicTurnEffort, FakeAnthropicApi } from "./anthropic-support";
import { preparePortalChatJourney } from "./chat-journey-support";
import {
  connectAnthropicApiKey,
  textAnswer,
} from "./chatgpt-subscription-support";
import { commerceHeaders } from "./commerce-support";
import { network } from "./network";
import {
  ORGANISATION_ID,
  SLACK_ACTOR_USER_ID,
  signedSlackRequest,
  slackEnvelope,
  slackSimulator,
  threadAnswers,
} from "./slack-journey-support";

/**
 * Slack answers run on the reasoning effort that an owner or admin picks in
 * Portal. With no choice, a Slack answer on Claude uses the source's own
 * level, high. An operator cannot change the level. After an admin picks
 * "Fast", the next answer in a thread that is already open reaches Anthropic
 * at low effort. After the admin returns to "Standard", a new thread is at
 * high again.
 */
it(
  "answers Slack at the reasoning effort that an admin picks in Portal, also in an open thread",
  slackReasoningEffortJourney,
  120_000,
);

const ANTHROPIC_KEY = "sk-ant-api03-e2e-slack-reasoning-effort-0001";
const FIRST_THREAD = "1787502100.000001";
const FIRST_THREAD_REPLY = "1787502100.000002";
const SECOND_THREAD = "1787502200.000001";
const ANSWER = "The croissant dough is proofing.";

async function slackReasoningEffortJourney(test: TestContext): Promise<void> {
  const { session } = await preparePortalChatJourney();
  const anthropic = new FakeAnthropicApi(ANTHROPIC_KEY);
  anthropic.answer = textAnswer.bind(null, ANSWER);
  anthropic.install();
  const slack = slackSimulator();
  network.use(slack.handler);
  // The chat fixture starts on the Pantry-funded OpenRouter route.
  await connectAnthropicApiKey(ANTHROPIC_KEY);

  expect(await readEffort(session)).toEqual({ status: 200, effort: null });
  expect(
    await sendSlack("Ev_EFFORT_STANDARD", FIRST_THREAD, FIRST_THREAD),
  ).toBe("case_accepted");
  await expect
    .poll(threadAnswers.bind(null, slack.messages, FIRST_THREAD), {
      timeout: 30_000,
    })
    .toEqual([ANSWER]);
  expect(anthropic.requests.map(anthropicTurnEffort)).toEqual(["high"]);

  // An operator may read the level but not change it. Like every control
  // route, the refusal does not say that the route exists.
  await setRole("operator");
  const refused = await writeEffort(session, "low");
  expect(refused.status).toBe(404);
  expect(await readEffort(session)).toEqual({ status: 200, effort: null });
  await setRole("admin");

  const chosen = await writeEffort(session, "low");
  expect(chosen).toMatchObject({ status: 200, body: { effort: "low" } });
  expect(await readEffort(session)).toEqual({ status: 200, effort: "low" });

  // The thread is open. Its next answer takes the new level.
  expect(
    await sendSlack("Ev_EFFORT_FAST", FIRST_THREAD_REPLY, FIRST_THREAD),
  ).toBe("case_accepted");
  await expect
    .poll(threadAnswers.bind(null, slack.messages, FIRST_THREAD), {
      timeout: 30_000,
    })
    .toEqual([ANSWER, ANSWER]);
  expect(anthropic.requests.map(anthropicTurnEffort)).toEqual(["high", "low"]);

  const standard = await writeEffort(session, null);
  expect(standard).toMatchObject({ status: 200, body: { effort: null } });
  expect(
    await sendSlack("Ev_EFFORT_STANDARD_AGAIN", SECOND_THREAD, SECOND_THREAD),
  ).toBe("case_accepted");
  await expect
    .poll(threadAnswers.bind(null, slack.messages, SECOND_THREAD), {
      timeout: 30_000,
    })
    .toEqual([ANSWER]);
  expect(anthropic.requests.map(anthropicTurnEffort)).toEqual([
    "high",
    "low",
    "high",
  ]);

  Object.assign(test.task.meta, {
    slackReasoningEffort: {
      operatorWrite: refused,
      adminWrites: [chosen.body, standard.body],
      providerRequests: anthropic.requests.map(requestSummary),
      firstThread: threadAnswers(slack.messages, FIRST_THREAD),
      secondThread: threadAnswers(slack.messages, SECOND_THREAD),
    },
  });
}

function requestSummary(body: Record<string, unknown>): unknown {
  return { model: body.model, effort: anthropicTurnEffort(body) };
}

async function readEffort(
  session: IssuedControlSession,
): Promise<{ readonly status: number; readonly effort: unknown }> {
  const response = await exports.default.fetch(effortUrl(), {
    headers: commerceHeaders(session),
  });
  const body: unknown = await response.json();
  return {
    status: response.status,
    effort: isRecord(body) ? body.effort : undefined,
  };
}

async function writeEffort(
  session: IssuedControlSession,
  effort: "low" | "medium" | "high" | null,
): Promise<{ readonly status: number; readonly body: unknown }> {
  const request = commerceHeaders(session);
  request.set("idempotency-key", `e2e-slack-effort-${crypto.randomUUID()}`);
  const response = await exports.default.fetch(effortUrl(), {
    method: "PUT",
    headers: request,
    body: JSON.stringify({ effort }),
  });
  return { status: response.status, body: await response.json() };
}

function effortUrl(): string {
  return `https://localhost/v1/control/organisations/${ORGANISATION_ID}/inference/slack-reasoning-effort`;
}

/** The role of the person behind both the control session and Slack. */
async function setRole(role: "admin" | "operator"): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET role = ? WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(role, ORGANISATION_ID, SLACK_ACTOR_USER_ID)
    .run();
}

async function sendSlack(
  eventId: string,
  messageTs: string,
  threadTs: string,
): Promise<unknown> {
  const mention = messageTs === threadTs;
  const response = await exports.default.fetch(
    await signedSlackRequest(
      slackEnvelope({
        eventType: mention ? "app_mention" : "message",
        eventId,
        messageTs,
        threadTs,
        text: mention ? "<@U0PANTRY> How is the croissant dough?" : "And now?",
      }),
    ),
  );
  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  return isRecord(body) ? body.durableMode : null;
}
