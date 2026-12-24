// A shop answers its mail on its own AI account (INB-01, FND-04). An owner
// connects an OpenAI, an Anthropic or a Gemini API key. Before new mail goes
// to that provider, the mailbox setup shows who receives the mail, how long
// the provider keeps it and what must be true of the account, and an owner
// or admin accepts that. Each change of the provider asks again, and the mail
// that waited gets its draft from the provider that the owner accepted. On a
// ChatGPT sign-in the mail waits: the person of that account chooses model
// training there, so Kiji reviewed no such route. Kiji AI gets no mail of a
// shop that uses its own account.
import { runInDurableObject } from "cloudflare:test";
import { expect, it, type TestContext } from "vitest";
import { http } from "msw";
import {
  encodeMailboxSetupAgentChoice,
  mailboxModelConsentRequest,
  type MailboxModelReview,
} from "@kiji-kinetics/control-api";
import { setUpMailbox } from "@kiji-kinetics/area-inbox/ui/features/mail-setup/turn-on";
import { changeAiAccount } from "./ai-account-support";
import { FakeAnthropicApi } from "./anthropic-support";
import {
  FakeOpenAiApi,
  FakeOpenAiSignIn,
  signInWithChatGpt,
  textAnswer,
  type ChatGptAnswer,
} from "./chatgpt-subscription-support";
import { FakeGemini } from "./gemini-support";
import { installMemoryFixture } from "./memory-support";
import { network } from "./network";
import {
  arriveAndEvaluate,
  connectGmailMailbox,
  draftBody,
  DraftingAgent,
  FakeGmailMailbox,
  finishReplyTurns,
  mailboxConnector,
  portalSetupTransport,
  readPlan,
  readReplyTurns,
  reviewOf,
  runDueMailWork,
  sendAs,
} from "./gmail-mailbox-support";

const ADDRESS = "own-key@example.test";
const CUSTOMER_TEXT = "Can you add ten cases of butter to my order?";
const OPENAI_KEY = "sk-project-e2e-mailbox-own-key-0001";
const ANTHROPIC_KEY = "sk-ant-api03-e2e-mailbox-own-key-0001";
const GEMINI_KEY = "AIzaE2EMailboxOwnKeyJourney000000000001";

/** Each account, with what its setup must show before the owner accepts. */
const ACCOUNTS = [
  {
    source: "organisation_openai_api_key",
    apiKey: OPENAI_KEY,
    review: {
      keySource: "organisation_byo",
      provider: "openai",
      model: "gpt-5.6-luna",
      name: "GPT-5.6 Luna",
      recipients: "OpenAI",
      retention: { everyDays: 30, flaggedDays: 30 },
      accountCondition: "data_sharing_off",
    },
  },
  {
    source: "organisation_anthropic_api_key",
    apiKey: ANTHROPIC_KEY,
    review: {
      keySource: "organisation_byo",
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      name: "Claude Sonnet 5.5",
      recipients: "Anthropic",
      retention: { everyDays: 30, flaggedDays: 730 },
      accountCondition: null,
    },
  },
  {
    source: "organisation_google_api_key",
    apiKey: GEMINI_KEY,
    review: {
      keySource: "organisation_byo",
      provider: "google",
      model: "gemini-4-hydrogen",
      name: "Gemini 4 Hydrogen",
      recipients: "Google",
      retention: { everyDays: 55, flaggedDays: 55 },
      accountCondition: "billing_on",
    },
  },
] as const;

it(
  "answers mail on the shop's own OpenAI, Anthropic and Gemini keys after the owner accepts each provider's terms, and holds mail on a ChatGPT sign-in",
  { timeout: 300_000 },
  ownKeyMailJourney,
);

