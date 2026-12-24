// How a shop pays for Kiji AI (BIL-01). Kiji staff open a wallet for a shop
// that used Kiji AI for free. It starts with the trial of its owner. Each
// answer takes two times its cost. The operations channel hears one time that
// little is left, and one time that nothing is left. The answer that empties
// the wallet still arrives, and Kiji pays its last part. After it, the chat
// says why no answer comes, and no model is called. The shop's own account
// works on, and an amount that is added starts Kiji AI again. The second shop
// of the same owner gets no second trial. In Slack a thread hears why it gets
// no answer, and the same thread goes on after an amount is added. Mail waits
// in the Inbox and gets its draft later.
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { http, type HttpResponseResolver } from "msw";
import { expect, it } from "vitest";
import {
  newConversationId,
  type ConversationId,
} from "@kiji-kinetics/control-api";
import { AI_BALANCE_USED_UP } from "@kiji-kinetics/control-api/portal/ai-balance";
import { PLATFORM_DEFAULT_PI_MODEL } from "@kiji-kinetics/agent/actors/pi-model-transport";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { setUpMailbox } from "@kiji-kinetics/area-inbox/ui/features/mail-setup/turn-on";
import { isRecord } from "@kiji-kinetics/std";

import { currentRequest } from "./chat-permission-support";
import { grantSupportAdmin } from "./chat-page-support";
import { commerceWorkspace } from "./commerce-support";
import {
  acceptMailboxModel,
  arriveAndEvaluate,
  connectGmailMailbox,
  DraftingAgent,
  FakeGmailMailbox,
  finishReplyTurns,
  mailboxConnector,
  portalSetupTransport,
  readReplyTurns,
  runDueMailWork,
} from "./gmail-mailbox-support";
import {
  controlPaths,
  createConversation,
  installMemoryFixture,
  instruct,
  post,
  storedConversation,
  workKind,
  type Member,
} from "./memory-support";
import { network } from "./network";
import {
  activateOrganisation,
  controlRequest,
  selectModelRoute,
} from "./organisation-fixture";
import { ReadAgent, readOnPage } from "./read-journey-support";
import {
  cardButtons,
  installOperationsChannel,
  installSlackActorFixture,
  openRouterText,
  openRouterUsage,
  ORGANISATION_ID,
  postMention,
  ROOT_TS,
  slackSimulator,
  threadAnswers,
} from "./slack-journey-support";

/** What the model writes for each question, in tokens. 1,000 cost the shop ¥2.40. */
const WRITTEN: Readonly<Record<string, number>> = {
  "Plan the week.": 40_000,
  "Plan the month.": 132_000,
  "Plan the year.": 80_000,
};
const SHORT_QUESTION = "How long does a croissant proof?";

