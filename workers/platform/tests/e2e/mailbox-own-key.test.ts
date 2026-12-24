// A shop answers its mail on its own AI account (INB-01, FND-04): OpenAI,
// Anthropic or Gemini API key, ChatGPT sign-in, or Claude sign-in via Pi.
// Before new mail goes to a provider, the mailbox setup names the model and
// recipients and an owner or admin confirms it. Each change of the provider
// asks again, and the mail that waited gets its draft from the provider that
// the owner confirmed. Kiji AI gets no mail of a shop that uses its own account.
import { expect, it, type TestContext } from "vitest";
import { http, HttpResponse } from "msw";
import { isRecord } from "@kiji-kinetics/std";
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
  reviewOf,
  runDueMailWork,
  sendAs,
} from "./gmail-mailbox-support";

const ADDRESS = "own-key@example.test";
const CUSTOMER_TEXT = "Can you add ten cases of butter to my order?";
const OPENAI_KEY = "sk-project-e2e-mailbox-own-key-0001";
const ANTHROPIC_KEY = "sk-ant-api03-e2e-mailbox-own-key-0001";
const GEMINI_KEY = "AIzaE2EMailboxOwnKeyJourney000000000001";
const CLAUDE_OAUTH_TOKEN = "sk-ant-oat01-e2e-mailbox-claude-0001";

/** Each API-key account, with what its setup shows before the owner confirms. */
const KEY_ACCOUNTS = [
  {
    source: "organisation_openai_api_key",
    apiKey: OPENAI_KEY,
    label: "openai",
    review: {
      keySource: "organisation_byo",
      provider: "openai",
      model: "gpt-5.6-luna",
      name: "GPT-5.6 Luna",
      recipients: "OpenAI",
    },
  },
  {
    source: "organisation_anthropic_api_key",
    apiKey: ANTHROPIC_KEY,
    label: "anthropic",
    review: {
      keySource: "organisation_byo",
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      name: "Claude Sonnet 5.5",
      recipients: "Anthropic",
    },
  },
  {
    source: "organisation_google_api_key",
    apiKey: GEMINI_KEY,
    label: "google",
    review: {
      keySource: "organisation_byo",
      provider: "google",
      model: "gemini-4-hydrogen",
      name: "Gemini 4 Hydrogen",
      recipients: "Google",
    },
  },
] as const;

