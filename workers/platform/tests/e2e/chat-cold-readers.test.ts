// Plan 112: who reads and continues a cold chat, and which old chat the daily
// expiry keeps. An operator's role holds no Case context read
// (`context.case.read`), yet the operator opens and continues their own
// private chat after it went cold. A cold fork still needs that read: its
// creator, demoted to operator, is refused as for the warm fork, and when the
// admin role comes back the turn tells the model that the chat is a fork. In
// a second shop, the expiry keeps an old chat whose Case waits for an approval
// card that the owner can still decide, and deletes a plain old chat in the
// same pass; once the owner declines the card, the next pass deletes it too.
import { env } from "cloudflare:workers";
import { http, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";
import {
  isConversationId,
  newConversationId,
  type ConversationId,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { PLATFORM_DEFAULT_PI_MODEL } from "@kiji-kinetics/agent/actors/pi-model-transport";
import {
  cookieOrderShop,
  refundStep,
  type CookieOrder,
} from "./approval-wait-support";
import {
  choosePantryPlatform,
  preparePortalChatJourney,
} from "./chat-journey-support";
import {
  DAY,
  backdate,
  chatIds,
  chatPageAnswers,
  coldRows,
  dailyPass,
  grantSupportAdmin,
  patchChat,
  setRule,
} from "./chat-page-support";
import {
  REGISTER_BROWSER,
  registerObservation,
} from "./counter-register-support";
import {
  createConversation,
  installMemoryFixture,
  instruct,
  joinMember,
  post,
  storedConversation,
  workKind,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { network } from "./network";
import { controlRequest, memberMutation } from "./organisation-fixture";
import { listingNonce, postControl } from "./pi-sdk-effect-support";
import { ORGANISATION_ID, openRouterText } from "./slack-journey-support";
import { lastUserText } from "./slack-side-case-support";

declare module "vitest" {
  interface TaskMeta {
    chatColdReaders?: Record<string, unknown>;
  }
}

const NOTED = "Noted the supplier cutoff.";
const FACT =
  "Remember that our primary supplier closes next-day orders at noon Sydney time.";
const QUESTION = "When does our primary supplier close next-day orders?";
const REMEMBERED =
  "Our primary supplier closes next-day orders at noon Sydney time.";
const FORGOTTEN = "I do not know when the supplier closes orders.";
const COLD_TURN =
  "Earlier messages of this chat and their settled tool results are inherited history.";
const FORK_TURN =
  "This chat is a fork. Earlier messages and settled tool results are inherited history.";
const REFUND = "Refund the burnt cookie.";
const CARD = "The refund of the cookie waits for your approval.";

/** What the model was asked, and the order that the refund turn reads. */
const model = {
  calls: 0,
  questions: [] as string[],
  refunds: [] as Record<string, unknown>[],
  order: { id: "", revision: 0, cookieLineId: "" } as CookieOrder,
};

it(
  "opens and continues a cold chat for its operator, refuses a cold fork as a warm one, and keeps an old chat whose approval card waits",
  { timeout: 300_000 },
  async ({ task }: TestContext): Promise<void> => {
    const fixture = await installMemoryFixture();
    network.use(
      http.post("https://openrouter.ai/api/v1/chat/completions", answer),
    );
    const result = {
      ...(await coldReaders(fixture)),
      expiry: await approvalKeepsChat(fixture.author),
    };
    task.meta.chatColdReaders = result;
    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/chat/cold-chat-readers.json",
      { method: "PUT", body: JSON.stringify(result, null, 2) },
    );
    expect(written.status).toBe(200);
  },
);

async function coldReaders(
  fixture: MemoryFixture,
): Promise<Record<string, unknown>> {
  const { reviewer, organisationId, route } = fixture;
  const operator = await joinMember(organisationId, "cold-barista", "operator");

  // 1. At the counter, the operator tells the agent the supplier cutoff in
  //    a private chat from Café › Register. An administrator tells it in a
  //    chat of their own and forks that chat from its first answer.
  const counter = newConversationId();
  await registerTurn(fixture, operator, counter, "cold_counter_fact", FACT);
  const source = newConversationId();
  await createConversation(reviewer, source, route);
  await instruct(reviewer, source, "cold_source_fact");
  const fork = await forkFirstAnswer(fixture, reviewer, source);

  // 2. The owner makes the administrator an operator. The fork's history
  //    is another chat, so their message in the warm fork is refused.
  await changeRole(fixture, reviewer, "operator");
  const warmRefusal = await refusedTurn(fixture, reviewer, fork, "warm");

  // 3. 61 days later, the daily pass moves both chats cold. The plan has no
  //    rule, so nothing is deleted.
  await backdate(organisationId, [counter, fork], 61 * DAY);
  await dailyPass(organisationId, Date.now());
  for (const chat of [counter, fork])
    expect(await coldRows(organisationId, chat)).toMatchObject([
      { status: "cold" },
    ]);

  // 4. The operator opens the cold chat and reads it as before. Their next
  //    message continues it, and the answer uses the cutoff of the old part.
  expect(await chatPageAnswers(fixture, operator, counter)).toEqual([NOTED]);
  await registerTurn(fixture, operator, counter, "cold_counter_ask", QUESTION);
  expect(await chatPageAnswers(fixture, operator, counter)).toEqual([
    NOTED,
    REMEMBERED,
  ]);
  const counterTurn = model.questions.at(-1) ?? "";
  expect(counterTurn).toContain(COLD_TURN);
  expect(counterTurn).not.toContain(FORK_TURN);

  // 5. The cold fork still needs the Case context read: the demoted person
  //    gets the refusal of the warm fork.
  const coldRefusal = await refusedTurn(fixture, reviewer, fork, "cold");
  expect(coldRefusal).toEqual(warmRefusal);

  // 6. The owner gives the admin role back. The person continues the cold
  //    fork; the turn says that the chat is a fork, and the answer uses the
  //    cutoff of the source chat.
  await changeRole(fixture, reviewer, "admin");
  await instruct(reviewer, fork, "cold_fork_ask", QUESTION);
  expect((await chatPageAnswers(fixture, reviewer, fork)).at(-1)).toBe(
    REMEMBERED,
  );
  expect(model.questions.at(-1)).toContain(FORK_TURN);
  return {
    operatorColdChat: { opened: [NOTED], continued: REMEMBERED, COLD_TURN },
    coldFork: { warmRefusal, coldRefusal, afterAdminAgain: FORK_TURN },
  };
}

/**
 * The expiry in a second shop, the Slack actor's Organisation with its
 * Commerce: the agent proposes a refund in a Portal chat, and the chat's
 * Case waits for the owner's decision on the card.
 */
async function approvalKeepsChat(
  staff: Member,
): Promise<Record<string, unknown>> {
  const { session, fixture } = await preparePortalChatJourney();
  await choosePantryPlatform();
  model.order = await cookieOrderShop(fixture.selectedIntegrationAccountId);

  // 7. The owner asks for a refund, and the card waits. The owner's plain
  //    chat has one answer.
  const owner = { session };
  const waiting = newConversationId();
  await shopTurn(owner, waiting, REFUND);
  const nonce = listingNonce(model.refunds);
  const plain = newConversationId();
  await shopTurn(owner, plain, "Check the proofing schedule.");

  // 8. Kiji staff set the rule: old after 30 days, deleted 30 days later.
  //    Both chats had no message for 61 days. Past the notice, the daily
  //    pass deletes the plain chat and keeps the chat whose card waits.
  await grantSupportAdmin(staff);
  const changedAt = await setRule(staff, { listDays: 30, oldDays: 30 });
  await backdate(ORGANISATION_ID, [waiting, plain], 61 * DAY);
  await dailyPass(ORGANISATION_ID, changedAt + 31 * DAY);
  const afterFirstPass = await chatIds(ORGANISATION_ID);
  expect(afterFirstPass).toContain(waiting);
  expect(afterFirstPass).not.toContain(plain);

  // 9. The owner can still decide the card, and declines it. Nothing waits
  //    now, so the next pass deletes the chat.
  const declined = await postControl(
    session,
    `/${nonce}/rejection`,
    { reason: "merchant_declined" },
    "cold-readers-decline",
  );
  expect(declined.status, await declined.clone().text()).toBe(200);
  await settled(owner, waiting);
  await backdate(ORGANISATION_ID, [waiting], 61 * DAY);
  await dailyPass(ORGANISATION_ID, changedAt + 32 * DAY);
  expect(await chatIds(ORGANISATION_ID)).not.toContain(waiting);
  return {
    rule: { listDays: 30, oldDays: 30 },
    firstPass: { keptWaitingCard: waiting, deletedPlainChat: plain },
    declineStatus: declined.status,
    secondPass: { deletedDeclinedChat: waiting },
  };
}

/** The scripted model: it answers from what each request tells it. */
async function answer({
  request,
}: Parameters<HttpResponseResolver>[0]): Promise<Response> {
  model.calls += 1;
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  const text = JSON.stringify(body);
  // A later chat's context may name the refund message of another Case: the
  // refund turn is the one whose current request asks for it.
  const last = lastUserText(body);
  if (last.slice(last.lastIndexOf("Current user request")).includes(REFUND)) {
    model.refunds.push(body);
    const step = model.refunds.length - 1;
    return refundStep(step, model.order, body, "cold_refund", CARD);
  }
  if (!text.includes(QUESTION)) return reply(NOTED, "cold_noted");
  model.questions.push(text);
  return reply(
    text.includes("noon Sydney time") ? REMEMBERED : FORGOTTEN,
    "cold_answer",
  );
}

function reply(text: string, id: string): Response {
  return openRouterText(JSON.stringify({ kind: "reply", text }), id);
}

/** A message from Café › Register, the page from which an operator writes. */
function registerMessage(
  fixture: MemoryFixture,
  person: Member,
  chat: ConversationId,
  requestId: string,
  text: string,
): Promise<Response> {
  return post(person, fixture.paths.chat, {
    kind: "message",
    conversationId: chat,
    requestId,
    model: fixture.route.model,
    text,
    browserContext: {
      kind: "available",
      binding: { browserInstanceId: REGISTER_BROWSER, conversationId: chat },
    },
    surfaceObservation: registerObservation("Empty"),
  });
}

async function registerTurn(
  ...args: Parameters<typeof registerMessage>
): Promise<void> {
  const sent = await registerMessage(...args);
  expect(sent.status, await sent.clone().text()).toBe(200);
  await expect
    .poll(workKind.bind(null, args[1], args[2]), { timeout: 25_000 })
    .toBe("ready");
}

/** A Register message that the chat refuses, with no model request. */
async function refusedTurn(
  fixture: MemoryFixture,
  person: Member,
  chat: ConversationId,
  label: string,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const calls = model.calls;
  const refused = await registerMessage(
    fixture,
    person,
    chat,
    `cold_refused_${label}`,
    QUESTION,
  );
  const body: unknown = await refused.json();
  expect(refused.status, JSON.stringify(body)).toBe(403);
  expect(body).toMatchObject({ code: "chat_history_forbidden" });
  expect(model.calls).toBe(calls);
  return { status: refused.status, body };
}

async function forkFirstAnswer(
  fixture: MemoryFixture,
  person: Member,
  source: ConversationId,
): Promise<ConversationId> {
  const stored = await storedConversation(person, source);
  const messageId = stored?.conversation.historyBindings[0]?.responseId;
  if (typeof messageId !== "string") throw new Error("first answer missing");
  const forked = await patchChat(
    fixture,
    source,
    { action: "fork", operationId: crypto.randomUUID(), messageId },
    person,
  );
  const body: unknown = await forked.json();
  if (!isRecord(body) || !isConversationId(body.conversationId))
    throw new Error(`Fork failed: ${JSON.stringify(body)}`);
  return body.conversationId;
}

/** The owner changes the role of a member on the members page. */
async function changeRole(
  fixture: MemoryFixture,
  member: Member,
  role: "admin" | "operator",
): Promise<void> {
  const changed = await memberMutation(
    fixture.organisationId,
    fixture.author,
    member,
    "PATCH",
    { role },
  );
  expect(changed.status, await changed.clone().text()).toBe(200);
}

type Person = Parameters<typeof controlRequest>[0];

/** A message of the second shop's owner, and its finished turn. */
async function shopTurn(
  owner: Person,
  chat: ConversationId,
  text: string,
): Promise<void> {
  const sent = await controlRequest(
    owner,
    `/v1/control/organisations/${ORGANISATION_ID}/chat`,
    {
      kind: "message",
      conversationId: chat,
      requestId: `request_${chat}`,
      model: PLATFORM_DEFAULT_PI_MODEL,
      text,
    },
  );
  expect(sent.status, await sent.clone().text()).toBe(200);
  await settled(owner, chat);
}

async function settled(owner: Person, chat: ConversationId): Promise<void> {
  const path = `/v1/control/organisations/${ORGANISATION_ID}/chat?view=state&conversation=${chat}`;
  const work = async (): Promise<unknown> => {
    const raw: unknown = await (await controlRequest(owner, path, null)).json();
    return isRecord(raw) && isRecord(raw.work) ? raw.work.kind : null;
  };
  await expect.poll(work, { timeout: 45_000, interval: 250 }).toBe("ready");
}