it(
  "takes each answer from the balance, tells the shop before the end, and starts again after an amount is added",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    await installOperationsChannel(organisationId, owner.userId);
    await grantSupportAdmin(admin);
    const slack = slackSimulator();
    const model = new CountingModel();
    network.use(model.handler, slack.handler);
    const chat = newConversationId();
    await createConversation(owner, chat, fixture.route);

    // 1. With no wallet, Kiji AI is free.
    await instruct(owner, chat, "request_free", SHORT_QUESTION);
    expect(await balance(owner)).toEqual({ balance: null });

    // 2. A person of the shop cannot open the wallet. Kiji staff can, one time.
    expect((await openWallet(owner, organisationId, "JPY")).status).not.toBe(
      200,
    );
    expect((await openWallet(admin, organisationId, "EUR")).status).toBe(422);
    const trial = {
      balance: {
        state: "ready",
        currency: "JPY",
        leftMinor: 500,
        totalMinor: 500,
      },
    };
    for (let time = 0; time < 2; time += 1)
      expect(await openWallet(admin, organisationId, "JPY")).toMatchObject({
        status: 200,
        body: trial,
      });
    expect(await openWallet(admin, organisationId, "USD")).toMatchObject({
      status: 409,
      body: { error: "ai_wallet_currency_fixed" },
    });
    expect(await balance(owner)).toEqual(trial);
    expect((await readOnPage(viewer, "ai_balance.read", {})).status).toBe(403);

    // 3. The first answer costs Kiji 30 cents, so the shop pays ¥96.
    await instruct(owner, chat, "request_week", "Plan the week.");
    expect(await balance(owner)).toMatchObject({
      balance: { state: "ready", leftMinor: 404 },
    });
    expect(slack.messages).toEqual([]);

    // 4. The second one takes ¥316.80. More than 80% is used.
    await instruct(owner, chat, "request_month", "Plan the month.");
    await expect.poll(slack.visibleMessageCount).toBe(1);
    expect(await balance(owner)).toMatchObject({
      balance: { state: "low", leftMinor: 87 },
    });
    expect(slack.messages[0]?.text).toContain("¥87 left of ¥500");

    // 5. The third one costs ¥192 and still arrives. The shop pays the last
    //    ¥87.20, and the channel hears that Kiji AI stops.
    await instruct(owner, chat, "request_year", "Plan the year.");
    await expect.poll(slack.visibleMessageCount).toBe(2);
    expect(await balance(owner)).toMatchObject({
      balance: { state: "used_up", leftMinor: 0, totalMinor: 500 },
    });
    const card = slack.messages[1];
    if (card === undefined) throw new Error("The card is missing");
    expect(card.text).toContain(AI_BALANCE_USED_UP);
    expect(card.blocks).toContain("/billing");
    expect(await use(owner)).toMatchObject({
      currency: "JPY",
      amounts: "charged",
      answers: 4,
      amountMinor: 500,
    });

    // 6. The chat now says why no answer comes. No model is called, and the
    //    channel hears nothing again.
    const calls = model.calls;
    expect(await refusedTurn(owner, chat, "request_stopped")).toContain(
      AI_BALANCE_USED_UP,
    );
    expect(model.calls).toBe(calls);
    expect(slack.messages).toHaveLength(2);

    // 7. An amount is added. The owner tries the same question again, and it
    //    gets its answer. The agent of the owner says what is left.
    await addAmount(organisationId, 1_000);
    const retried = await post(owner, fixture.paths.chat, {
      kind: "retry",
      conversationId: chat,
      requestId: "request_stopped",
      model: fixture.route.model,
    });
    expect(retried.status, await retried.clone().text()).toBe(200);
    await expect
      .poll(() => workKind(owner, chat), { timeout: 25_000 })
      .toBe("ready");
    expect(model.calls).toBe(calls + 1);
    const agent = new ReadAgent();
    agent.listen();
    const asked = await agent.ask(fixture, owner, {
      question: "How much Kiji AI do we have left?",
      tool: "ai_balance_read",
      input: {},
    });
    expect(asked.found.slice(0, 3)).toContain("ai_balance_read");
    expect(asked.answer).toMatchObject({
      balance: { state: "ready", currency: "JPY", totalMinor: 1_500 },
    });

    // 8. The owner opens a second shop. It gets a wallet with no trial.
    const second = await commerceWorkspace(owner, "Second shop");
    await activateOrganisation(second);
    const secondWallet = await openWallet(admin, second, "USD");
    expect(secondWallet).toMatchObject({
      status: 200,
      body: { balance: { state: "used_up", currency: "USD", totalMinor: 0 } },
    });

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/billing/kiji-ai-wallet.json",
      {
        method: "PUT",
        body: JSON.stringify({
          cards: slack.messages.map(({ text }) => text),
          buttons: cardButtons(card),
          use: await use(owner),
          agent: asked.answer,
          secondShop: secondWallet.body,
        }),
      },
    );
    expect(written.status, await written.text()).toBe(200);
  },
);