it(
  "answers mail on the shop's own API keys, ChatGPT sign-in and Claude sign-in after the owner confirms each provider",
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
  let claudeOAuthState = "";
  let claudeOAuthTurnStart = 0;
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      kijiAi.answer.bind(kijiAi),
    ),
    http.post("https://platform.claude.com/v1/oauth/token", async ({ request }) => {
      const body: unknown = await request.json();
      if (!isRecord(body) || body.state !== claudeOAuthState) {
        return HttpResponse.json({ error: "invalid_grant" }, { status: 400 });
      }
      return HttpResponse.json({
        access_token: CLAUDE_OAUTH_TOKEN,
        refresh_token: "refresh-token-claude-mailbox",
        expires_in: 3600,
      });
    }),
  );
  openai.answer = (_request, index) => replyTurnStep("openai", index);
  anthropic.answer = (_request, index) =>
    replyTurnStep(
      claudeOAuthTurnStart > 0 && index >= claudeOAuthTurnStart
        ? "claude_oauth"
        : "anthropic",
      claudeOAuthTurnStart > 0 && index >= claudeOAuthTurnStart
        ? index - claudeOAuthTurnStart
        : index,
    );
  for (const index of [0, 1, 2])
    gemini.answers.push(() => geminiParts(replyTurnStep("google", index)));
  signIn.answer = (_request, index) => replyTurnStep("chatgpt_signin", index);

  /** The requests that each provider got, as text. */
  const received = () => ({
    openai: openai.modelRequests.map(({ body }) => JSON.stringify(body)),
    anthropic: anthropic.requests.map((body) => JSON.stringify(body)),
    google: gemini.requests.map(({ body }) => JSON.stringify(body)),
    chatgptSignIn: signIn.modelRequests.map(({ body }) => JSON.stringify(body)),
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
  //    the owner confirms OpenAI, and it does with the confirmation.
  const [first] = KEY_ACCOUNTS;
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
  //    Each time the setup asks to confirm the new provider, and new mail
  //    waits: the provider gets none of it. A viewer cannot confirm. The owner
  //    does, and the mail that waited gets its draft from the new provider.
  for (const { source, apiKey, label, review } of KEY_ACCOUNTS.slice(1)) {
    await useAccount({ selection: { kind: source }, apiKey });
    const setup = await plan();
    expect(setup?.model).toMatchObject({ kind: "consent_needed", review });
    const waiting = drafts(gmail);
    await arrive(`on_${label}`);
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
    expect(drafts(gmail)).toEqual([...waiting, draftOf(label)]);
  }

  // 3. The shop moves to a ChatGPT sign-in. Setup asks to confirm OpenAI,
  //    mail waits until the owner confirms, and then ChatGPT drafts the reply.
  signIn.install();
  await signInWithChatGpt(signIn, {
    organisationId,
    userId: owner.userId,
    reconnect: false,
  });
  await useAccount({ selection: { kind: "codex_subscription" } });
  const chatGptSetup = await plan();
  expect(chatGptSetup?.model).toMatchObject({
    kind: "consent_needed",
    review: {
      keySource: "organisation_subscription",
      provider: "openai",
      model: "gpt-5.6-luna",
      name: "GPT-5.6 Luna",
      recipients: "OpenAI",
    },
  });
  const beforeChatGpt = drafts(gmail);
  await arrive("on_chatgpt_signin");
  await runDueMailWork(connector);
  expect(drafts(gmail)).toEqual(beforeChatGpt);
  expect(signIn.modelRequests).toEqual([]);
  expect(
    await sendAs(
      owner,
      `${mailboxPath}/model-consent`,
      mailboxModelConsentRequest(reviewOf(chatGptSetup)),
    ),
  ).toMatchObject({ status: 200 });
  await finishReplyTurns(connector);
  expect(drafts(gmail)).toEqual([...beforeChatGpt, draftOf("chatgpt_signin")]);

  // 4. The shop moves to a Claude subscription sign-in (via Pi). Setup asks
  //    to confirm Anthropic, D1 stores the organisation_oauth acceptance, and
  //    Claude drafts the reply.
  const claudeUrl = `/v1/control/organisations/${organisationId}/inference/claude`;
  const started = await sendAs(owner, claudeUrl, { kind: "start" });
  expect(started.status).toBe(200);
  const startBody = started.body as {
    authorization: { attemptId: string; authorizationUrl: string };
  };
  claudeOAuthState =
    new URL(startBody.authorization.authorizationUrl).searchParams.get(
      "state",
    ) ?? "";
  expect(claudeOAuthState).not.toBe("");
  expect(
    await sendAs(owner, claudeUrl, {
      kind: "complete",
      attemptId: startBody.authorization.attemptId,
      code: `code#${claudeOAuthState}`,
    }),
  ).toMatchObject({ status: 200 });
  anthropic.bearerToken = CLAUDE_OAUTH_TOKEN;
  claudeOAuthTurnStart = anthropic.requests.length;
  await useAccount({ selection: { kind: "claude_oauth" } });
  const claudeSetup = await plan();
  expect(claudeSetup?.model).toMatchObject({
    kind: "consent_needed",
    review: {
      keySource: "organisation_oauth",
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      name: "Claude Sonnet 5.5",
      recipients: "Anthropic",
    },
  });
  const beforeClaude = drafts(gmail);
  await arrive("on_claude_oauth");
  await runDueMailWork(connector);
  expect(drafts(gmail)).toEqual(beforeClaude);
  expect(
    await sendAs(
      owner,
      `${mailboxPath}/model-consent`,
      mailboxModelConsentRequest(reviewOf(claudeSetup)),
    ),
  ).toMatchObject({ status: 200 });
  await finishReplyTurns(connector);
  expect(drafts(gmail)).toEqual([...beforeClaude, draftOf("claude_oauth")]);

  // 5. Each provider got the customer's text of its own turn. Kiji AI got
  //    no request.
  const requests = received();
  for (const provider of [
    "openai",
    "anthropic",
    "google",
    "chatgptSignIn",
  ] as const)
    expect(
      requests[provider].some((body) => body.includes(CUSTOMER_TEXT)),
      provider,
    ).toBe(true);
  expect(kijiAi.models).toEqual([]);
  expect(gmail.unexpected).toEqual([]);

  Object.assign(task.meta, {
    mailboxOwnKey: {
      accounts: [
        ...KEY_ACCOUNTS.map(({ source, review }) => ({ source, review })),
        { source: "codex_subscription", provider: "openai" },
        { source: "claude_oauth", provider: "anthropic" },
      ],
      drafts: drafts(gmail),
      requestsByProvider: Object.fromEntries(
        Object.entries(requests).map(([name, sent]) => [name, sent.length]),
      ),
      kijiAiRequests: kijiAi.models.length,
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
