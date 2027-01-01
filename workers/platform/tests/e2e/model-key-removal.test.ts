import { TEST_MODEL_USE_SOURCE } from "../fixtures/plan25-turn";
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { http, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";

import { createEmbeddedHarnessModelRouteLease } from "@kiji-kinetics/agent/actors/session/model-route";
import { resolveOrganisationModelRouteAtScope } from "@kiji-kinetics/agent/models/route";
import { resolveCurrentOrganisationModelCredential } from "@kiji-kinetics/authority/credential-vault/index";
import { parseVaultHandle } from "@kiji-kinetics/authority/credential-vault/domain";
import { resolveVaultHandle } from "@kiji-kinetics/authority/credential-vault/service";
import { parseSessionId } from "@kiji-kinetics/kernel/ids";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { changeAiAccount } from "./ai-account-support";
import { preparePortalChatJourney } from "./chat-journey-support";
import { readChat, readWork, sendMessage } from "./chat-model-choice-support";
import { FakeGemini, type GeminiAnswer } from "./gemini-support";
import { joinMember } from "./memory-support";
import { network } from "./network";
import { operate } from "./operation-support";
import { fixtureDatabase } from "./organisation-database";
import { readOnPage } from "./read-journey-support";
import { connectorOf, readReceipt } from "./slack-follow-up-support";
import {
  ORGANISATION_ID,
  ROOT_TS,
  openRouterText,
  postMention,
  slackSimulator,
} from "./slack-journey-support";

it(
  "removes the organisation's Gemini key with a change of the AI account, and a new key works after it",
  modelKeyRemovalJourney,
  180_000,
);

const FIRST_KEY = "AIzaE2EModelKeyRemovalJourney00000000001";
const SECOND_KEY = "AIzaE2EModelKeyRemovalJourney00000000002";
const CHAT = "conv_9d4a6f5b-2e7a-4b0d-9f8c-4a5b6c7d8e04";
const GEMINI_SOURCE = { kind: "organisation_google_api_key" };
const CHAT_MODEL_CHANGED =
  "This conversation's AI connection has changed. Restore its connection or start a new chat.";
const KIJI_AI_ANSWER = "Kiji AI: the oven is at 190 degrees.";

async function modelKeyRemovalJourney(test: TestContext): Promise<void> {
  const { session: admin, fixture } = await preparePortalChatJourney();
  const gemini = new FakeGemini(FIRST_KEY);
  gemini.issue(SECOND_KEY);
  gemini.install();
  const slack = slackSimulator();
  const kijiAi: unknown[] = [];
  network.use(
    slack.handler,
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      answerOnKijiAi.bind(null, kijiAi),
    ),
  );
  const connectorId = fixture.connectorId;
  async function askInThread(
    step: number,
    question: string,
    answer: string | null,
  ): Promise<(string | undefined)[]> {
    if (answer !== null) gemini.answers.push(threadAnswer(answer));
    const eventId = `Ev_MODEL_KEY_REMOVAL_${String(step)}`;
    await postMention(
      eventId,
      `1787500000.00000${String(step)}`,
      question,
      ROOT_TS,
    );
    const connector = await connectorOf(connectorId);
    await expect
      .poll(
        () => runInDurableObject(connector, readReceipt.bind(null, eventId)),
        { timeout: 40_000 },
      )
      .toBe("completed");
    await expect
      .poll(slack.visibleMessageCount, { timeout: 15_000 })
      .toBe(step);
    return slack.messages.map(textOf);
  }
  async function askInChat(
    requestId: string,
    question: string,
    answer: string,
  ): Promise<void> {
    gemini.answers.push(chatAnswer(answer));
    expect(
      await sendMessage(admin, {
        conversationId: CHAT,
        requestId,
        model: "gemini-4-hydrogen",
        text: question,
      }),
    ).toMatchObject({ status: 200 });
    await expect
      .poll(readWork.bind(null, admin, CHAT), { timeout: 30_000 })
      .toBe("ready");
    expect(
      JSON.stringify((await readChat(admin, CHAT)).conversation),
    ).toContain(answer);
  }

  expect(
    await changeAiAccount(admin, ORGANISATION_ID, "key-removal-save-first", {
      selection: GEMINI_SOURCE,
      apiKey: FIRST_KEY,
    }),
  ).toMatchObject({ status: 200 });
  expect(
    await askInThread(1, "how many croissants are left?", "Twelve croissants."),
  ).toEqual(["Twelve croissants."]);
  await askInChat("request_key_removal_1", "How many baguettes?", "Six.");
  expect(gemini.requestKeys).toEqual([FIRST_KEY, FIRST_KEY]);
  const scope = await requireOrganisationExecutionScope(env, ORGANISATION_ID);
  const keyRoute = await resolveOrganisationModelRouteAtScope({
    env,
    scope,
    now: Date.now(),
  });
  if (!keyRoute.ok || keyRoute.value.keySource !== "organisation_byo")
    throw new Error("The organisation is not on its key route");

  const shop = { organisationId: ORGANISATION_ID };
  const operator = await joinMember(
    ORGANISATION_ID,
    "e2e-model-key-removal-operator",
    "operator",
  );
  const refused = await operate(shop, operator, "ai_model.select", {
    account: "pantry_platform",
  });
  expect(refused.status).toBe(404);
  expect(await askInThread(2, "and baguettes?", "Six baguettes.")).toEqual([
    "Twelve croissants.",
    "Six baguettes.",
  ]);
  expect(gemini.requestKeys).toEqual([FIRST_KEY, FIRST_KEY, FIRST_KEY]);

  const aiUse = async (): Promise<unknown> =>
    (
      await readOnPage(
        { organisationId: ORGANISATION_ID, session: admin },
        "ai_use.read",
        { month: "this" },
      )
    ).body;
  expect(await aiUse()).toMatchObject({ view: { answers: 0 } });

  expect(
    await operate(shop, { session: admin }, "ai_model.select", {
      account: "pantry_platform",
    }),
  ).toMatchObject({
    status: 200,
    body: { outcome: { account: "pantry_platform", changed: true } },
  });
  const sessionId = parseSessionId("session_e2e_model_key_removal");
  if (!sessionId.ok) throw new Error(sessionId.error.code);
  const lease = await createEmbeddedHarnessModelRouteLease({
    env,
    scope,
    sessionId: sessionId.value,
    modelRoute: keyRoute.value,
    source: TEST_MODEL_USE_SOURCE,
  });
  if (!lease.ok) throw new Error(lease.error.code);
  await expect(lease.value.resolveModelApiKey()).rejects.toThrow(
    "embedded_harness_model_credential_unavailable",
  );
  const removedHandle = parseVaultHandle(keyRoute.value.byoKeyRef);
  if (!removedHandle.ok) throw new Error(removedHandle.error.code);
  const vault = {
    db: fixtureDatabase(),
    keys: env,
    organisationId: ORGANISATION_ID,
  };
  const removedSecret = await resolveVaultHandle({
    ...vault,
    handle: removedHandle.value,
  });
  expect(removedSecret).toMatchObject({
    ok: false,
    error: { code: "vault_secret_revoked" },
  });
  expect(
    await resolveCurrentOrganisationModelCredential({
      ...vault,
      provider: "google",
    }),
  ).toEqual({
    ok: false,
    error: { code: "organisation_google_credential_unavailable" },
  });
  expect(await askInThread(3, "how hot is the oven?", null)).toEqual([
    "Twelve croissants.",
    "Six baguettes.",
    KIJI_AI_ANSWER,
  ]);
  expect(kijiAi).toHaveLength(1);
  const menu = (await readChat(admin, CHAT)).model;
  const afterRemoval = await sendMessage(admin, {
    conversationId: CHAT,
    requestId: "request_key_removal_2",
    model: String(menu.selected),
    text: "And croissants?",
  });
  expect(afterRemoval).toEqual({
    status: 409,
    body: {
      ok: false,
      error: "chat_model_changed",
      message: CHAT_MODEL_CHANGED,
    },
  });
  expect(gemini.requestKeys).toEqual([FIRST_KEY, FIRST_KEY, FIRST_KEY]);

  expect(
    await changeAiAccount(admin, ORGANISATION_ID, "key-removal-save-second", {
      selection: GEMINI_SOURCE,
      apiKey: SECOND_KEY,
    }),
  ).toMatchObject({ status: 200 });
  await askInChat("request_key_removal_3", "And croissants?", "Twelve.");
  expect(
    await askInThread(4, "should we bake more?", "Yes, one more tray."),
  ).toEqual([
    "Twelve croissants.",
    "Six baguettes.",
    KIJI_AI_ANSWER,
    "Yes, one more tray.",
  ]);
  expect(gemini.requestKeys.slice(3)).toEqual([SECOND_KEY, SECOND_KEY]);
  expect(kijiAi).toHaveLength(1);
  expect(await aiUse()).toMatchObject({
    view: {
      answers: 1,
      work: { list: [{ work: "slack", answers: 1, sharePercent: 100 }] },
    },
  });

  Object.assign(test.task.meta, {
    modelKeyRemoval: {
      operatorChange: refused,
      keyReadOnOldRoute: "embedded_harness_model_credential_unavailable",
      removedSecret: removedSecret.ok ? "readable" : removedSecret.error.code,
      chatAfterRemoval: afterRemoval,
      slackThread: slack.messages.map(textOf),
      geminiRequestsByKey: gemini.requestKeys.map(keyName),
      kijiAiRequests: kijiAi.length,
    },
  });
}

function threadAnswer(text: string): GeminiAnswer {
  return () => [{ text }];
}

function chatAnswer(text: string): GeminiAnswer {
  return () => [{ text: JSON.stringify({ kind: "reply", text }) }];
}

function textOf(post: Record<string, string>): string | undefined {
  return post.text;
}

function keyName(apiKey: string): string {
  return apiKey === FIRST_KEY ? "first key" : "second key";
}

async function answerOnKijiAi(
  requests: unknown[],
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  requests.push(await request.json());
  return openRouterText(
    KIJI_AI_ANSWER,
    `model_key_removal_${String(requests.length)}`,
  );
}