async function ownKeyMailJourney({ task }: TestContext): Promise<void> {
  const {
    organisationId,
    author: owner,
    viewer,
  } = await installMemoryFixture();
  const gmail = new FakeGmailMailbox({
    address: ADDRESS,
    sender: "Customer <customer@example.test>",
    subject: "Butter",
    text: CUSTOMER_TEXT,
  });
  gmail.serve();
  const kijiAi = new DraftingAgent("Kiji AI must not write this.");
  const openai = new FakeOpenAiApi(OPENAI_KEY);
  const anthropic = new FakeAnthropicApi(ANTHROPIC_KEY);
  const gemini = new FakeGemini(GEMINI_KEY);
  const signIn = new FakeOpenAiSignIn();
  openai.install();
  anthropic.install();
  gemini.install();
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      kijiAi.answer.bind(kijiAi),
    ),
  );
  openai.answer = (_request, index) => replyTurnStep("openai", index);
  anthropic.answer = (_request, index) => replyTurnStep("anthropic", index);
  for (const index of [0, 1, 2])
    gemini.answers.push(() => geminiParts(replyTurnStep("google", index)));
  /** The requests that each provider got, as text. */
  const received = () => ({
    openai: openai.modelRequests.map(({ body }) => JSON.stringify(body)),
    anthropic: anthropic.requests.map((body) => JSON.stringify(body)),
    google: gemini.requests.map(({ body }) => JSON.stringify(body)),
  });

  const account = await connectGmailMailbox(organisationId, owner, {
    label: "ownkey",
    address: ADDRESS,
  });
  const mailboxPath = `/v1/control/organisations/${organisationId}/agent-mailboxes/${account}`;
  const plan = async () =>
    (
      await readPlan(
        owner,
        `${mailboxPath}/setup?agent=${encodeURIComponent(encodeMailboxSetupAgentChoice({ kind: "automatic" }))}`,
      )
    ).plan;
  const turnOn = (accepted: MailboxModelReview | null) =>
    setUpMailbox(
      portalSetupTransport(owner),
      { organisationId, integrationAccountId: account },
      { kind: "automatic" },
      true,
      accepted,
      "en",
    );
  const useAccount = async (body: Readonly<Record<string, unknown>>) =>
    expect(
      await changeAiAccount(
        owner.session,
        organisationId,
        `own-key-${crypto.randomUUID()}`,
        body,
      ),
    ).toMatchObject({ status: 200 });

  // 1. The shop uses its own OpenAI key. The mailbox does not turn on before
  //    the owner accepts OpenAI's terms, and it does with the acceptance.
  const [first] = ACCOUNTS;
  await useAccount({ selection: { kind: first.source }, apiKey: first.apiKey });
  await expect(turnOn(null)).rejects.toThrow();
  await turnOn(reviewOf(await plan()));
  expect((await plan())?.model).toMatchObject({
    kind: "approved",
    review: first.review,
  });
  const connector = await mailboxConnector(organisationId, account);
  await runDueMailWork(connector);
  const arrive = async (thread: string) =>
    expect(
      await arriveAndEvaluate(
        gmail,
        owner,
        organisationId,
        mailboxPath,
        connector,
        [thread],
      ),
    ).toMatchObject({ kind: "evaluated", admitted: 1 });
  await arrive("on_openai");
  await finishReplyTurns(connector);
  expect(drafts(gmail)).toEqual([draftOf("openai")]);

  // 2. The owner moves the shop to its Anthropic key, then to its Gemini key.
  //    Each time the setup shows the new provider's terms, and new mail waits:
  //    the provider gets none of it. A viewer cannot accept. The owner does,
  //    and the mail that waited gets its draft from the new provider.
  for (const { source, apiKey, review } of ACCOUNTS.slice(1)) {
    await useAccount({ selection: { kind: source }, apiKey });
    const setup = await plan();
    expect(setup?.model).toMatchObject({ kind: "consent_needed", review });
    const waiting = drafts(gmail);
    await arrive(`on_${review.provider}`);
    await runDueMailWork(connector);
    expect(drafts(gmail)).toEqual(waiting);
    expect(received()[review.provider]).toEqual([]);

    const consent = mailboxModelConsentRequest(reviewOf(setup));
    const accept = `${mailboxPath}/model-consent`;
    expect(await sendAs(viewer, accept, consent)).toMatchObject({
      status: 404,
    });
    expect(await sendAs(owner, accept, consent)).toMatchObject({ status: 200 });
    await finishReplyTurns(connector);
    expect(drafts(gmail)).toEqual([...waiting, draftOf(review.provider)]);
  }

  // 3. The shop moves to a ChatGPT sign-in. The setup offers no terms to
  //    accept, and new mail waits.
  signIn.install();
  await signInWithChatGpt(signIn, {
    organisationId,
    userId: owner.userId,
    reconnect: false,
  });
  await useAccount({ selection: { kind: "codex_subscription" } });
  expect((await plan())?.model).toMatchObject({ kind: "not_reviewed" });
  const beforeSignIn = drafts(gmail);
  await arrive("on_chatgpt");
  await runDueMailWork(connector);
  expect(drafts(gmail)).toEqual(beforeSignIn);
  expect(await runInDurableObject(connector, readReplyTurns)).toHaveLength(1);
  expect(signIn.modelRequests).toEqual([]);

  // 4. Each provider got the customer's text of its own turn. Kiji AI got
  //    no request.
  const requests = received();
  for (const provider of ["openai", "anthropic", "google"] as const)
    expect(
      requests[provider].some((body) => body.includes(CUSTOMER_TEXT)),
      provider,
    ).toBe(true);
  expect(kijiAi.models).toEqual([]);
  expect(gmail.unexpected).toEqual([]);

  Object.assign(task.meta, {
    mailboxOwnKey: {
      accounts: ACCOUNTS.map(({ source, review }) => ({ source, review })),
      drafts: drafts(gmail),
      requestsByProvider: Object.fromEntries(
        Object.entries(requests).map(([name, sent]) => [name, sent.length]),
      ),
      kijiAiRequests: kijiAi.models.length,
      chatGptSignIn: "waits",
    },
  });
}

function draftOf(provider: string): string {
  return `We added ten cases of butter (${provider}).`;
}

/** One reply turn of a provider: read the Case, draft the reply, stop. */
function replyTurnStep(provider: string, index: number): ChatGptAnswer {
  switch (index) {
    case 0:
      return {
        kind: "tool_call",
        name: "read_email_case",
        arguments: {},
        callId: `call_${provider}_case`,
      };
    case 1:
      return {
        kind: "tool_call",
        name: "email_reply_for_approval",
        arguments: { body: draftOf(provider), sources: null },
        callId: `call_${provider}_draft`,
      };
    default:
      return textAnswer("Prepared for review.");
  }
}

function geminiParts(answer: ChatGptAnswer): readonly unknown[] {
  return answer.kind === "text"
    ? [{ text: answer.text }]
    : [{ functionCall: { name: answer.name, args: answer.arguments } }];
}

/** The text of each draft that waits in Gmail, in the order of creation. */
function drafts(gmail: FakeGmailMailbox): string[] {
  return [...gmail.drafts.values()].map(({ raw }) => draftBody(raw).trim());
}
