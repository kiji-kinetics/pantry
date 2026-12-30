import { env, exports } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { http, HttpResponse, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";

import {
  readOrganisationCodexConnection,
  runWeeklyChatGptLoginRefresh,
} from "@kiji-kinetics/agent/models/codex-connection";
import { issueControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  FakeOpenAiApi,
  FakeOpenAiSignIn,
  connectChatGptSignIn,
  connectOpenAiApiKey,
  fixtureUser,
  lastToolOutput,
  offeredTools,
  sendMention,
  sendReply,
  textAnswer,
  type ChatGptAnswer,
  type ChatGptModelRequest,
} from "./chatgpt-subscription-support";
import { network } from "./network";
import { archiveAsOwner } from "./purge-support";
import {
  ORGANISATION_ID,
  installDiscoveryActorFixture,
  slackSimulator,
  threadAnswers,
} from "./slack-journey-support";

it(
  "refreshes a week-old ChatGPT sign-in once at the cron, beside a Slack turn",
  weeklyRefreshJourney,
  120_000,
);

it(
  "answers Slack threads on api.openai.com through Sign in with ChatGPT with one shared token refresh",
  signInSlackJourney,
  120_000,
);

it(
  "answers the next message of a Slack thread after OpenAI refuses the organisation's API key at the rate limit",
  apiKeyRefusalSlackJourney,
  120_000,
);

const WEEKLY_THREAD = "1787500700.000001";
const DAY_MS = 24 * 60 * 60 * 1_000;
const P74_FIRST_THREAD = "1787500800.000001";
const P74_SECOND_THREAD = "1787500900.000001";
const P74_REFUSED_THREAD = "1787501000.000001";
const P74_LIMITED_THREAD = "1787501100.000001";
const KEY_LIMITED_THREAD = "1787501200.000001";
const ORGANISATION_OPENAI_KEY = "sk-proj-e2e-organisation-openai-key-0001";

async function signInSlackJourney(test: TestContext): Promise<void> {
  await installDiscoveryActorFixture();
  const openai = new FakeOpenAiSignIn();
  openai.install();
  const slack = slackSimulator();
  network.use(slack.handler);
  openai.answer = answerWithIntegrationList;

  openai.accessTokenLifetimeSeconds = 120;
  await connectChatGptSignIn(openai);
  const signedIn = await readConnection();
  expect(signedIn).toMatchObject({
    kind: "connected",
    signIn: "chatgpt_agent",
    planType: "plus",
    allowance: { kind: "not_reported" },
  });
  const firstAuthorize = authorizeParams(openai.authorizeRequests[0]);
  expect(firstAuthorize).toMatchObject({
    client_id: "dynamic_agent_client",
    agent_name_hint: "Kiji Sous Chef",
    redirect_uri: "http://127.0.0.1:1455/auth/callback",
  });
  openai.accessTokenLifetimeSeconds = 3_600;
  const refreshAnswered = Promise.withResolvers<void>();
  openai.refreshGate = refreshAnswered.promise;

  expect(await sendMention("Ev_P74_FIRST", P74_FIRST_THREAD)).toBe(
    "case_accepted",
  );
  await expect
    .poll(openai.refreshCount.bind(openai), { timeout: 15_000 })
    .toBe(1);
  expect(await sendMention("Ev_P74_SECOND", P74_SECOND_THREAD)).toBe(
    "case_accepted",
  );
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  expect(openai.modelRequestCount()).toBe(0);
  refreshAnswered.resolve();
  await expect
    .poll(threadAnswers.bind(null, slack.messages, P74_FIRST_THREAD), {
      timeout: 30_000,
    })
    .toEqual(["Two integrations answer here."]);
  await expect
    .poll(threadAnswers.bind(null, slack.messages, P74_SECOND_THREAD), {
      timeout: 30_000,
    })
    .toEqual(["Two integrations answer here."]);
  expect(openai.refreshCount()).toBe(1);

  const requests = [...openai.modelRequests];
  expect(requests).toHaveLength(4);
  expect(new Set(requests.map(promptCacheKey)).size).toBe(2);
  for (const request of requests) {
    expect(openai.accepts(request.headers.authorization)).toBe(true);
    expect(request.body).toMatchObject({
      model: "gpt-5.6-luna",
      stream: true,
      store: false,
      reasoning: { effort: "high" },
    });
  }
  const toolOutputs = requests.map(lastToolOutput).filter(isText);
  expect(toolOutputs).toHaveLength(2);
  for (const output of toolOutputs)
    expect(output).toContain("integration_ref_");

  openai.usageLimitRefusals = 1;
  expect(await sendMention("Ev_P74_LIMITED", P74_LIMITED_THREAD)).toBe(
    "case_accepted",
  );
  await expect
    .poll(threadAnswers.bind(null, slack.messages, P74_LIMITED_THREAD), {
      timeout: 30_000,
    })
    .toHaveLength(1);
  const limitNotice = threadAnswers(slack.messages, P74_LIMITED_THREAD);
  expect(openai.refusedRequests).toBe(1);
  expect(await readConnection()).toMatchObject({ kind: "connected" });
  expect(
    await sendReply(
      "Ev_P74_LIMITED_AGAIN",
      "1787501100.000002",
      P74_LIMITED_THREAD,
    ),
  ).toBe("case_accepted");
  await expect
    .poll(threadAnswers.bind(null, slack.messages, P74_LIMITED_THREAD), {
      timeout: 30_000,
    })
    .toEqual([...limitNotice, "Two integrations answer here."]);

  openai.accessTokenLifetimeSeconds = 120;
  await connectChatGptSignIn(openai, { reconnect: true });
  const secondAuthorize = authorizeParams(openai.authorizeRequests[1]);
  expect(secondAuthorize).toMatchObject({
    client_id: "oaiapp_e2e_1",
    ext_agent_host_id: firstAuthorize.ext_agent_host_id,
  });
  expect(secondAuthorize.agent_name_hint).toBeUndefined();
  expect(secondAuthorize.id_token_hint).toBeTruthy();

  openai.refuseRefresh = true;
  const modelRequestsBefore = openai.modelRequestCount();
  expect(await sendMention("Ev_P74_REFUSED", P74_REFUSED_THREAD)).toBe(
    "case_accepted",
  );
  await expect.poll(readConnection, { timeout: 30_000 }).toMatchObject({
    kind: "action_required",
    reason: "authorization_expired",
    signIn: "chatgpt_agent",
  });
  await expect
    .poll(threadAnswers.bind(null, slack.messages, P74_REFUSED_THREAD), {
      timeout: 30_000,
    })
    .toHaveLength(1);
  const refusalNotice = threadAnswers(slack.messages, P74_REFUSED_THREAD);
  expect(
    await sendReply(
      "Ev_P74_REFUSED_AGAIN",
      "1787501000.000002",
      P74_REFUSED_THREAD,
    ),
  ).toBe("case_accepted");
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  expect(threadAnswers(slack.messages, P74_REFUSED_THREAD)).toEqual(
    refusalNotice,
  );
  expect(openai.refreshCount()).toBe(2);
  expect(openai.modelRequestCount()).toBe(modelRequestsBefore);
  const portal = await readPortalConnection();
  expect(portal).toMatchObject({
    ok: true,
    connection: {
      kind: "action_required",
      reason: "authorization_expired",
      signIn: "chatgpt_agent",
    },
  });
  expect(openai.directRequests).toEqual([]);
  const exitRefusals = await sendOutsideModelExitHosts();

  Object.assign(test.task.meta, {
    plan73ModelExit: { exitRefusals },
    plan74SignInSlack: {
      tokenRequests: openai.tokenRequests.map((request) => request.grant_type),
      authorize: [firstAuthorize, secondAuthorize].map((query) => ({
        client_id: query.client_id,
        agent_name_hint: query.agent_name_hint ?? null,
        id_token_hint: query.id_token_hint === undefined ? null : "present",
        host_id_reused:
          query.ext_agent_host_id === firstAuthorize.ext_agent_host_id,
      })),
      modelRequests: requests.map((request) => ({
        model: request.body.model,
        store: request.body.store,
        reasoning: request.body.reasoning,
        tools: offeredTools(request).length,
        toolOutput: lastToolOutput(request) !== null,
      })),
      answers: {
        first: threadAnswers(slack.messages, P74_FIRST_THREAD),
        second: threadAnswers(slack.messages, P74_SECOND_THREAD),
        refused: refusalNotice,
        usageLimit: threadAnswers(slack.messages, P74_LIMITED_THREAD),
      },
      afterRefusal: portal,
    },
  });
}

async function apiKeyRefusalSlackJourney(test: TestContext): Promise<void> {
  await installDiscoveryActorFixture();
  const openai = new FakeOpenAiApi(ORGANISATION_OPENAI_KEY);
  openai.install();
  const slack = slackSimulator();
  network.use(slack.handler);
  openai.answer = answerWithIntegrationList;
  await connectOpenAiApiKey(ORGANISATION_OPENAI_KEY);

  openai.rateLimitRefusals = 1;
  expect(await sendMention("Ev_KEY_LIMITED", KEY_LIMITED_THREAD)).toBe(
    "case_accepted",
  );
  await expect
    .poll(threadAnswers.bind(null, slack.messages, KEY_LIMITED_THREAD), {
      timeout: 30_000,
    })
    .toHaveLength(1);
  const limitNotice = threadAnswers(slack.messages, KEY_LIMITED_THREAD);
  expect(openai.refusedRequests).toBe(1);
  expect(openai.modelRequestCount()).toBe(0);
  expect(
    await sendReply(
      "Ev_KEY_LIMITED_AGAIN",
      "1787501200.000002",
      KEY_LIMITED_THREAD,
    ),
  ).toBe("case_accepted");
  await expect
    .poll(threadAnswers.bind(null, slack.messages, KEY_LIMITED_THREAD), {
      timeout: 30_000,
    })
    .toEqual([...limitNotice, "Two integrations answer here."]);

  const requests = [...openai.modelRequests];
  expect(requests).toHaveLength(2);
  for (const request of requests) {
    expect(request.headers.authorization).toBe(
      `Bearer ${ORGANISATION_OPENAI_KEY}`,
    );
    expect(request.body).toMatchObject({
      model: "gpt-5.6-luna",
      stream: true,
    });
  }
  expect(lastToolOutput(requests[1]!)).toContain("integration_ref_");
  expect(openai.directRequests).toEqual([]);

  Object.assign(test.task.meta, {
    organisationKeyRefusalSlack: {
      refusedRequests: openai.refusedRequests,
      modelRequests: requests.map((request) => ({
        model: request.body.model,
        tools: offeredTools(request).length,
        toolOutput: lastToolOutput(request) !== null,
      })),
      answers: threadAnswers(slack.messages, KEY_LIMITED_THREAD),
    },
  });
}

function authorizeParams(url: URL | undefined): Record<string, string> {
  if (url === undefined) throw new Error("No authorize request");
  return Object.fromEntries(url.searchParams.entries());
}

async function weeklyRefreshJourney(test: TestContext): Promise<void> {
  const fixture = await installDiscoveryActorFixture();
  const openai = new FakeOpenAiSignIn();
  openai.install();
  const slack = slackSimulator();
  network.use(slack.handler);
  openai.answer = answerWithIntegrationList;
  await connectChatGptSignIn(openai);

  await runWeeklyChatGptLoginRefresh(env, Date.now());
  expect(openai.refreshCount()).toBe(0);

  await ageSignIn(8);
  await runWeeklyChatGptLoginRefresh(env, Date.now());
  expect(openai.refreshCount()).toBe(1);
  await runWeeklyChatGptLoginRefresh(env, Date.now());
  expect(openai.refreshCount()).toBe(1);
  const refreshed = await readConnection();
  expect(refreshed).toMatchObject({
    kind: "connected",
    signIn: "chatgpt_agent",
  });

  openai.accessTokenLifetimeSeconds = 120;
  await connectChatGptSignIn(openai, { reconnect: true });
  await ageSignIn(8);
  openai.accessTokenLifetimeSeconds = 3_600;
  const refreshAnswered = Promise.withResolvers<void>();
  openai.refreshGate = refreshAnswered.promise;
  const weekly = runWeeklyChatGptLoginRefresh(env, Date.now());
  await expect
    .poll(openai.refreshCount.bind(openai), { timeout: 15_000 })
    .toBe(2);
  expect(await sendMention("Ev_P72_WEEKLY", WEEKLY_THREAD)).toBe(
    "case_accepted",
  );
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  expect(openai.modelRequestCount()).toBe(0);
  refreshAnswered.resolve();
  await weekly;
  await expect
    .poll(threadAnswers.bind(null, slack.messages, WEEKLY_THREAD), {
      timeout: 30_000,
    })
    .toEqual(["Two integrations answer here."]);
  expect(openai.refreshCount()).toBe(2);
  for (const request of openai.modelRequests)
    expect(openai.accepts(request.headers.authorization)).toBe(true);

  await ageSignIn(8);
  openai.refuseRefresh = true;
  await runWeeklyChatGptLoginRefresh(env, Date.now());
  expect(openai.refreshCount()).toBe(3);
  const portal = await readPortalConnection();
  expect(portal).toMatchObject({
    ok: true,
    connection: { kind: "action_required", reason: "authorization_expired" },
  });

  openai.refuseRefresh = false;
  await connectChatGptSignIn(openai, { reconnect: true });
  await ageSignIn(8);
  await archiveAsOwner({
    organisationId: ORGANISATION_ID,
    userId: fixture.ownerSession.session.userId,
  });
  const beforeArchivedCron = await readConnection();
  await runWeeklyChatGptLoginRefresh(env, Date.now());
  expect(openai.refreshCount()).toBe(3);
  const afterArchivedCron = await readConnection();
  expect(afterArchivedCron).toEqual(beforeArchivedCron);

  Object.assign(test.task.meta, {
    plan72WeeklyRefresh: {
      refreshes: openai.refreshCount(),
      afterFirstWeek: refreshed,
      weeklyThread: threadAnswers(slack.messages, WEEKLY_THREAD),
      modelRequests: openai.modelRequestCount(),
      afterRefusal: portal,
      afterArchivedCron,
    },
  });
}

async function sendOutsideModelExitHosts(): Promise<unknown[]> {
  const reached: string[] = [];
  network.use(
    http.all("https://example.com/*", recordOutsideRequest.bind(null, reached)),
    http.all(
      "https://chatgpt.com.attacker.test/*",
      recordOutsideRequest.bind(null, reached),
    ),
    http.all(
      "https://chatgpt.com/auth/*",
      recordOutsideRequest.bind(null, reached),
    ),
  );
  const refusals: unknown[] = [];
  for (const url of [
    "https://example.com/v1/responses",
    "https://chatgpt.com.attacker.test/backend-api/codex/responses",
    "https://chatgpt.com/backend-api/codex/responses",
  ]) {
    const refused = await env.MODEL_EXIT.fetch(url, {
      method: "POST",
      headers: { authorization: "Bearer must-not-leave" },
      body: "{}",
    });
    expect(refused.status).toBe(403);
    expect(refused.headers.get("x-pantry-exit-colo")).toBeTruthy();
    refusals.push({ url, status: refused.status, body: await refused.json() });
  }
  for (const url of [
    "https://chatgpt.com.attacker.test/backend-api/codex/responses",
    "https://api.openai.com/v1/responses",
    "https://chatgpt.com/auth/session",
  ]) {
    const refused = await env.CHATGPT_EXIT.fetch(url, {
      method: "POST",
      headers: { authorization: "Bearer must-not-leave" },
      body: "{}",
    });
    expect(refused.status).toBe(403);
    refusals.push({ url, status: refused.status, body: await refused.json() });
  }
  expect(refusals).toMatchObject([
    { body: { error: "model_exit_host_refused" } },
    { body: { error: "model_exit_host_refused" } },
    { body: { error: "model_exit_host_refused" } },
    { body: { error: "chatgpt_exit_host_refused" } },
    { body: { error: "chatgpt_exit_host_refused" } },
    { body: { error: "chatgpt_exit_host_refused" } },
  ]);
  expect(reached).toEqual([]);
  return refusals;
}

function recordOutsideRequest(
  reached: string[],
  { request }: Parameters<HttpResponseResolver>[0],
): Response {
  reached.push(request.url);
  return HttpResponse.json({ reached: true });
}

async function ageSignIn(days: number): Promise<void> {
  await fixtureDatabase()
    .prepare(
      `UPDATE organisation_codex_connection
     SET verified_at = verified_at - ? WHERE organisation_id = ?`,
    )
    .bind(days * DAY_MS, ORGANISATION_ID)
    .run();
}

function answerWithIntegrationList(
  request: ChatGptModelRequest,
): ChatGptAnswer {
  if (lastToolOutput(request) !== null)
    return textAnswer("Two integrations answer here.");
  return {
    kind: "tool_call",
    name: "integration_list",
    arguments: {},
    callId: `call_${promptCacheKey(request).slice(-12)}`,
  };
}

function promptCacheKey(request: ChatGptModelRequest): string {
  const key = request.body.prompt_cache_key;
  if (typeof key !== "string") throw new Error("Missing prompt cache key");
  return key;
}

function isText(value: string | null): value is string {
  return value !== null;
}

async function readConnection(): Promise<unknown> {
  const read = await readOrganisationCodexConnection({
    env,
    organisationId: ORGANISATION_ID,
    now: Date.now(),
    reconcile: false,
  });
  return read.ok ? read.value : read.error;
}

async function readPortalConnection(): Promise<unknown> {
  const session = await issueControlSession({
    db: env.DB,
    userId: fixtureUser(),
    now: Date.now(),
    ttlMs: 600_000,
  });
  const response = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${ORGANISATION_ID}/inference/codex`,
    {
      headers: {
        origin: "https://localhost",
        cookie: `pantry_session=${session.token}; pantry_csrf=${session.csrfToken}`,
      },
    },
  );
  return response.json();
}