it(
  "does not stop a shop that pays its own AI account",
  { timeout: 120_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    await grantSupportAdmin(admin);
    const model = new CountingModel();
    network.use(model.handler);
    await openWallet(admin, organisationId, "USD");
    await emptyWallet(organisationId);
    const chat = newConversationId();
    await createConversation(owner, chat, fixture.route);
    expect(await refusedTurn(owner, chat, "request_empty")).toContain(
      AI_BALANCE_USED_UP,
    );
    expect(model.calls).toBe(0);

    const route = await selectModelRoute(
      organisationId,
      owner,
      "organisation_openai_api_key",
    );
    let ownCalls = 0;
    network.use(
      http.post("https://api.openai.com/v1/*", () => {
        ownCalls += 1;
        return new Response("The provider of the shop answers.", {
          status: 500,
        });
      }),
    );
    const ownChat = newConversationId();
    await createConversation(owner, ownChat, route);
    expect(await refusedTurn(owner, ownChat, "request_own")).not.toContain(
      AI_BALANCE_USED_UP,
    );
    expect(ownCalls).toBeGreaterThan(0);
    expect(await use(owner)).toMatchObject({ answers: 0, amountMinor: 0 });
  },
);

it(
  "tells a Slack thread why no answer comes, and goes on in the same thread",
  { timeout: 240_000 },
  async (): Promise<void> => {
    await installSlackActorFixture();
    const slack = slackSimulator();
    const model = new CountingModel();
    network.use(model.handler, slack.handler);
    const organisation = await organisationOf(ORGANISATION_ID);
    expect(
      await organisation.openAiWallet({
        organisationId: ORGANISATION_ID,
        opening: { currency: "USD", trialMicro: 1_000, openedBy: "staff" },
      }),
    ).toMatchObject({ ok: true, value: { state: "ready" } });
    const thread = () => threadAnswers(slack.messages, ROOT_TS);

    // 1. The first answer costs more than the balance. It still arrives.
    await postMention("Ev_WALLET_1", ROOT_TS, SHORT_QUESTION);
    await expect.poll(thread, { timeout: 30_000 }).toEqual(["Answer 1."]);
    await expect
      .poll(() => channelCards(slack.messages), { timeout: 30_000 })
      .toHaveLength(1);

    // 2. The next question gets the reason and the way to go on.
    await postMention(
      "Ev_WALLET_2",
      "1787500000.000002",
      "And a brioche?",
      ROOT_TS,
    );
    await expect.poll(() => thread().length, { timeout: 60_000 }).toBe(2);
    expect(thread()[1]).toContain(AI_BALANCE_USED_UP);
    expect(model.calls).toBe(1);

    // 3. An amount is added. The same thread answers again.
    await addAmount(ORGANISATION_ID, 20);
    await postMention(
      "Ev_WALLET_3",
      "1787500000.000003",
      "And a baguette?",
      ROOT_TS,
    );
    await expect.poll(() => thread().length, { timeout: 60_000 }).toBe(3);
    expect(thread()[2]).toBe("Answer 2.");
    expect(channelCards(slack.messages)).toHaveLength(1);
  },
);

function writtenFor(request: string): number {
  const question = Object.keys(WRITTEN).find((one) => request.includes(one));
  return question === undefined ? 200 : (WRITTEN[question] ?? 200);
}

it(
  "keeps mail in the Inbox while the balance is empty, and drafts it after an amount is added",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    await grantSupportAdmin(admin);
    const gmail = new FakeGmailMailbox({
      address: "orders@example.test",
      sender: "Customer <customer@example.test>",
      subject: "A tart order",
      text: "Is my tart order ready for Friday?",
    });
    gmail.serve();
    const model = new DraftingAgent("Your tart order is ready on Friday.");
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        model.answer.bind(model),
      ),
    );
    const account = await connectGmailMailbox(organisationId, owner, {
      label: "wallet",
      address: "orders@example.test",
    });
    await acceptMailboxModel(organisationId, owner);
    await setUpMailbox(
      portalSetupTransport(owner),
      { organisationId, integrationAccountId: account },
      { kind: "automatic" },
      true,
      null,
      "en",
    );
    const connector = await mailboxConnector(organisationId, account);
    await runDueMailWork(connector);
    await openWallet(admin, organisationId, "JPY");
    await emptyWallet(organisationId);
    const callsBefore = model.models.length;

    // 1. The mail arrives and stays. No model reads it.
    expect(
      await arriveAndEvaluate(
        gmail,
        owner,
        organisationId,
        `/v1/control/organisations/${organisationId}/agent-mailboxes/${account}`,
        connector,
        ["tart_order"],
      ),
    ).toMatchObject({ kind: "evaluated", admitted: 1 });
    await runDueMailWork(connector);
    expect(model.models).toHaveLength(callsBefore);
    expect(gmail.drafts.size).toBe(0);
    expect(await runInDurableObject(connector, readReplyTurns)).toHaveLength(1);

    // 2. An amount is added. The next try writes the draft.
    await addAmount(organisationId, 1_000);
    await finishReplyTurns(connector);
    expect(gmail.drafts.size).toBe(1);
    expect(gmail.unexpected).toEqual([]);
  },
);

/** Kiji AI: it answers each question, and counts its calls. */
class CountingModel {
  calls = 0;

  readonly handler = http.post(
    "https://openrouter.ai/api/v1/chat/completions",
    this.answer.bind(this),
  );

  private async answer({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> {
    const body: unknown = await request.json();
    if (!isRecord(body)) throw new Error("Invalid model request");
    expect(body.model).toBe(PLATFORM_DEFAULT_PI_MODEL);
    this.calls += 1;
    return openRouterText(
      `Answer ${String(this.calls)}.`,
      `wallet_${String(this.calls)}`,
      openRouterUsage(0, 0, writtenFor(currentRequest(body))),
    );
  }
}

async function openWallet(
  person: Member,
  organisationId: OrganisationId,
  currency: string,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await controlRequest(
    person,
    `/v1/control/operator/organisations/${organisationId}/ai-wallet`,
    { currency },
    "PUT",
  );
  return { status: response.status, body: await response.json() };
}

async function balance(person: Member): Promise<unknown> {
  const { status, body } = await readOnPage(person, "ai_balance.read", {});
  expect(status, JSON.stringify(body)).toBe(200);
  return isRecord(body) ? body.view : null;
}

async function use(person: Member): Promise<unknown> {
  const { body } = await readOnPage(person, "ai_use.read", { month: "this" });
  return isRecord(body) ? body.view : null;
}

/** Asks in the chat and gives the words that the chat shows for the refusal. */
async function refusedTurn(
  person: Member,
  chat: ConversationId,
  requestId: string,
): Promise<string> {
  const stored = await storedConversation(person, chat);
  const started = await post(person, controlPaths(person.organisationId).chat, {
    kind: "message",
    conversationId: chat,
    requestId,
    model: stored?.conversation.modelRoute.model,
    text: SHORT_QUESTION,
    browserContext: { kind: "unavailable" },
  });
  expect(started.status, await started.clone().text()).toBe(200);
  const work = async () =>
    (await storedConversation(person, chat))?.conversation.work;
  await expect.poll(work, { timeout: 25_000 }).toMatchObject({
    kind: "failed",
  });
  return JSON.stringify(await work());
}

function organisationOf(organisationId: OrganisationId) {
  return requireActiveOrganisationActor({
    env,
    organisationId,
    now: Date.now(),
  });
}

/** Credits come later, so the journey puts an amount into the wallet itself. */
async function addAmount(
  organisationId: OrganisationId,
  units: number,
): Promise<void> {
  await inWallet(
    organisationId,
    `INSERT INTO ai_wallet_amount (amount_id, amount_micro, added_at)
     VALUES ('journey', ${String(units * 1_000_000)}, ${String(Date.now())})`,
  );
}

async function emptyWallet(organisationId: OrganisationId): Promise<void> {
  await inWallet(
    organisationId,
    "UPDATE ai_wallet_amount SET used_micro = amount_micro",
  );
}

async function inWallet(
  organisationId: OrganisationId,
  statement: string,
): Promise<void> {
  await runInDurableObject(
    await organisationOf(organisationId),
    (_actor: unknown, state: DurableObjectState) => {
      state.storage.sql.exec(statement);
    },
  );
}

/** The cards that no thread holds. */
function channelCards(
  messages: readonly Record<string, string>[],
): readonly Record<string, string>[] {
  return messages.filter(({ thread_ts }) => thread_ts === undefined);
}
